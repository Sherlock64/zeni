use std::fs::{self, OpenOptions, Permissions};
use std::io::Read;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::PoisonError;
use std::sync::atomic::{AtomicU64, Ordering};

use sqlx::SqlitePool;
use sqlx::sqlite::SqliteConnectOptions;

use crate::clock::Clock;
use crate::db::{meta, set_meta};
use crate::types::{
    AppError, AppState, BackupFile, BackupKind, BackupSettings, Database, RestoreBackupRequest,
    RestoreSource, SetBackupRetentionRequest,
};
use crate::{db, jobs, security, version};

const KINDS: [(BackupKind, &str); 6] = [
    (BackupKind::Manual, "manual"),
    (BackupKind::Daily, "daily"),
    (BackupKind::PreRevert, "pre-revert"),
    (BackupKind::PreDelete, "pre-delete"),
    (BackupKind::Safety, "safety"),
    (BackupKind::PreUpdate, "pre-update"),
];
const DEFAULT_KEEP: u32 = 14;
const ZENI_TABLES: [&str; 6] = [
    "_sqlx_migrations",
    "app_meta",
    "key_wraps",
    "accounts",
    "imports",
    "raw_transactions",
];
const ATTACHMENTS: &str = "attachments";
const STAGED_ATTACHMENTS: &str = ".zeni-attachments-new";
const OLD_ATTACHMENTS: &str = ".zeni-attachments-old";
const UNCHANGED: &str = " Your current data wasn't changed.";
const STILL_RESTORED: &str = " The restored data is still in place.";
static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn kind_name(kind: BackupKind) -> &'static str {
    KINDS
        .iter()
        .find(|(known, _)| *known == kind)
        .map_or("other", |(_, name)| name)
}

fn parse_name(name: &str) -> Option<(BackupKind, String)> {
    let rest = name.strip_prefix("zeni-")?;
    let rest = rest
        .strip_suffix(".db")
        .or_else(|| rest.strip_suffix(".zip"))?;
    let (stamp, kind) = rest.split_at_checked(15)?;
    let kind = kind.strip_prefix('-')?;
    let kind = KINDS.iter().find(|(_, known)| *known == kind)?.0;
    let well_formed = stamp.bytes().enumerate().all(|(i, c)| {
        if i == 8 {
            c == b'-'
        } else {
            c.is_ascii_digit()
        }
    });
    if !well_formed {
        return None;
    }
    let s = stamp;
    let created_at = format!(
        "{}-{}-{} {}:{}:{}",
        &s[0..4],
        &s[4..6],
        &s[6..8],
        &s[9..11],
        &s[11..13],
        &s[13..15]
    );
    Some((kind, created_at))
}

fn backup_error(context: &str) -> impl FnOnce(AppError) -> AppError {
    move |error| AppError::Backup(format!("{context}: {error}"))
}

fn sentence(error: impl std::fmt::Display) -> String {
    let text = error.to_string();
    let stop = if text.ends_with('.') { "" } else { "." };
    format!("{text}{stop}")
}

fn with_data_state(data_state_note: &str) -> impl Fn(AppError) -> AppError {
    move |error| AppError::Backup(format!("{}{data_state_note}", sentence(error)))
}

fn unlocked(state: &AppState) -> Result<(SqlitePool, PathBuf), AppError> {
    let current = db::current(state)?;
    security::session_key(state)?;
    Ok(current)
}

fn data_dir(db_path: &Path) -> &Path {
    db_path.parent().unwrap_or(Path::new("."))
}

async fn folder(pool: &SqlitePool, db_path: &Path) -> Result<(PathBuf, bool), AppError> {
    Ok(match meta(pool, "backup_folder").await? {
        Some(folder) => (PathBuf::from(folder), false),
        None => (data_dir(db_path).join("backups"), true),
    })
}

async fn ready_folder(pool: &SqlitePool, db_path: &Path) -> Result<PathBuf, AppError> {
    let (folder, is_default) = folder(pool, db_path).await?;
    if is_default {
        db::create_private_dir(&folder)
            .map_err(backup_error("Couldn't create the backup folder"))?;
    } else if !folder.is_dir() {
        return Err(AppError::Backup(format!(
            "The backup folder {} is missing. Plug in its drive or choose another folder.",
            folder.display()
        )));
    }
    Ok(folder)
}

async fn keep_automatic(pool: &SqlitePool) -> Result<u32, AppError> {
    Ok(meta(pool, "backup_keep")
        .await?
        .and_then(|keep| keep.parse().ok())
        .unwrap_or(DEFAULT_KEEP))
}

fn temp_path(folder: &Path) -> PathBuf {
    let n = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    folder.join(format!(".zeni-backup-{}-{n}.tmp", std::process::id()))
}

fn place(temp: &Path, target: &Path) -> std::io::Result<bool> {
    match fs::hard_link(temp, target) {
        Ok(()) => {
            fs::remove_file(temp)?;
            Ok(true)
        }
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(_) if !target.exists() => fs::rename(temp, target).map(|()| true),
        Err(_) => Ok(false),
    }
}

fn attachments_dir(db_path: &Path) -> PathBuf {
    crate::attachments::folder(db_path)
}

fn zip_error(error: zip::result::ZipError) -> AppError {
    AppError::Backup(error.to_string())
}

fn add_files(zip: &mut zip::ZipWriter<fs::File>, dir: &Path, prefix: &str) -> Result<(), AppError> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
    };
    let mut entries = entries.collect::<Result<Vec<_>, _>>()?;
    entries.sort_by_key(fs::DirEntry::file_name);
    for entry in entries {
        let file_name = entry.file_name();
        let name = file_name
            .to_str()
            .ok_or_else(|| AppError::Validation("An attachment's name isn't valid text.".into()))?;
        let name = format!("{prefix}/{name}");
        let kind = entry.file_type()?;
        if kind.is_dir() {
            add_files(zip, &entry.path(), &name)?;
        } else if kind.is_file() {
            let mut file = match fs::File::open(entry.path()) {
                Ok(file) => file,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => return Err(error.into()),
            };
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored)
                .unix_permissions(0o600)
                .large_file(file.metadata()?.len() >= u64::from(u32::MAX));
            zip.start_file(name, options).map_err(zip_error)?;
            std::io::copy(&mut file, zip)?;
        }
    }
    Ok(())
}

fn build_archive(db_copy: &Path, attachments: &Path, out: &Path) -> Result<(), AppError> {
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(out)?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default().unix_permissions(0o600);
    zip.start_file(
        "zeni.db",
        options.compression_method(zip::CompressionMethod::Deflated),
    )
    .map_err(zip_error)?;
    std::io::copy(&mut fs::File::open(db_copy)?, &mut zip)?;
    zip.add_directory(
        "attachments/",
        options
            .compression_method(zip::CompressionMethod::Stored)
            .unix_permissions(0o700),
    )
    .map_err(zip_error)?;
    add_files(&mut zip, attachments, ATTACHMENTS)?;
    zip.finish().map_err(zip_error)?;
    Ok(())
}

async fn write(
    pool: &SqlitePool,
    folder: &Path,
    kind: BackupKind,
    clock: &dyn Clock,
    attachments: &Path,
) -> Result<PathBuf, AppError> {
    let scratch = temp_path(folder);
    let archive = temp_path(folder);
    let result = write_via(pool, folder, kind, clock, attachments, &scratch, &archive).await;
    let _ = fs::remove_file(&scratch);
    if result.is_err() {
        let _ = fs::remove_file(&archive);
    }
    result.map_err(backup_error(&format!(
        "Couldn't write a backup to {}",
        folder.display()
    )))
}

async fn write_via(
    pool: &SqlitePool,
    folder: &Path,
    kind: BackupKind,
    clock: &dyn Clock,
    attachments: &Path,
    scratch: &Path,
    archive: &Path,
) -> Result<PathBuf, AppError> {
    let scratch_name = scratch
        .to_str()
        .ok_or_else(|| AppError::Validation("The backup folder's name isn't valid text.".into()))?;
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(scratch)?;
    sqlx::query("VACUUM INTO ?")
        .bind(scratch_name)
        .execute(pool)
        .await?;
    build_archive(scratch, attachments, archive)?;
    for attempt in 0..2 {
        let stamp = clock.now().format("%Y%m%d-%H%M%S");
        let target = folder.join(format!("zeni-{stamp}-{}.zip", kind_name(kind)));
        if place(archive, &target)? {
            return Ok(target);
        }
        if attempt == 0 {
            std::thread::sleep(std::time::Duration::from_secs(1));
        }
    }
    Err(AppError::Validation(
        "A backup with that name already exists.".into(),
    ))
}

async fn describe(pool: &SqlitePool, path: &Path) -> Result<BackupFile, AppError> {
    let metadata = fs::metadata(path)?;
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let (kind, created_at) = match parse_name(&file_name) {
        Some(parsed) => parsed,
        None => {
            let mtime = metadata
                .modified()?
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |since| since.as_secs() as i64);
            let created_at = sqlx::query_scalar("SELECT datetime(?, 'unixepoch', 'localtime')")
                .bind(mtime)
                .fetch_one(pool)
                .await?;
            (BackupKind::Other, created_at)
        }
    };
    Ok(BackupFile {
        file_name,
        path: path.display().to_string(),
        kind,
        created_at,
        size_bytes: metadata.len(),
    })
}

fn backup_names(folder: &Path) -> Result<Vec<(String, BackupKind)>, AppError> {
    let entries = fs::read_dir(folder).map_err(|error| {
        AppError::Backup(format!(
            "Couldn't read the backup folder {}: {error}",
            folder.display()
        ))
    })?;
    let mut names: Vec<_> = entries
        .filter_map(|entry| {
            let name = entry.ok()?.file_name().into_string().ok()?;
            let (kind, _) = parse_name(&name)?;
            Some((name, kind))
        })
        .collect();
    names.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(names)
}

fn prune(folder: &Path, keep: u32) -> Result<(), AppError> {
    let automatic = backup_names(folder)?.into_iter().filter(|(_, kind)| {
        matches!(
            kind,
            BackupKind::Daily | BackupKind::PreRevert | BackupKind::PreDelete
        )
    });
    for (name, _) in automatic.skip(keep as usize) {
        fs::remove_file(folder.join(name))?;
    }
    Ok(())
}

async fn settings_for(
    state: &AppState,
    pool: &SqlitePool,
    db_path: &Path,
) -> Result<BackupSettings, AppError> {
    let (folder, is_default_folder) = folder(pool, db_path).await?;
    Ok(BackupSettings {
        folder: folder.display().to_string(),
        is_default_folder,
        keep_automatic: keep_automatic(pool).await?,
        daily_warning: state
            .backup
            .daily_warning
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone(),
    })
}

pub async fn settings(state: &AppState) -> Result<BackupSettings, AppError> {
    let (pool, db_path) = unlocked(state)?;
    settings_for(state, &pool, &db_path).await
}

pub async fn set_folder(state: &AppState, folder: &Path) -> Result<BackupSettings, AppError> {
    let (pool, db_path) = unlocked(state)?;
    let text = folder
        .to_str()
        .filter(|_| folder.is_absolute())
        .ok_or_else(|| AppError::Validation("Choose a folder with a plain-text path.".into()))?;
    if !folder.is_dir() {
        return Err(AppError::Backup(format!("{text} isn't a folder.")));
    }
    let probe = temp_path(folder);
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&probe)
        .and_then(|_| fs::remove_file(&probe))
        .map_err(|error| AppError::Backup(format!("Zeni can't write to {text}: {error}")))?;
    set_meta(&pool, "backup_folder", text).await?;
    settings_for(state, &pool, &db_path).await
}

pub async fn set_retention(
    state: &AppState,
    request: SetBackupRetentionRequest,
) -> Result<BackupSettings, AppError> {
    if !(1..=365).contains(&request.keep_automatic) {
        return Err(AppError::Validation(
            "Keep between 1 and 365 automatic backups.".into(),
        ));
    }
    let (pool, db_path) = unlocked(state)?;
    set_meta(&pool, "backup_keep", &request.keep_automatic.to_string()).await?;
    let (folder, _) = folder(&pool, &db_path).await?;
    prune(&folder, request.keep_automatic).map_err(backup_error("Couldn't remove old backups"))?;
    settings_for(state, &pool, &db_path).await
}

pub async fn back_up_now(state: &AppState) -> Result<BackupFile, AppError> {
    let (pool, db_path) = unlocked(state)?;
    let folder = ready_folder(&pool, &db_path).await?;
    let path = write(
        &pool,
        &folder,
        BackupKind::Manual,
        &*state.clock,
        &attachments_dir(&db_path),
    )
    .await?;
    describe(&pool, &path).await
}

pub async fn list(state: &AppState) -> Result<Vec<BackupFile>, AppError> {
    let (pool, db_path) = unlocked(state)?;
    let (folder, _) = folder(&pool, &db_path).await?;
    let mut files = Vec::new();
    for (name, _) in backup_names(&folder)? {
        files.push(describe(&pool, &folder.join(name)).await?);
    }
    Ok(files)
}

pub async fn pick(state: &AppState, path: PathBuf) -> Result<BackupFile, AppError> {
    let (pool, _) = unlocked(state)?;
    let file = describe(&pool, &path).await?;
    *state
        .backup
        .picked_file
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = Some(path);
    Ok(file)
}

pub async fn daily_backup(state: &AppState) {
    let warning = run_daily(state).await.err().map(|error| error.to_string());
    *state
        .backup
        .daily_warning
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = warning;
}

async fn run_daily(state: &AppState) -> Result<(), AppError> {
    let (pool, db_path) = db::current(state)?;
    let today = state.clock.today();
    if meta(&pool, "last_daily_backup").await?.as_deref() == Some(today.as_str()) {
        return Ok(());
    }
    let folder = ready_folder(&pool, &db_path).await?;
    write(
        &pool,
        &folder,
        BackupKind::Daily,
        &*state.clock,
        &attachments_dir(&db_path),
    )
    .await?;
    prune(&folder, keep_automatic(&pool).await?)?;
    set_meta(&pool, "last_daily_backup", &today).await
}

pub async fn pre_update(
    pool: &SqlitePool,
    db_path: &Path,
    clock: &dyn Clock,
) -> Result<PathBuf, AppError> {
    let folder = ready_folder(pool, db_path).await?;
    write(
        pool,
        &folder,
        BackupKind::PreUpdate,
        clock,
        &attachments_dir(db_path),
    )
    .await
}

pub async fn before_revert(state: &AppState) -> Result<(), AppError> {
    before_change(
        state,
        BackupKind::PreRevert,
        "Couldn't back up before reverting, so nothing was reverted",
    )
    .await
}

pub async fn before_delete(state: &AppState) -> Result<(), AppError> {
    before_change(
        state,
        BackupKind::PreDelete,
        "Couldn't back up before deleting the account, so nothing was deleted",
    )
    .await
}

async fn before_change(state: &AppState, kind: BackupKind, failed: &str) -> Result<(), AppError> {
    let (pool, db_path) = db::current(state)?;
    let folder = async {
        let folder = ready_folder(&pool, &db_path).await?;
        write(
            &pool,
            &folder,
            kind,
            &*state.clock,
            &attachments_dir(&db_path),
        )
        .await?;
        Ok::<_, AppError>(folder)
    }
    .await
    .map_err(backup_error(failed))?;
    if let Ok(keep) = keep_automatic(&pool).await {
        let _ = prune(&folder, keep);
    }
    Ok(())
}

fn damaged() -> AppError {
    AppError::Backup("That file is damaged, so it can't be restored.".into())
}

fn not_zeni() -> AppError {
    AppError::Backup("That file isn't a Zeni backup.".into())
}

fn is_zip(path: &Path) -> bool {
    let mut magic = [0u8; 2];
    fs::File::open(path)
        .and_then(|mut file| file.read_exact(&mut magic))
        .is_ok()
        && &magic == b"PK"
}

fn unpack(source: &Path, db_out: &Path, attachments_out: Option<&Path>) -> Result<(), AppError> {
    let read_failed = |error: std::io::Error| match error.kind() {
        std::io::ErrorKind::InvalidData | std::io::ErrorKind::UnexpectedEof => damaged(),
        _ => error.into(),
    };
    let mut archive = zip::ZipArchive::new(fs::File::open(source)?).map_err(|_| damaged())?;
    let (mut found, mut foreign) = (false, false);
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|_| damaged())?;
        let Some(path) = entry.enclosed_name().filter(|_| !entry.is_symlink()) else {
            foreign = true;
            continue;
        };
        if path == Path::new("zeni.db") && entry.is_file() {
            let mut out = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(db_out)?;
            std::io::copy(&mut entry, &mut out).map_err(read_failed)?;
            found = true;
        } else if let Ok(rel) = path.strip_prefix(ATTACHMENTS) {
            let Some(root) = attachments_out else {
                continue;
            };
            let target = root.join(rel);
            if entry.is_dir() {
                db::create_private_dir(&target)?;
            } else if rel.as_os_str().is_empty() {
                foreign = true;
            } else {
                if let Some(parent) = target.parent() {
                    db::create_private_dir(parent)?;
                }
                let mut out = OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .mode(0o600)
                    .open(&target)?;
                std::io::copy(&mut entry, &mut out).map_err(read_failed)?;
            }
        } else {
            foreign = true;
        }
    }
    if !found {
        return Err(not_zeni());
    }
    if foreign {
        return Err(AppError::Backup(
            "That backup holds files Zeni doesn't recognize, so it can't be restored.".into(),
        ));
    }
    Ok(())
}

async fn validate_source(source: &Path, data_dir: &Path) -> Result<(), AppError> {
    if !is_zip(source) {
        return validate(source).await;
    }
    let temp = data_dir.join(".zeni-validate.tmp");
    let result = match unpack(source, &temp, None) {
        Ok(()) => validate(&temp).await,
        Err(error) => Err(error),
    };
    let _ = fs::remove_file(&temp);
    result
}

async fn validate(path: &Path) -> Result<(), AppError> {
    let unreadable = |error: sqlx::Error| {
        let code = error.as_database_error().and_then(|error| error.code());
        match code.as_deref().and_then(|code| code.parse::<u32>().ok()) {
            Some(code) if code & 0xff == 11 => damaged(),
            _ => not_zeni(),
        }
    };
    let options = SqliteConnectOptions::new().filename(path).read_only(true);
    let pool = SqlitePool::connect_with(options)
        .await
        .map_err(unreadable)?;
    let result = async {
        let check: Vec<String> = sqlx::query_scalar("PRAGMA integrity_check")
            .fetch_all(&pool)
            .await
            .map_err(unreadable)?;
        if check != ["ok"] {
            return Err(damaged());
        }
        let tables: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN (?, ?, ?, ?, ?, ?)",
        )
        .bind(ZENI_TABLES[0])
        .bind(ZENI_TABLES[1])
        .bind(ZENI_TABLES[2])
        .bind(ZENI_TABLES[3])
        .bind(ZENI_TABLES[4])
        .bind(ZENI_TABLES[5])
        .fetch_one(&pool)
        .await?;
        if tables != ZENI_TABLES.len() as i64 {
            return Err(not_zeni());
        }
        let triggers: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'trigger' AND (\
             (name = 'imports_raw_no_update' AND tbl_name = 'imports') OR \
             (name = 'raw_transactions_no_update' AND tbl_name = 'raw_transactions'))",
        )
        .fetch_one(&pool)
        .await?;
        if triggers != 2 {
            return Err(AppError::Backup(
                "That backup is missing Zeni's protection for imported data, so it can't be restored."
                    .into(),
            ));
        }
        let version: Option<i64> =
            sqlx::query_scalar("SELECT MAX(version) FROM _sqlx_migrations WHERE success")
                .fetch_one(&pool)
                .await?;
        let newest = sqlx::migrate!("./migrations")
            .migrations
            .iter()
            .map(|migration| migration.version)
            .max();
        if version > newest {
            return Err(AppError::Backup(
                "That backup is from a newer version of Zeni. Update Zeni, then restore it.".into(),
            ));
        }
        Ok(())
    }
    .await;
    pool.close().await;
    result
}

fn clear_dir(path: &Path) -> std::io::Result<()> {
    match fs::remove_dir_all(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

fn stage(source: &Path, data_dir: &Path) -> Result<PathBuf, AppError> {
    let temp = data_dir.join(".zeni-restore.tmp");
    let staging = data_dir.join(STAGED_ATTACHMENTS);
    let result = (|| {
        clear_dir(&staging)?;
        clear_dir(&data_dir.join(OLD_ATTACHMENTS))?;
        db::create_private_dir(&staging)?;
        if is_zip(source) {
            unpack(source, &temp, Some(&staging))?;
        } else {
            fs::copy(source, &temp)?;
        }
        fs::set_permissions(&temp, Permissions::from_mode(0o600))?;
        Ok::<_, AppError>(())
    })();
    if let Err(error) = result {
        discard(&temp, data_dir);
        return Err(error);
    }
    Ok(temp)
}

fn discard(temp: &Path, data_dir: &Path) {
    let _ = fs::remove_file(temp);
    let _ = clear_dir(&data_dir.join(STAGED_ATTACHMENTS));
}

fn swap_attachments(data_dir: &Path) -> Result<(), AppError> {
    let live = data_dir.join(ATTACHMENTS);
    let old = data_dir.join(OLD_ATTACHMENTS);
    let had_live = live.exists();
    if had_live {
        fs::rename(&live, &old)?;
    }
    if let Err(error) = fs::rename(data_dir.join(STAGED_ATTACHMENTS), &live) {
        if had_live {
            let _ = fs::rename(&old, &live);
        }
        return Err(error.into());
    }
    Ok(())
}

fn put_back_attachments(data_dir: &Path) {
    let live = data_dir.join(ATTACHMENTS);
    let old = data_dir.join(OLD_ATTACHMENTS);
    let _ = clear_dir(&live);
    if old.exists() {
        let _ = fs::rename(&old, &live);
    }
}

fn install(temp: &Path, db_path: &Path) -> Result<(), AppError> {
    let dir = data_dir(db_path);
    if let Err(error) = swap_attachments(dir) {
        discard(temp, dir);
        return Err(error);
    }
    if let Err(error) = swap_or_discard(temp, db_path) {
        put_back_attachments(dir);
        return Err(error);
    }
    let _ = clear_dir(&dir.join(OLD_ATTACHMENTS));
    Ok(())
}

fn swap(temp: &Path, db_path: &Path) -> Result<(), AppError> {
    for suffix in ["-wal", "-shm"] {
        let mut side = db_path.as_os_str().to_owned();
        side.push(suffix);
        match fs::remove_file(PathBuf::from(side)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    Ok(fs::rename(temp, db_path)?)
}

fn swap_or_discard(temp: &Path, db_path: &Path) -> Result<(), AppError> {
    let result = swap(temp, db_path);
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

async fn reopen(db_path: &Path) -> Result<Database, AppError> {
    Ok(Database {
        pool: db::open(db_path).await?,
        path: db_path.to_path_buf(),
    })
}

fn set_db(state: &AppState, database: Result<Database, AppError>) {
    *state.db.write().unwrap_or_else(PoisonError::into_inner) =
        database.map_err(|error| format!("Couldn't open the database: {error}"));
}

async fn replace(
    state: &AppState,
    pool: SqlitePool,
    db_path: &Path,
    source: &Path,
    fallback: Option<&Path>,
    data_state_note: &str,
) -> Result<(), AppError> {
    let kept = with_data_state(data_state_note);
    let temp = stage(source, data_dir(db_path))
        .map_err(backup_error("Couldn't restore that backup"))
        .map_err(&kept)?;
    if let Err(error) = validate(&temp).await {
        discard(&temp, data_dir(db_path));
        return Err(kept(error));
    }
    pool.close().await;
    if let Err(error) = install(&temp, db_path) {
        set_db(state, reopen(db_path).await);
        return Err(kept(backup_error("Couldn't restore that backup")(error)));
    }
    match reopen(db_path).await {
        Ok(database) => {
            let _ = set_meta(&database.pool, "last_run_version", version::APP_VERSION).await;
            set_db(state, Ok(database));
            Ok(())
        }
        Err(error) => {
            let Some(safety) = fallback else {
                set_db(state, Err(AppError::Backup(error.to_string())));
                return Err(AppError::Backup(format!(
                    "Couldn't open your previous data: {} Zeni can't open its database. \
                     Your previous data is still in the safety copy in the backup folder.",
                    sentence(&error)
                )));
            };
            let back = async {
                install(&stage(safety, data_dir(db_path))?, db_path)?;
                reopen(db_path).await
            }
            .await;
            let error = sentence(&error);
            let message = if back.is_ok() {
                format!("Couldn't open the restored backup: {error} Your data was put back.")
            } else {
                let name = safety
                    .file_name()
                    .map(|name| name.to_string_lossy())
                    .unwrap_or_default();
                format!(
                    "Couldn't open the restored backup: {error} Putting your data back failed \
                     too, so your data is in the safety copy {name} in the backup folder."
                )
            };
            set_db(state, back);
            Err(AppError::Backup(message))
        }
    }
}

fn after_replace(state: &AppState, undo_path: Option<PathBuf>) {
    *state.session.lock().unwrap_or_else(PoisonError::into_inner) = None;
    *state
        .pending_import
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = None;
    *state
        .backup
        .picked_file
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = None;
    *state
        .backup
        .undo_path
        .lock()
        .unwrap_or_else(PoisonError::into_inner) = undo_path;
}

pub async fn restore(state: &AppState, request: RestoreBackupRequest) -> Result<(), AppError> {
    let (pool, db_path) = unlocked(state)?;
    let source = match request.source {
        RestoreSource::Backup { file_name } => {
            if parse_name(&file_name).is_none() {
                return Err(AppError::Validation(
                    "That isn't a Zeni backup name.".into(),
                ));
            }
            folder(&pool, &db_path).await?.0.join(file_name)
        }
        RestoreSource::PickedFile => state
            .backup
            .picked_file
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
            .ok_or_else(|| AppError::NotFound("Pick a backup file first.".into()))?,
    };
    let kept = with_data_state(UNCHANGED);
    validate_source(&source, data_dir(&db_path))
        .await
        .map_err(&kept)?;
    jobs::stop_and_wait(&state.jobs).await;
    let safety = async {
        let folder = ready_folder(&pool, &db_path).await?;
        write(
            &pool,
            &folder,
            BackupKind::Safety,
            &*state.clock,
            &attachments_dir(&db_path),
        )
        .await
    }
    .await
    .map_err(backup_error("Couldn't make a safety copy"))
    .map_err(&kept)?;
    replace(state, pool, &db_path, &source, Some(&safety), UNCHANGED).await?;
    after_replace(state, Some(safety));
    Ok(())
}

pub async fn undo_restore(state: &AppState) -> Result<(), AppError> {
    let (pool, db_path) = db::current(state)?;
    let undo = state
        .backup
        .undo_path
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone()
        .ok_or_else(|| AppError::NotFound("There's no restore to undo.".into()))?;
    validate_source(&undo, data_dir(&db_path))
        .await
        .map_err(with_data_state(STILL_RESTORED))?;
    jobs::stop_and_wait(&state.jobs).await;
    replace(state, pool, &db_path, &undo, None, STILL_RESTORED).await?;
    after_replace(state, None);
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;
    use crate::accounts::sample_account;
    use crate::testkit::{FixedClock, PASSWORD, TestDb, missing_db, run};
    use crate::types::{
        BillType, BudgetMonthRequest, DeleteBillRequest, JobKind, JobOutcome, NewBill, PlanKind,
        SecurityStatus, SetPlannedAmountRequest, SetupRequest, SystemClock, UnlockRequest,
    };
    use crate::{budget, startup};

    const OTHER_PASSWORD: &str = "a different long password";

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    fn fixture(name: &str) -> Fixture {
        Fixture(TestDb::empty(name))
    }

    impl Fixture {
        fn setup(&self, password: &str, account: &str) {
            let mut new_account = sample_account();
            new_account.name = account.into();
            let request = SetupRequest {
                master_password: password.into(),
                account: new_account,
            };
            run(security::complete_setup(
                &self.state,
                &self.keyring,
                request,
            ))
            .unwrap();
        }
        fn pool(&self) -> SqlitePool {
            security::pool(&self.state).unwrap()
        }
        fn folder(&self) -> PathBuf {
            self.dir.join("backups")
        }
        fn lock(&self) {
            *self.state.session.lock().unwrap() = None;
        }
        fn status(&self) -> serde_json::Value {
            serde_json::to_value(run(security::status(&self.state, &self.keyring)).unwrap())
                .unwrap()
        }
        fn unlock(&self, password: &str) -> Result<(), AppError> {
            let request = UnlockRequest {
                master_password: password.into(),
            };
            run(security::unlock(&self.state, &self.keyring, request))
        }
        fn accounts(&self) -> Vec<String> {
            run(sqlx::query_scalar("SELECT name FROM accounts ORDER BY id").fetch_all(&self.pool()))
                .unwrap()
        }
        fn backups(&self) -> Vec<(String, BackupKind)> {
            backup_names(&self.folder()).unwrap()
        }
        fn back_up(&self) -> BackupFile {
            run(back_up_now(&self.state)).unwrap()
        }
        fn restore(&self, source: RestoreSource) -> Result<(), AppError> {
            run(restore(&self.state, RestoreBackupRequest { source }))
        }
        fn meta(&self, key: &str) -> Option<String> {
            run(meta(&self.pool(), key)).unwrap()
        }
        fn undo_path(&self) -> Option<PathBuf> {
            self.state.backup.undo_path.lock().unwrap().clone()
        }
    }

    fn by_name(file: &BackupFile) -> RestoreSource {
        RestoreSource::Backup {
            file_name: file.file_name.clone(),
        }
    }

    fn message(result: Result<impl Sized, AppError>) -> String {
        match result.err().expect("expected an error") {
            AppError::Backup(message) => message,
            other => panic!("expected a Backup error, got {other:?}"),
        }
    }

    #[test]
    fn names_follow_the_backup_pattern_only() {
        assert_eq!(
            parse_name("zeni-20261115-140322-pre-revert.db"),
            Some((BackupKind::PreRevert, "2026-11-15 14:03:22".into()))
        );
        assert_eq!(
            parse_name("zeni-20261115-140322-pre-revert.zip"),
            Some((BackupKind::PreRevert, "2026-11-15 14:03:22".into()))
        );
        for (kind, name) in KINDS {
            let file = format!("zeni-20260101-000000-{name}.db");
            assert_eq!(parse_name(&file).map(|parsed| parsed.0), Some(kind));
            let file = format!("zeni-20260101-000000-{name}.zip");
            assert_eq!(parse_name(&file).map(|parsed| parsed.0), Some(kind));
        }
        for name in [
            "zeni-old.db",
            "notes.txt",
            "zeni-20261115-140322-weekly.db",
            "zeni-2026111a-140322-manual.db",
            "zeni-20261115_140322-manual.db",
            "zeni-20261115-140322-manual.db.tmp",
            "zeni-20261115-140322-manual.zip.tmp",
            "zeni-20261115-140322-manual.tar",
            "zeni-20261115-140322-weekly.zip",
            "../zeni-20261115-140322-manual.zip",
            "../zeni-20261115-140322-manual.db",
            "zeni-20261115-14032é-manual.db",
        ] {
            assert_eq!(parse_name(name), None, "{name}");
        }
    }

    #[test]
    fn back_up_now_writes_private_valid_files_and_never_overwrites() {
        let f = fixture("manual");
        f.setup(PASSWORD, "Checking");
        let first = f.back_up();
        let second = f.back_up();
        assert_ne!(first.file_name, second.file_name);
        assert_eq!(mode(&f.folder()), 0o700);
        for file in [&first, &second] {
            let path = Path::new(&file.path);
            assert_eq!(file.kind, BackupKind::Manual);
            assert_eq!(mode(path), 0o600);
            assert_eq!(file.size_bytes, fs::metadata(path).unwrap().len());
            run(validate(&extract_db(&f, path))).unwrap();
        }
        let listed: Vec<_> = run(list(&f.state))
            .unwrap()
            .into_iter()
            .map(|file| file.file_name)
            .collect();
        assert_eq!(listed, [second.file_name.clone(), first.file_name.clone()]);
        assert_eq!(fs::read_dir(f.folder()).unwrap().count(), 2);
    }

    #[test]
    fn pre_update_writes_a_private_backup_that_pruning_keeps() {
        let f = fixture("pre-update");
        f.setup(PASSWORD, "Checking");
        let (pool, db_path) = db::current(&f.state).unwrap();
        let path = run(pre_update(&pool, &db_path, &SystemClock)).unwrap();
        assert_eq!(path.parent(), Some(f.folder().as_path()));
        assert_eq!(mode(&path), 0o600);
        run(validate(&extract_db(&f, &path))).unwrap();
        assert_eq!(f.backups().len(), 1);
        assert_eq!(f.backups()[0].1, BackupKind::PreUpdate);
        prune(&f.folder(), 0).unwrap();
        assert_eq!(f.backups()[0].1, BackupKind::PreUpdate);

        let listed = run(list(&f.state)).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].kind, BackupKind::PreUpdate);
        run(sqlx::query("UPDATE accounts SET name = 'Renamed'").execute(&f.pool())).unwrap();
        f.restore(by_name(&listed[0])).unwrap();
        assert_eq!(f.accounts(), ["Checking"]);
    }

    #[test]
    fn a_backup_during_an_open_write_is_consistent() {
        let f = fixture("consistent");
        f.setup(PASSWORD, "Checking");
        let pool = f.pool();
        let mut tx = run(pool.begin()).unwrap();
        run(
            sqlx::query("INSERT INTO app_meta (key, value) VALUES ('probe', 'x')")
                .execute(&mut *tx),
        )
        .unwrap();
        let file = f.back_up();
        run(tx.commit()).unwrap();
        let extracted = extract_db(&f, Path::new(&file.path));
        run(validate(&extracted)).unwrap();
        let copy = run(SqlitePool::connect_with(
            SqliteConnectOptions::new()
                .filename(&extracted)
                .read_only(true),
        ))
        .unwrap();
        let probe: Option<String> = run(sqlx::query_scalar(
            "SELECT value FROM app_meta WHERE key = 'probe'",
        )
        .fetch_optional(&copy))
        .unwrap();
        assert_eq!(probe, None, "the uncommitted row isn't in the backup");
        run(copy.close());
    }

    #[test]
    fn data_commands_need_an_unlocked_database() {
        let f = fixture("gating");
        f.setup(PASSWORD, "Checking");
        f.lock();
        let kind = |error: AppError| serde_json::to_value(error).unwrap()["kind"].clone();
        let locked = |result: Result<(), AppError>| kind(result.unwrap_err());
        let state = &f.state;
        assert_eq!(locked(run(settings(state)).map(drop)), "Locked");
        assert_eq!(locked(run(set_folder(state, &f.dir)).map(drop)), "Locked");
        let keep = SetBackupRetentionRequest { keep_automatic: 3 };
        assert_eq!(locked(run(set_retention(state, keep)).map(drop)), "Locked");
        assert_eq!(locked(run(back_up_now(state)).map(drop)), "Locked");
        assert_eq!(locked(run(list(state)).map(drop)), "Locked");
        assert_eq!(
            locked(run(pick(state, f.dir.join("zeni.db"))).map(drop)),
            "Locked"
        );
        assert_eq!(locked(f.restore(RestoreSource::PickedFile)), "Locked");
        assert_eq!(locked(run(undo_restore(state))), "NotFound");

        let missing = missing_db();
        let database = |result: Result<(), AppError>| kind(result.unwrap_err());
        assert_eq!(database(run(settings(&missing)).map(drop)), "Database");
        assert_eq!(
            database(run(set_folder(&missing, &f.dir)).map(drop)),
            "Database"
        );
        let keep = SetBackupRetentionRequest { keep_automatic: 3 };
        assert_eq!(
            database(run(set_retention(&missing, keep)).map(drop)),
            "Database"
        );
        assert_eq!(
            database(run(pick(&missing, f.dir.join("zeni.db"))).map(drop)),
            "Database"
        );
        let request = RestoreBackupRequest {
            source: RestoreSource::PickedFile,
        };
        assert_eq!(database(run(restore(&missing, request))), "Database");
        assert_eq!(database(run(back_up_now(&missing)).map(drop)), "Database");
        assert_eq!(database(run(list(&missing)).map(drop)), "Database");
        assert_eq!(database(run(undo_restore(&missing))), "Database");
        assert_eq!(database(run(before_revert(&missing))), "Database");
    }

    #[test]
    fn settings_default_and_change_folder_and_retention() {
        let f = fixture("settings");
        f.setup(PASSWORD, "Checking");
        let defaults = run(settings(&f.state)).unwrap();
        assert_eq!(defaults.folder, f.folder().display().to_string());
        assert!(defaults.is_default_folder);
        assert_eq!(defaults.keep_automatic, 14);
        assert_eq!(defaults.daily_warning, None);

        let elsewhere = f.dir.join("elsewhere");
        fs::create_dir(&elsewhere).unwrap();
        let changed = run(set_folder(&f.state, &elsewhere)).unwrap();
        assert_eq!(changed.folder, elsewhere.display().to_string());
        assert!(!changed.is_default_folder);
        assert_eq!(
            fs::read_dir(&elsewhere).unwrap().count(),
            0,
            "probe removed"
        );
        let missing = f.dir.join("unplugged");
        assert!(message(run(set_folder(&f.state, &missing))).contains("isn't a folder"));
        assert!(matches!(
            run(set_folder(&f.state, Path::new("relative"))),
            Err(AppError::Validation(_))
        ));
        run(set_meta(
            &f.pool(),
            "backup_folder",
            missing.to_str().unwrap(),
        ))
        .unwrap();
        assert!(message(run(back_up_now(&f.state))).contains("is missing"));
        assert!(!missing.exists());

        for keep_automatic in [0, 366] {
            let request = SetBackupRetentionRequest { keep_automatic };
            assert!(matches!(
                run(set_retention(&f.state, request)),
                Err(AppError::Validation(_))
            ));
        }
        run(set_meta(
            &f.pool(),
            "backup_folder",
            elsewhere.to_str().unwrap(),
        ))
        .unwrap();
        for keep_automatic in [1, 365, 3] {
            let request = SetBackupRetentionRequest { keep_automatic };
            assert_eq!(
                run(set_retention(&f.state, request))
                    .unwrap()
                    .keep_automatic,
                keep_automatic
            );
        }
    }

    #[test]
    fn set_folder_reports_a_folder_it_cannot_write() {
        let f = fixture("read-only");
        f.setup(PASSWORD, "Checking");
        let read_only = f.dir.join("read-only");
        fs::create_dir(&read_only).unwrap();
        fs::set_permissions(&read_only, Permissions::from_mode(0o500)).unwrap();
        let result = run(set_folder(&f.state, &read_only));
        fs::set_permissions(&read_only, Permissions::from_mode(0o700)).unwrap();
        let error = message(result);
        assert!(
            error.starts_with(&format!("Zeni can't write to {}: ", read_only.display())),
            "{error}"
        );
        assert_eq!(fs::read_dir(&read_only).unwrap().count(), 0);
        let defaults = run(settings(&f.state)).unwrap();
        assert!(defaults.is_default_folder, "the folder wasn't stored");
    }

    #[test]
    fn retention_change_prunes_old_automatic_backups() {
        let f = fixture("retention-prune");
        f.setup(PASSWORD, "Checking");
        fs::create_dir_all(f.folder()).unwrap();
        for name in [
            "zeni-20261113-090000-daily.db",
            "zeni-20261112-090000-pre-revert.db",
            "zeni-20261111-090000-daily.db",
            "zeni-20261101-090000-manual.db",
        ] {
            fs::write(f.folder().join(name), b"").unwrap();
        }
        let request = SetBackupRetentionRequest { keep_automatic: 1 };
        run(set_retention(&f.state, request)).unwrap();
        let left: Vec<_> = f.backups().into_iter().map(|(name, _)| name).collect();
        assert_eq!(
            left,
            [
                "zeni-20261113-090000-daily.db",
                "zeni-20261101-090000-manual.db"
            ]
        );
    }

    #[test]
    fn retention_keeps_the_newest_automatic_backups_only() {
        let dir = db::temp_dir("backup-prune");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let kept = [
            "zeni-20261113-090000-daily.db",
            "zeni-20261112-150000-pre-revert.db",
            "zeni-20261112-120000-pre-delete.db",
            "zeni-20261112-090000-daily.db",
            "zeni-20261101-090000-manual.db",
            "zeni-20261102-090000-safety.db",
            "notes.txt",
            "zeni-old.db",
        ];
        let pruned = [
            "zeni-20261109-090000-pre-delete.db",
            "zeni-20261111-090000-daily.db",
            "zeni-20261110-090000-daily.db",
        ];
        for name in kept.iter().chain(&pruned) {
            fs::write(dir.join(name), b"").unwrap();
        }
        prune(&dir, 4).unwrap();
        let mut left: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        let mut expected: Vec<_> = kept.iter().map(|name| name.to_string()).collect();
        expected.sort();
        assert_eq!(left, expected);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_daily_backup_follows_the_clock() {
        let mut f = fixture("daily-clock");
        let names = |f: &Fixture| -> Vec<String> {
            let names = backup_names(&f.folder()).unwrap();
            names.into_iter().map(|(name, _)| name).collect()
        };
        f.0.state.clock = Box::new(FixedClock::at("2026-01-01 09:00:00"));
        run(daily_backup(&f.state));
        assert_eq!(names(&f), ["zeni-20260101-090000-daily.zip"]);
        f.0.state.clock = Box::new(FixedClock::at("2026-01-01 23:59:59"));
        run(daily_backup(&f.state));
        assert_eq!(names(&f).len(), 1, "same day");
        f.0.state.clock = Box::new(FixedClock::at("2026-01-02 00:00:00"));
        run(daily_backup(&f.state));
        assert_eq!(names(&f)[0], "zeni-20260102-000000-daily.zip");
        assert_eq!(f.meta("last_daily_backup").as_deref(), Some("2026-01-02"));
    }

    #[test]
    fn the_daily_backup_runs_once_a_day_and_warns_on_failure() {
        let f = fixture("daily");
        run(daily_backup(&f.state));
        let today = f.state.clock.today();
        assert_eq!(f.meta("last_daily_backup"), Some(today));
        assert_eq!(f.backups().len(), 1);
        assert_eq!(f.backups()[0].1, BackupKind::Daily);
        run(daily_backup(&f.state));
        assert_eq!(
            f.backups().len(),
            1,
            "a later launch the same day backs up nothing"
        );
        assert_eq!(*f.state.backup.daily_warning.lock().unwrap(), None);

        let pool = f.pool();
        run(set_meta(&pool, "last_daily_backup", "2000-01-01")).unwrap();
        run(set_meta(
            &pool,
            "backup_folder",
            f.dir.join("unplugged").to_str().unwrap(),
        ))
        .unwrap();
        run(daily_backup(&f.state));
        let warning = f
            .state
            .backup
            .daily_warning
            .lock()
            .unwrap()
            .clone()
            .unwrap();
        assert!(warning.contains("is missing"), "{warning}");
        assert_eq!(f.meta("last_daily_backup").as_deref(), Some("2000-01-01"));
    }

    #[test]
    fn restore_replaces_the_data_keeps_a_safety_copy_and_undo_puts_it_back() {
        let f = fixture("restore");
        f.setup(PASSWORD, "Checking");
        let old = f.back_up();
        f.account("Savings");
        *f.state.backup.picked_file.lock().unwrap() = Some(f.dir.join("x.db"));

        f.restore(by_name(&old)).unwrap();
        assert_eq!(f.accounts(), ["Checking"]);
        assert!(security::session_key(&f.state).is_err(), "locked again");
        assert_eq!(*f.state.backup.picked_file.lock().unwrap(), None);
        let safety = f.undo_path().unwrap();
        assert!(
            f.backups()
                .iter()
                .any(|(_, kind)| *kind == BackupKind::Safety)
        );
        assert_eq!(mode(&f.dir.join("zeni.db")), 0o600);
        assert!(!f.dir.join(".zeni-restore.tmp").exists());
        assert_eq!(f.status()["state"], "unlocked");
        f.back_up();

        run(undo_restore(&f.state)).unwrap();
        assert_eq!(f.accounts(), ["Checking", "Savings"]);
        assert_eq!(f.undo_path(), None);
        assert!(safety.exists(), "the safety copy stays in the folder");
        assert_eq!(f.status()["state"], "unlocked");
    }

    #[test]
    fn budgets_come_back_after_a_restore() {
        let f = fixture("restore-budget");
        f.setup(PASSWORD, "Checking");
        let budget = |f: &Fixture| {
            run(budget::month(
                &f.state,
                BudgetMonthRequest {
                    month: None,
                    owners: None,
                },
            ))
            .unwrap()
        };
        let month = budget(&f).month;
        let bill = run(budget::add(
            &f.state,
            NewBill {
                month,
                name: "Rent".into(),
                bill_type: BillType::Need,
                owner: sample_account().owner,
                amount: "1000".into(),
                category_id: f.category_id("Housing"),
            },
        ))
        .unwrap();
        let plan = |f: &Fixture, kind, amount: &str| {
            run(budget::set_planned_amount(
                &f.state,
                SetPlannedAmountRequest {
                    month: budget(f).month,
                    owner: sample_account().owner,
                    kind,
                    amount: amount.into(),
                },
            ))
            .unwrap();
        };
        plan(&f, PlanKind::Income, "77");
        plan(&f, PlanKind::Savings, "33");
        let before = budget(&f);
        let old = f.back_up();
        plan(&f, PlanKind::Income, "0");
        plan(&f, PlanKind::Savings, "0");
        run(budget::delete(&f.state, DeleteBillRequest { id: bill.id })).unwrap();
        assert_ne!(budget(&f), before);
        f.restore(by_name(&old)).unwrap();
        assert_eq!(budget(&f), before);
    }

    #[test]
    fn restore_and_undo_record_the_running_version() {
        let f = fixture("running-version");
        f.setup(PASSWORD, "Checking");
        run(set_meta(&f.pool(), "last_run_version", "0.1.0")).unwrap();
        let old = f.back_up();
        let current = |key: &str| run(meta(&db::current(&f.state).unwrap().0, key)).unwrap();
        let starts_quietly = || {
            let database = run(startup::prepare(&f.dir, false)).unwrap();
            run(database.pool.close());
            assert!(
                !f.backups()
                    .iter()
                    .any(|(_, kind)| *kind == BackupKind::PreUpdate)
            );
            assert_eq!(current("release_notes_since"), None);
        };

        f.restore(by_name(&old)).unwrap();
        assert_eq!(
            current("last_run_version").as_deref(),
            Some(version::APP_VERSION)
        );
        starts_quietly();

        run(undo_restore(&f.state)).unwrap();
        assert_eq!(
            current("last_run_version").as_deref(),
            Some(version::APP_VERSION)
        );
        starts_quietly();
    }

    #[test]
    fn restore_stops_the_running_job_and_waits_for_it_first() {
        let f = fixture("restore-job");
        f.setup(PASSWORD, "Checking");
        let old = f.back_up();
        let pool = f.pool();
        let label = "Build zeni-1";
        jobs::start(
            &f.state.jobs,
            JobKind::Build,
            label.into(),
            move |ctx| async move {
                while !ctx.cancelled() {
                    std::thread::sleep(Duration::from_millis(2));
                }
                std::thread::sleep(Duration::from_millis(50));
                sqlx::query("INSERT INTO app_meta (key, value) VALUES ('job_write', 'x')")
                    .execute(&pool)
                    .await
                    .unwrap();
                JobOutcome {
                    kind: JobKind::Build,
                    label: label.into(),
                    cancelled: true,
                    error: None,
                    summary: None,
                }
            },
        )
        .unwrap();

        f.restore(by_name(&old)).unwrap();
        let status = jobs::status(&f.state.jobs);
        assert!(status.running.is_none());
        let last = status.last.unwrap();
        assert!(
            last.cancelled && last.error.is_none(),
            "the job ended cleanly"
        );
        assert_eq!(f.meta("job_write"), None);
        run(undo_restore(&f.state)).unwrap();
        assert_eq!(f.meta("job_write").as_deref(), Some("x"));
    }

    #[test]
    fn restore_by_name_accepts_a_safety_copy() {
        let f = fixture("restore-safety");
        f.setup(PASSWORD, "Checking");
        let old = f.back_up();
        f.account("Savings");
        f.restore(by_name(&old)).unwrap();
        assert_eq!(f.accounts(), ["Checking"]);
        assert_eq!(f.status()["state"], "unlocked");
        let (safety, _) = f
            .backups()
            .into_iter()
            .find(|(_, kind)| *kind == BackupKind::Safety)
            .unwrap();

        f.restore(RestoreSource::Backup { file_name: safety })
            .unwrap();
        assert_eq!(f.accounts(), ["Checking", "Savings"]);
    }

    #[test]
    fn restore_rejects_damaged_foreign_and_newer_files_and_changes_nothing() {
        let f = fixture("reject");
        f.setup(PASSWORD, "Checking");
        let good = f.back_up();
        let not_zeni = format!("That file isn't a Zeni backup.{UNCHANGED}");

        let notes = not_a_backup(&f);
        assert_eq!(run(pick(&f.state, notes)).unwrap().kind, BackupKind::Other);
        assert_eq!(message(f.restore(RestoreSource::PickedFile)), not_zeni);

        let other = f.dir.join("other.db");
        let pool = run(SqlitePool::connect_with(
            SqliteConnectOptions::new()
                .filename(&other)
                .create_if_missing(true),
        ))
        .unwrap();
        run(sqlx::query("CREATE TABLE notes (body TEXT)").execute(&pool)).unwrap();
        run(pool.close());
        run(pick(&f.state, other)).unwrap();
        assert_eq!(message(f.restore(RestoreSource::PickedFile)), not_zeni);

        let damaged = f.dir.join("damaged.db");
        let mut bytes = fs::read(extract_db(&f, Path::new(&good.path))).unwrap();
        bytes[4096..].fill(0x55);
        fs::write(&damaged, bytes).unwrap();
        run(pick(&f.state, damaged)).unwrap();
        assert_eq!(
            message(f.restore(RestoreSource::PickedFile)),
            format!("That file is damaged, so it can't be restored.{UNCHANGED}")
        );

        let newer = f.dir.join("newer.db");
        fs::write(&newer, zip_entry(Path::new(&good.path), "zeni.db")).unwrap();
        let pool = run(SqlitePool::connect_with(
            SqliteConnectOptions::new().filename(&newer),
        ))
        .unwrap();
        run(sqlx::query(
            "INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) \
             VALUES (99999, 'future', TRUE, x'00', 0)",
        )
        .execute(&pool))
        .unwrap();
        run(pool.close());
        run(pick(&f.state, newer)).unwrap();
        assert_eq!(
            message(f.restore(RestoreSource::PickedFile)),
            format!(
                "That backup is from a newer version of Zeni. Update Zeni, then restore it.{UNCHANGED}"
            )
        );

        let outside = RestoreSource::Backup {
            file_name: "../zeni.db".into(),
        };
        assert!(matches!(f.restore(outside), Err(AppError::Validation(_))));

        assert_eq!(f.backups().len(), 1);
        assert_eq!(f.accounts(), ["Checking"]);
        assert_eq!(f.undo_path(), None);
        assert!(security::session_key(&f.state).is_ok());
    }

    #[test]
    fn an_older_schema_is_migrated_after_restore() {
        let f = fixture("older");
        f.setup(PASSWORD, "Checking");
        let old = f.dir.join("old.db");
        let mut migrator = sqlx::migrate!("./migrations");
        let newest = migrator.migrations.len();
        migrator.migrations = migrator.migrations[..newest - 1].to_vec().into();
        let options = SqliteConnectOptions::new()
            .filename(&old)
            .create_if_missing(true);
        let pool = run(SqlitePool::connect_with(options)).unwrap();
        run(migrator.run(&pool)).unwrap();
        run(pool.close());

        run(pick(&f.state, old)).unwrap();
        f.restore(RestoreSource::PickedFile).unwrap();
        let applied = run(db::applied_migrations(&f.pool())).unwrap();
        assert_eq!(applied as usize, newest);
    }

    fn broken_backup(f: &Fixture) -> BackupFile {
        let mut broken = f.back_up();
        let extracted = extract_db(f, Path::new(&broken.path));
        broken.file_name = "zeni-20200101-000000-manual.db".into();
        let placed = f.folder().join(&broken.file_name);
        fs::rename(&extracted, &placed).unwrap();
        broken.path = placed.display().to_string();
        let options = SqliteConnectOptions::new().filename(&broken.path);
        let pool = run(SqlitePool::connect_with(options)).unwrap();
        run(sqlx::query(
            "DELETE FROM _sqlx_migrations WHERE version = (SELECT MAX(version) FROM _sqlx_migrations)",
        )
        .execute(&pool))
        .unwrap();
        run(pool.close());
        broken
    }

    #[test]
    fn a_restored_file_that_fails_to_migrate_puts_the_data_back() {
        let f = fixture("fallback");
        f.setup(PASSWORD, "Checking");
        let broken = broken_backup(&f);
        run(sqlx::query("UPDATE accounts SET name = 'Changed'").execute(&f.pool())).unwrap();

        let error = message(f.restore(by_name(&broken)));
        assert!(
            error.starts_with("Couldn't open the restored backup: while executing migration"),
            "{error}"
        );
        assert!(error.ends_with(". Your data was put back."), "{error}");
        assert!(!error.contains(".."), "{error}");
        assert_eq!(f.accounts(), ["Changed"]);
        assert_eq!(f.undo_path(), None);
    }

    #[test]
    fn a_double_failure_names_the_safety_copy_holding_the_data() {
        let f = fixture("double");
        f.setup(PASSWORD, "Checking");
        let broken = broken_backup(&f);
        let safety = f.folder().join("zeni-20260101-000000-safety.db");
        let db_path = f.dir.join("zeni.db");
        let error = message(run(replace(
            &f.state,
            f.pool(),
            &db_path,
            Path::new(&broken.path),
            Some(&safety),
            UNCHANGED,
        )));
        assert!(
            error.starts_with("Couldn't open the restored backup: "),
            "{error}"
        );
        assert!(
            error.ends_with(
                ". Putting your data back failed too, so your data is in the safety copy \
                 zeni-20260101-000000-safety.db in the backup folder."
            ),
            "{error}"
        );
        assert!(!error.contains(&*f.dir.to_string_lossy()), "{error}");
    }

    #[test]
    fn an_undo_whose_safety_copy_wont_open_says_so() {
        let f = fixture("undo-broken");
        f.setup(PASSWORD, "Checking");
        let broken = broken_backup(&f);
        *f.state.backup.undo_path.lock().unwrap() = Some(PathBuf::from(&broken.path));
        let error = message(run(undo_restore(&f.state)));
        assert!(
            error.starts_with("Couldn't open your previous data: "),
            "{error}"
        );
        assert!(
            error.ends_with(
                ". Zeni can't open its database. Your previous data is still in the \
                 safety copy in the backup folder."
            ),
            "{error}"
        );
        assert!(Path::new(&broken.path).exists());
    }

    #[test]
    fn restore_across_a_reset_asks_for_the_old_password_and_undo_returns() {
        let f = fixture("reset");
        f.setup(PASSWORD, "Before");
        let old = f.back_up();
        f.lock();
        run(security::reset(&f.state, &f.keyring)).unwrap();
        f.setup(OTHER_PASSWORD, "After");

        f.restore(by_name(&old)).unwrap();
        assert_eq!(
            f.status(),
            serde_json::json!({ "state": "locked", "reason": "keyMissing", "canUndoRestore": true })
        );
        assert!(matches!(
            f.unlock(OTHER_PASSWORD),
            Err(AppError::WrongPassword(_))
        ));
        f.unlock(PASSWORD).unwrap();
        assert_eq!(f.accounts(), ["Before"]);

        run(undo_restore(&f.state)).unwrap();
        assert_eq!(f.accounts(), ["After"]);
        assert!(matches!(
            run(security::status(&f.state, &f.keyring)).unwrap(),
            SecurityStatus::Unlocked { .. }
        ));
        assert_eq!(f.undo_path(), None);
    }

    fn valid_copy(f: &Fixture, name: &str) -> PathBuf {
        let path = f.dir.join(name);
        fs::write(&path, zeni_db_bytes(f)).unwrap();
        path
    }

    fn extract_db(f: &Fixture, archive: &Path) -> PathBuf {
        let name = archive.file_name().unwrap().to_string_lossy();
        let path = f.dir.join(format!("extracted-{name}.db"));
        fs::write(&path, zip_entry(archive, "zeni.db")).unwrap();
        path
    }

    fn not_a_backup(f: &Fixture) -> PathBuf {
        let notes = f.dir.join("notes.txt");
        fs::write(&notes, "hello").unwrap();
        notes
    }

    #[test]
    fn a_side_file_that_cant_be_removed_leaves_the_current_data() {
        let f = fixture("side-file");
        f.setup(PASSWORD, "Checking");
        let old = f.back_up();
        run(sqlx::query("UPDATE accounts SET name = 'Changed'").execute(&f.pool())).unwrap();
        let shm = f.dir.join("zeni.db-shm");
        fs::create_dir(&shm).unwrap();
        fs::write(shm.join("x"), b"").unwrap();

        let error = message(f.restore(by_name(&old)));
        assert_eq!(f.accounts(), ["Changed"]);
        assert!(error.ends_with(UNCHANGED), "{error}");
        assert_eq!(f.undo_path(), None);
        assert!(security::session_key(&f.state).is_ok());
        assert!(!f.dir.join(".zeni-restore.tmp").exists());
    }

    #[test]
    fn a_failed_swap_removes_the_staged_copy() {
        let f = fixture("swap-discard");
        f.setup(PASSWORD, "Checking");
        let db_path = f.dir.join("zeni.db");
        let before = fs::read(&db_path).unwrap();
        let temp = stage(&valid_copy(&f, "good.db"), &f.dir).unwrap();
        let shm = f.dir.join("zeni.db-shm");
        fs::create_dir(&shm).unwrap();
        fs::write(shm.join("x"), b"").unwrap();
        assert!(swap_or_discard(&temp, &db_path).is_err());
        assert!(!temp.exists());
        assert_eq!(fs::read(&db_path).unwrap(), before);
    }

    #[test]
    fn replace_rejects_a_staged_copy_that_isnt_a_zeni_backup() {
        let f = fixture("staged");
        f.setup(PASSWORD, "Checking");
        let notes = not_a_backup(&f);
        let db_path = f.dir.join("zeni.db");
        for note in [UNCHANGED, STILL_RESTORED] {
            let result = run(replace(&f.state, f.pool(), &db_path, &notes, None, note));
            assert_eq!(
                message(result),
                format!("That file isn't a Zeni backup.{note}")
            );
            assert_eq!(f.accounts(), ["Checking"]);
            assert!(!f.dir.join(".zeni-restore.tmp").exists());
        }
    }

    #[test]
    fn a_backup_without_the_imported_data_triggers_is_rejected() {
        let f = fixture("triggers");
        f.setup(PASSWORD, "Checking");
        let missing =
            "That backup is missing Zeni's protection for imported data, so it can't be restored.";
        for statements in [
            &["DROP TRIGGER imports_raw_no_update"][..],
            &["DROP TRIGGER raw_transactions_no_update"],
            &[
                "DROP TRIGGER imports_raw_no_update",
                "CREATE TRIGGER imports_raw_no_update BEFORE UPDATE ON accounts \
                 BEGIN SELECT RAISE(ABORT, 'no'); END",
            ],
        ] {
            let path = valid_copy(&f, "no-trigger.db");
            let pool = run(SqlitePool::connect_with(
                SqliteConnectOptions::new().filename(&path),
            ))
            .unwrap();
            for statement in statements {
                run(sqlx::query(*statement).execute(&pool)).unwrap();
            }
            run(pool.close());
            let drop = statements[0];
            assert_eq!(message(run(validate(&path))), missing, "{drop}");
            run(pick(&f.state, path)).unwrap();
            assert_eq!(
                message(f.restore(RestoreSource::PickedFile)),
                format!("{missing}{UNCHANGED}"),
                "{drop}"
            );
        }
        assert_eq!(f.accounts(), ["Checking"]);
        assert_eq!(f.undo_path(), None);
    }

    #[test]
    fn restore_and_undo_failures_say_what_happened_to_the_data() {
        let f = fixture("messages");
        f.setup(PASSWORD, "Checking");
        let good = valid_copy(&f, "good.db");
        let notes = not_a_backup(&f);
        let not_zeni = "That file isn't a Zeni backup.";
        let temp = f.dir.join(".zeni-restore.tmp");
        let shm = f.dir.join("zeni.db-shm");
        let staging = "Couldn't restore that backup: Is a directory (os error 21).";

        run(pick(&f.state, notes.clone())).unwrap();
        let restore = || message(f.restore(RestoreSource::PickedFile));
        assert_eq!(restore(), format!("{not_zeni}{UNCHANGED}"));
        run(pick(&f.state, good.clone())).unwrap();
        fs::create_dir(&temp).unwrap();
        assert_eq!(restore(), format!("{staging}{UNCHANGED}"));
        fs::remove_dir(&temp).unwrap();
        fs::create_dir(&shm).unwrap();
        assert_eq!(restore(), format!("{staging}{UNCHANGED}"));
        fs::remove_dir(&shm).unwrap();
        let folder = f.dir.join("unplugged");
        run(set_meta(
            &f.pool(),
            "backup_folder",
            folder.to_str().unwrap(),
        ))
        .unwrap();
        let error = restore();
        assert!(
            error.starts_with("Couldn't make a safety copy: The backup folder "),
            "{error}"
        );
        assert!(
            error.ends_with(&format!(
                "is missing. Plug in its drive or choose another folder.{UNCHANGED}"
            )),
            "{error}"
        );
        assert_eq!(f.accounts(), ["Checking"]);

        let undo = |path: &PathBuf| {
            *f.state.backup.undo_path.lock().unwrap() = Some(path.clone());
            message(run(undo_restore(&f.state)))
        };
        assert_eq!(undo(&notes), format!("{not_zeni}{STILL_RESTORED}"));
        fs::create_dir(&temp).unwrap();
        assert_eq!(undo(&good), format!("{staging}{STILL_RESTORED}"));
        fs::remove_dir(&temp).unwrap();
        fs::create_dir(&shm).unwrap();
        assert_eq!(undo(&good), format!("{staging}{STILL_RESTORED}"));
        assert_eq!(f.accounts(), ["Checking"]);
    }

    #[test]
    fn backups_keep_account_numbers_encrypted() {
        let f = fixture("encrypted");
        f.setup(PASSWORD, "Checking");
        let manual = f.back_up();
        run(daily_backup(&f.state));
        let numbers = "SELECT account_number, routing_number FROM accounts ORDER BY id";
        let live: Vec<(Vec<u8>, Vec<u8>)> =
            run(sqlx::query_as(numbers).fetch_all(&f.pool())).unwrap();
        for (name, _) in f.backups() {
            let path = f.folder().join(&name);
            let extracted = extract_db(&f, &path);
            let copy = run(SqlitePool::connect_with(
                SqliteConnectOptions::new()
                    .filename(&extracted)
                    .read_only(true),
            ))
            .unwrap();
            let stored: Vec<(Vec<u8>, Vec<u8>)> =
                run(sqlx::query_as(numbers).fetch_all(&copy)).unwrap();
            run(copy.close());
            assert_eq!(stored, live, "{name}");
            let bytes = fs::read(&extracted).unwrap();
            for plain in [&b"123456789012"[..], b"011000015"] {
                assert!(
                    !bytes.windows(plain.len()).any(|window| window == plain),
                    "{name}"
                );
            }
        }
        assert_eq!(f.backups().len(), 2);
        assert!(
            f.backups()
                .iter()
                .any(|(name, _)| *name == manual.file_name)
        );
    }

    fn attachments(f: &Fixture) -> PathBuf {
        f.dir.join("attachments")
    }

    fn put_attachment(f: &Fixture, rel: &str, bytes: &[u8]) {
        let path = attachments(f).join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    fn live_attachments(f: &Fixture) -> Vec<String> {
        fn walk(dir: &Path, prefix: &str, out: &mut Vec<String>) {
            let Ok(entries) = fs::read_dir(dir) else {
                return;
            };
            for entry in entries {
                let entry = entry.unwrap();
                let name = format!("{prefix}{}", entry.file_name().to_string_lossy());
                if entry.path().is_dir() {
                    walk(&entry.path(), &format!("{name}/"), out);
                } else {
                    out.push(name);
                }
            }
        }
        let mut out = Vec::new();
        walk(&attachments(f), "", &mut out);
        out.sort();
        out
    }

    fn zip_names(path: &Path) -> Vec<String> {
        let archive = zip::ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
        let mut names: Vec<String> = archive
            .file_names()
            .map(|name| name.unwrap().into_owned())
            .collect();
        names.sort();
        names
    }

    fn zip_entry(path: &Path, name: &str) -> Vec<u8> {
        use std::io::Read;
        let mut archive = zip::ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
        let mut bytes = Vec::new();
        archive
            .by_name(name)
            .unwrap()
            .read_to_end(&mut bytes)
            .unwrap();
        bytes
    }

    fn build_zip(path: &Path, entries: &[(&str, &[u8])]) {
        use std::io::Write;
        let mut writer = zip::ZipWriter::new(fs::File::create(path).unwrap());
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored)
            .unix_permissions(0o777);
        for (name, bytes) in entries {
            if name.ends_with('/') {
                writer.add_directory(*name, options).unwrap();
            } else {
                writer.start_file(*name, options).unwrap();
                writer.write_all(bytes).unwrap();
            }
        }
        writer.finish().unwrap();
    }

    fn old_db(f: &Fixture, name: &str) -> PathBuf {
        let path = f.folder().join(name);
        fs::create_dir_all(f.folder()).unwrap();
        run(sqlx::query("VACUUM INTO ?")
            .bind(path.to_str().unwrap())
            .execute(&f.pool()))
        .unwrap();
        path
    }

    fn zeni_db_bytes(f: &Fixture) -> Vec<u8> {
        zip_entry(Path::new(&f.back_up().path), "zeni.db")
    }

    fn pick_and_restore(f: &Fixture, path: &Path) -> Result<(), AppError> {
        run(pick(&f.state, path.to_path_buf())).unwrap();
        f.restore(RestoreSource::PickedFile)
    }

    #[test]
    fn every_backup_kind_is_one_zip_with_the_database_and_attachments() {
        let f = fixture("zip-kinds");
        f.setup(PASSWORD, "Checking");
        let manual = f.back_up();
        let (pool, db_path) = db::current(&f.state).unwrap();
        let update = run(pre_update(&pool, &db_path, &SystemClock)).unwrap();
        run(before_revert(&f.state)).unwrap();
        run(before_delete(&f.state)).unwrap();
        run(daily_backup(&f.state));
        f.restore(by_name(&manual)).unwrap();

        let mut kinds: Vec<_> = f.backups().into_iter().map(|(_, kind)| kind).collect();
        kinds.sort_by_key(|kind| kind_name(*kind));
        kinds.dedup();
        let mut every: Vec<_> = KINDS.iter().map(|(kind, _)| *kind).collect();
        every.sort_by_key(|kind| kind_name(*kind));
        assert_eq!(kinds, every);
        assert!(update.to_string_lossy().ends_with("-pre-update.zip"));
        for (name, kind) in f.backups() {
            assert!(
                name.ends_with(&format!("-{}.zip", kind_name(kind))),
                "{name}"
            );
            let path = f.folder().join(&name);
            assert_eq!(&fs::read(&path).unwrap()[..2], b"PK", "{name}");
            assert_eq!(zip_names(&path), ["attachments/", "zeni.db"], "{name}");
            assert_eq!(&zip_entry(&path, "zeni.db")[..15], b"SQLite format 3");
        }
    }

    #[test]
    fn a_backup_holds_every_attachment_stored_as_is() {
        let f = fixture("zip-files");
        f.setup(PASSWORD, "Checking");
        put_attachment(&f, "a.pdf", b"%PDF one");
        put_attachment(&f, "2026/b.png", b"png two");
        let file = f.back_up();
        let path = Path::new(&file.path);
        assert_eq!(
            zip_names(path),
            [
                "attachments/",
                "attachments/2026/b.png",
                "attachments/a.pdf",
                "zeni.db"
            ]
        );
        assert_eq!(zip_entry(path, "attachments/a.pdf"), b"%PDF one");
        assert_eq!(zip_entry(path, "attachments/2026/b.png"), b"png two");
        let mut archive = zip::ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
        assert_eq!(
            archive.by_name("attachments/a.pdf").unwrap().compression(),
            zip::CompressionMethod::Stored
        );
        assert_eq!(
            archive.by_name("zeni.db").unwrap().compression(),
            zip::CompressionMethod::Deflated
        );
    }

    #[test]
    fn attached_files_survive_a_backup_and_restore_round_trip() {
        let f = fixture("zip-attach-trip");
        f.setup(PASSWORD, "Checking");
        let tx = crate::testkit::raw_row(&f.pool()).insert();
        let path = f.dir.join("receipt.pdf");
        fs::write(&path, b"%PDF-1.7\nreceipt").unwrap();
        let result = run(crate::attachments::attach(&f.state, tx, vec![path])).unwrap();
        let id = result.attached[0].id;
        let old = f.back_up();
        run(crate::attachments::remove(
            &f.state,
            crate::types::AttachmentRequest { attachment_id: id },
        ))
        .unwrap();
        assert_eq!(live_attachments(&f), Vec::<String>::new());

        f.restore(by_name(&old)).unwrap();

        let request = crate::types::AttachmentRequest { attachment_id: id };
        assert_eq!(
            run(crate::attachments::read(&f.state, request)).unwrap(),
            b"%PDF-1.7\nreceipt"
        );
        assert_eq!(live_attachments(&f), [format!("{id}.pdf")]);
    }

    #[test]
    fn restore_replaces_both_the_database_and_the_attachments() {
        let f = fixture("zip-restore");
        f.setup(PASSWORD, "Checking");
        put_attachment(&f, "keep.pdf", b"old keep");
        put_attachment(&f, "dir/gone.png", b"old gone");
        let old = f.back_up();
        fs::remove_file(attachments(&f).join("dir/gone.png")).unwrap();
        fs::write(attachments(&f).join("keep.pdf"), b"changed").unwrap();
        put_attachment(&f, "new.pdf", b"new");
        f.account("Savings");

        f.restore(by_name(&old)).unwrap();
        assert_eq!(f.accounts(), ["Checking"]);
        assert_eq!(live_attachments(&f), ["dir/gone.png", "keep.pdf"]);
        assert_eq!(
            fs::read(attachments(&f).join("keep.pdf")).unwrap(),
            b"old keep"
        );
        assert!(!f.dir.join(".zeni-attachments-old").exists());
    }

    #[test]
    fn the_safety_copy_and_undo_cover_the_attachments() {
        let f = fixture("zip-undo");
        f.setup(PASSWORD, "Checking");
        put_attachment(&f, "then.pdf", b"then");
        let old = f.back_up();
        fs::remove_file(attachments(&f).join("then.pdf")).unwrap();
        put_attachment(&f, "now.pdf", b"now");
        f.account("Savings");

        f.restore(by_name(&old)).unwrap();
        assert_eq!(live_attachments(&f), ["then.pdf"]);
        let safety = f.undo_path().unwrap();
        assert!(safety.to_string_lossy().ends_with("-safety.zip"));
        assert_eq!(zip_entry(&safety, "attachments/now.pdf"), b"now");

        run(undo_restore(&f.state)).unwrap();
        assert_eq!(f.accounts(), ["Checking", "Savings"]);
        assert_eq!(live_attachments(&f), ["now.pdf"]);
        assert!(!f.dir.join(".zeni-attachments-old").exists());
    }

    #[test]
    fn restore_into_a_missing_attachments_folder_creates_it_private() {
        let f = fixture("zip-missing");
        f.setup(PASSWORD, "Checking");
        let old = f.back_up();
        assert!(!attachments(&f).exists());
        f.restore(by_name(&old)).unwrap();
        assert!(attachments(&f).is_dir());
        assert_eq!(mode(&attachments(&f)), 0o700);
        assert_eq!(live_attachments(&f), Vec::<String>::new());
    }

    #[test]
    fn a_failed_swap_puts_the_attachments_back() {
        let f = fixture("zip-swap-fail");
        f.setup(PASSWORD, "Checking");
        put_attachment(&f, "then.pdf", b"then");
        let old = f.back_up();
        fs::remove_file(attachments(&f).join("then.pdf")).unwrap();
        put_attachment(&f, "now.pdf", b"now");
        let shm = f.dir.join("zeni.db-shm");
        fs::create_dir(&shm).unwrap();
        fs::write(shm.join("x"), b"").unwrap();

        let error = message(f.restore(by_name(&old)));
        assert!(error.ends_with(UNCHANGED), "{error}");
        let (safety, _) = f
            .backups()
            .into_iter()
            .find(|(_, kind)| *kind == BackupKind::Safety)
            .unwrap();
        assert_eq!(
            zip_entry(&f.folder().join(safety), "attachments/now.pdf"),
            b"now"
        );
        assert_eq!(live_attachments(&f), ["now.pdf"]);
        assert_eq!(fs::read(attachments(&f).join("now.pdf")).unwrap(), b"now");
        assert!(!f.dir.join(".zeni-attachments-old").exists());
    }

    #[test]
    fn restore_rejects_hostile_foreign_and_damaged_archives_and_changes_nothing() {
        let f = fixture("zip-reject");
        f.setup(PASSWORD, "Checking");
        put_attachment(&f, "live.pdf", b"live");
        let db = zeni_db_bytes(&f);
        let archive = f.dir.join("pick.zip");

        build_zip(&archive, &[("zeni.db", &db), ("attachments/", b"")]);
        f.account("Savings");
        let control = pick_and_restore(&f, &archive);
        assert!(control.is_ok(), "{control:?}");
        assert_eq!(f.accounts(), ["Checking"]);
        f.unlock(PASSWORD).unwrap();
        f.account("Savings");
        put_attachment(&f, "live.pdf", b"live");
        let undo_before = f.undo_path();

        let escaped = f.dir.parent().unwrap().join("escaped.txt");
        let _ = fs::remove_file(&escaped);
        for hostile in [
            "../escaped.txt",
            "attachments/../../escaped.txt",
            "/tmp/zeni-escaped.txt",
            "other/file.txt",
        ] {
            build_zip(
                &archive,
                &[("zeni.db", &db), (hostile, b"evil"), ("attachments/", b"")],
            );
            assert!(pick_and_restore(&f, &archive).is_err(), "{hostile}");
            assert!(!escaped.exists(), "{hostile}");
            assert!(!Path::new("/tmp/zeni-escaped.txt").exists());
        }

        build_zip(&archive, &[("notes.txt", b"hello")]);
        assert_eq!(
            message(pick_and_restore(&f, &archive)),
            format!("That file isn't a Zeni backup.{UNCHANGED}")
        );

        build_zip(&archive, &[("zeni.db", &db)]);
        let mut bytes = fs::read(&archive).unwrap();
        bytes.truncate(bytes.len() - 40);
        fs::write(&archive, bytes).unwrap();
        assert_eq!(
            message(pick_and_restore(&f, &archive)),
            format!("That file is damaged, so it can't be restored.{UNCHANGED}")
        );

        assert_eq!(f.accounts(), ["Checking", "Savings"]);
        assert_eq!(live_attachments(&f), ["live.pdf"]);
        assert_eq!(f.undo_path(), undo_before);
        assert!(security::session_key(&f.state).is_ok());
    }

    #[test]
    fn a_zip_holding_a_newer_database_is_rejected() {
        let f = fixture("zip-newer");
        f.setup(PASSWORD, "Checking");
        let newer = f.dir.join("newer.db");
        fs::write(&newer, zeni_db_bytes(&f)).unwrap();
        let pool = run(SqlitePool::connect_with(
            SqliteConnectOptions::new().filename(&newer),
        ))
        .unwrap();
        run(sqlx::query(
            "INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) \
             VALUES (99999, 'future', TRUE, x'00', 0)",
        )
        .execute(&pool))
        .unwrap();
        run(pool.close());
        let archive = f.dir.join("newer.zip");
        build_zip(&archive, &[("zeni.db", &fs::read(&newer).unwrap())]);
        assert_eq!(
            message(pick_and_restore(&f, &archive)),
            format!(
                "That backup is from a newer version of Zeni. Update Zeni, then restore it.{UNCHANGED}"
            )
        );
        assert_eq!(f.backups().len(), 1);
        assert_eq!(f.undo_path(), None);
    }

    #[test]
    fn an_old_db_backup_still_lists_picks_and_restores() {
        let f = fixture("old-db");
        f.setup(PASSWORD, "Checking");
        let old = old_db(&f, "zeni-20200101-000000-manual.db");
        f.account("Savings");
        put_attachment(&f, "a.pdf", b"a");

        let listed = run(list(&f.state)).unwrap();
        assert!(
            listed
                .iter()
                .any(|file| file.file_name == "zeni-20200101-000000-manual.db"
                    && file.kind == BackupKind::Manual)
        );
        let picked = run(pick(&f.state, old.clone())).unwrap();
        assert_eq!(picked.kind, BackupKind::Manual);
        f.restore(RestoreSource::Backup {
            file_name: "zeni-20200101-000000-manual.db".into(),
        })
        .unwrap();
        assert_eq!(f.accounts(), ["Checking"]);
        assert!(
            f.undo_path()
                .unwrap()
                .to_string_lossy()
                .ends_with("-safety.zip")
        );
        assert!(attachments(&f).is_dir());
        assert_eq!(mode(&attachments(&f)), 0o700);
        assert_eq!(live_attachments(&f), Vec::<String>::new());
    }

    #[test]
    fn restoring_an_old_db_empties_the_attachments_folder() {
        let f = fixture("old-db-empties");
        f.setup(PASSWORD, "Checking");
        let old = old_db(&f, "zeni-20200101-000000-daily.db");
        put_attachment(&f, "a.pdf", b"a");
        put_attachment(&f, "sub/b.png", b"b");
        f.restore(RestoreSource::Backup {
            file_name: old.file_name().unwrap().to_string_lossy().into_owned(),
        })
        .unwrap();
        assert_eq!(live_attachments(&f), Vec::<String>::new());
        let safety = f.undo_path().unwrap();
        assert_eq!(zip_entry(&safety, "attachments/sub/b.png"), b"b");
        run(undo_restore(&f.state)).unwrap();
        assert_eq!(live_attachments(&f), ["a.pdf", "sub/b.png"]);
    }

    #[test]
    fn pick_and_restore_accept_a_zip_and_a_db_with_any_name() {
        let f = fixture("pick-any");
        f.setup(PASSWORD, "Checking");
        put_attachment(&f, "a.pdf", b"a");
        let zip_copy = f.dir.join("my backup (copy).zip");
        fs::copy(f.back_up().path, &zip_copy).unwrap();
        let db_copy = f.dir.join("Old Zeni.db");
        fs::write(&db_copy, zip_entry(&zip_copy, "zeni.db")).unwrap();
        f.account("Savings");
        fs::remove_file(attachments(&f).join("a.pdf")).unwrap();

        let picked = run(pick(&f.state, zip_copy.clone())).unwrap();
        assert_eq!(picked.file_name, "my backup (copy).zip");
        assert_eq!(picked.kind, BackupKind::Other);
        f.restore(RestoreSource::PickedFile).unwrap();
        assert_eq!(f.accounts(), ["Checking"]);
        assert_eq!(live_attachments(&f), ["a.pdf"]);

        f.unlock(PASSWORD).unwrap();
        f.account("Savings");
        let picked = run(pick(&f.state, db_copy)).unwrap();
        assert_eq!(picked.file_name, "Old Zeni.db");
        f.restore(RestoreSource::PickedFile).unwrap();
        assert_eq!(f.accounts(), ["Checking"]);
        assert_eq!(live_attachments(&f), Vec::<String>::new());
    }

    #[test]
    fn archives_are_private_and_restored_attachments_are_0700_with_0600_files() {
        let f = fixture("zip-modes");
        f.setup(PASSWORD, "Checking");
        let file = f.back_up();
        assert_eq!(mode(Path::new(&file.path)), 0o600);
        let db = zip_entry(Path::new(&file.path), "zeni.db");

        let archive = f.dir.join("open-modes.zip");
        build_zip(
            &archive,
            &[
                ("zeni.db", &db),
                ("attachments/", b""),
                ("attachments/sub/", b""),
                ("attachments/sub/a.pdf", b"a"),
                ("attachments/b.png", b"b"),
            ],
        );
        pick_and_restore(&f, &archive).unwrap();
        assert_eq!(live_attachments(&f), ["b.png", "sub/a.pdf"]);
        assert_eq!(mode(&attachments(&f)), 0o700);
        assert_eq!(mode(&attachments(&f).join("sub")), 0o700);
        assert_eq!(mode(&attachments(&f).join("sub/a.pdf")), 0o600);
        assert_eq!(mode(&attachments(&f).join("b.png")), 0o600);
        assert_eq!(mode(&f.dir.join("zeni.db")), 0o600);
    }

    #[test]
    fn retention_counts_old_db_files_and_archives_together() {
        let dir = db::temp_dir("backup-prune-mixed");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let kept = [
            "zeni-20261113-090000-daily.zip",
            "zeni-20261112-090000-pre-revert.db",
            "zeni-20261101-090000-manual.zip",
            "zeni-20261102-090000-safety.db",
        ];
        let pruned = [
            "zeni-20261111-090000-daily.zip",
            "zeni-20261110-090000-pre-delete.db",
            "zeni-20261109-090000-daily.db",
        ];
        for name in kept.iter().chain(&pruned) {
            fs::write(dir.join(name), b"").unwrap();
        }
        prune(&dir, 2).unwrap();
        let mut left: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        let mut expected: Vec<_> = kept.iter().map(|name| name.to_string()).collect();
        expected.sort();
        assert_eq!(left, expected);
        fs::remove_dir_all(&dir).unwrap();
    }

    fn shrink_declared_size(path: &Path, entry: &str, declared: u32) {
        let mut bytes = fs::read(path).unwrap();
        let u32_at = |bytes: &[u8], at: usize| {
            u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()) as usize
        };
        let mut patched = false;
        let mut at = 0;
        while at + 46 <= bytes.len() {
            if bytes[at..at + 4] == [0x50, 0x4b, 0x01, 0x02] {
                let name_len = u16::from_le_bytes([bytes[at + 28], bytes[at + 29]]) as usize;
                if &bytes[at + 46..at + 46 + name_len] == entry.as_bytes() {
                    let local = u32_at(&bytes, at + 42);
                    bytes[at + 24..at + 28].copy_from_slice(&declared.to_le_bytes());
                    bytes[local + 22..local + 26].copy_from_slice(&declared.to_le_bytes());
                    patched = true;
                }
            }
            at += 1;
        }
        assert!(patched, "{entry}");
        fs::write(path, bytes).unwrap();
    }

    fn dir_listing(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn restore_refuses_archives_that_inflate_beyond_their_declared_size() {
        let f = fixture("zip-inflate");
        f.setup(PASSWORD, "Checking");
        put_attachment(&f, "live.pdf", b"live");
        let db = zeni_db_bytes(&f);
        let zeros = vec![0u8; 8 * 1024 * 1024];
        let archive = f.dir.join("bomb.zip");
        let deflated = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        let write = |entries: &[(&str, &[u8])]| {
            use std::io::Write;
            let mut writer = zip::ZipWriter::new(fs::File::create(&archive).unwrap());
            for (name, bytes) in entries {
                writer.start_file(*name, deflated).unwrap();
                writer.write_all(bytes).unwrap();
            }
            writer.finish().unwrap();
        };
        f.account("Savings");
        let damaged = |error: String| {
            assert!(
                error.contains("That file is damaged, so it can't be restored."),
                "{error}"
            );
            assert!(error.ends_with(UNCHANGED), "{error}");
        };
        write(&[("zeni.db", &db), ("attachments/big.bin", &zeros)]);
        let before = dir_listing(&f.dir);
        shrink_declared_size(&archive, "attachments/big.bin", 1000);
        damaged(message(pick_and_restore(&f, &archive)));

        write(&[("zeni.db", &db)]);
        shrink_declared_size(&archive, "zeni.db", 1000);
        damaged(message(pick_and_restore(&f, &archive)));

        assert_eq!(f.accounts(), ["Checking", "Savings"]);
        assert_eq!(live_attachments(&f), ["live.pdf"]);
        assert_eq!(dir_listing(&f.dir), before);
        assert_eq!(f.undo_path(), None);
        assert!(security::session_key(&f.state).is_ok());

        write(&[("zeni.db", &db), ("attachments/big.bin", &zeros)]);
        pick_and_restore(&f, &archive).unwrap();
        assert_eq!(f.accounts(), ["Checking"]);
        assert_eq!(live_attachments(&f), ["big.bin"]);
    }
}
