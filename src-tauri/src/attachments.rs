use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

use sqlx::{Row, SqliteConnection};

use crate::db;
use crate::types::{
    AppError, AppState, AttachFilesResult, Attachment, AttachmentKind, AttachmentRequest,
    ListAttachmentsRequest, RefusedAttachment,
};

const LIMIT: u64 = 20 * 1024 * 1024;
const FOLDER: &str = "attachments";

pub fn folder(db_path: &Path) -> PathBuf {
    db_path.parent().unwrap_or(Path::new(".")).join(FOLDER)
}

fn no_attachment() -> AppError {
    AppError::NotFound("That attachment no longer exists.".into())
}

fn kind_name(kind: AttachmentKind) -> &'static str {
    match kind {
        AttachmentKind::Image => "image",
        AttachmentKind::Pdf => "pdf",
    }
}

fn from_row(row: &sqlx::sqlite::SqliteRow) -> Attachment {
    Attachment {
        id: row.get("id"),
        transaction_id: row.get("raw_transaction_id"),
        name: row.get("name"),
        kind: if row.get::<String, _>("kind") == "pdf" {
            AttachmentKind::Pdf
        } else {
            AttachmentKind::Image
        },
        size_bytes: row.get::<i64, _>("size_bytes").unsigned_abs(),
    }
}

pub async fn list(
    state: &AppState,
    request: ListAttachmentsRequest,
) -> Result<Vec<Attachment>, AppError> {
    let (pool, _) = db::current(state)?;
    let rows = sqlx::query(
        "SELECT id, raw_transaction_id, name, kind, size_bytes FROM attachments
         WHERE raw_transaction_id = ? ORDER BY id",
    )
    .bind(request.transaction_id)
    .fetch_all(&pool)
    .await?;
    Ok(rows.iter().map(from_row).collect())
}

fn classify(name: &str, bytes: &[u8]) -> Result<(AttachmentKind, String), &'static str> {
    let ext = Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let (kind, magic): (_, &[u8]) = match ext.as_str() {
        "png" => (AttachmentKind::Image, b"\x89PNG\r\n\x1a\n"),
        "jpg" | "jpeg" => (AttachmentKind::Image, b"\xff\xd8\xff"),
        "pdf" => (AttachmentKind::Pdf, b"%PDF-"),
        _ => return Err("Only pictures (PNG, JPEG) and PDFs can be attached."),
    };
    if bytes.starts_with(magic) {
        Ok((kind, ext))
    } else {
        Err("The file's contents don't match its type.")
    }
}

fn read_limited(path: &Path) -> Result<Vec<u8>, &'static str> {
    let mut bytes = Vec::new();
    fs::File::open(path)
        .and_then(|file| file.take(LIMIT + 1).read_to_end(&mut bytes))
        .map_err(|_| "Couldn't read the file.")?;
    if bytes.len() as u64 > LIMIT {
        return Err("That file is over 20 MB.");
    }
    Ok(bytes)
}

fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?
        .write_all(bytes)
}

async fn store(
    pool: &sqlx::SqlitePool,
    dir: &Path,
    transaction_id: i64,
    name: &str,
    bytes: &[u8],
) -> Result<Attachment, String> {
    let (kind, ext) = classify(name, bytes).map_err(str::to_string)?;
    let failed = || "Couldn't store the file.".to_string();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO attachments (raw_transaction_id, name, kind, extension, size_bytes)
         VALUES (?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(transaction_id)
    .bind(name)
    .bind(kind_name(kind))
    .bind(&ext)
    .bind(bytes.len() as i64)
    .fetch_one(pool)
    .await
    .map_err(|_| failed())?;
    if write_private(&dir.join(format!("{id}.{ext}")), bytes).is_err() {
        let _ = sqlx::query("DELETE FROM attachments WHERE id = ?")
            .bind(id)
            .execute(pool)
            .await;
        return Err(failed());
    }
    Ok(Attachment {
        id,
        transaction_id,
        name: name.to_string(),
        kind,
        size_bytes: bytes.len() as u64,
    })
}

pub async fn attach(
    state: &AppState,
    transaction_id: i64,
    paths: Vec<PathBuf>,
) -> Result<AttachFilesResult, AppError> {
    let (pool, db_path) = db::current(state)?;
    let exists: Option<i64> = sqlx::query_scalar("SELECT id FROM raw_transactions WHERE id = ?")
        .bind(transaction_id)
        .fetch_optional(&pool)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound(
            "That transaction no longer exists.".into(),
        ));
    }
    let dir = folder(&db_path);
    db::create_private_dir(&dir)?;
    let mut result = AttachFilesResult {
        attached: Vec::new(),
        refused: Vec::new(),
    };
    for path in paths {
        let name = path
            .file_name()
            .map_or_else(String::new, |n| n.to_string_lossy().into_owned());
        let stored = match read_limited(&path) {
            Ok(bytes) => store(&pool, &dir, transaction_id, &name, &bytes).await,
            Err(reason) => Err(reason.to_string()),
        };
        match stored {
            Ok(attachment) => result.attached.push(attachment),
            Err(reason) => result.refused.push(RefusedAttachment { name, reason }),
        }
    }
    Ok(result)
}

pub async fn path_of(state: &AppState, request: AttachmentRequest) -> Result<PathBuf, AppError> {
    let (pool, db_path) = db::current(state)?;
    let ext: String = sqlx::query_scalar(
        "SELECT extension FROM attachments WHERE id = ? AND extension IN ('png', 'jpg', 'jpeg', 'pdf')",
    )
        .bind(request.attachment_id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(no_attachment)?;
    Ok(folder(&db_path).join(format!("{}.{ext}", request.attachment_id)))
}

pub async fn remove(state: &AppState, request: AttachmentRequest) -> Result<(), AppError> {
    let id = request.attachment_id;
    let path = path_of(state, request).await?;
    let (pool, _) = db::current(state)?;
    sqlx::query("DELETE FROM attachments WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await?;
    let _ = fs::remove_file(path);
    Ok(())
}

pub async fn read(state: &AppState, request: AttachmentRequest) -> Result<Vec<u8>, AppError> {
    let path = path_of(state, request).await?;
    fs::read(path).map_err(|_| AppError::NotFound("The attached file is missing.".into()))
}

pub async fn files_of_import(
    conn: &mut SqliteConnection,
    import_id: i64,
) -> Result<Vec<String>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT t.id || '.' || t.extension FROM attachments t
         JOIN raw_transactions r ON r.id = t.raw_transaction_id
         WHERE r.import_id = ? AND t.extension IN ('png', 'jpg', 'jpeg', 'pdf')",
    )
    .bind(import_id)
    .fetch_all(conn)
    .await?)
}

pub async fn files_of_account(
    conn: &mut SqliteConnection,
    account_id: i64,
) -> Result<Vec<String>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT t.id || '.' || t.extension FROM attachments t
         JOIN raw_transactions r ON r.id = t.raw_transaction_id
         WHERE r.account_id = ? AND t.extension IN ('png', 'jpg', 'jpeg', 'pdf')",
    )
    .bind(account_id)
    .fetch_all(conn)
    .await?)
}

pub fn delete_files(state: &AppState, names: &[String]) {
    if let Ok((_, db_path)) = db::current(state) {
        let dir = folder(&db_path);
        for name in names {
            let _ = fs::remove_file(dir.join(name));
        }
    }
}

pub fn delete_all(state: &AppState) {
    if let Ok((_, db_path)) = db::current(state) {
        let _ = fs::remove_dir_all(folder(&db_path));
    }
}
#[cfg(test)]
mod tests {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};

    use super::*;
    use crate::testkit::{TestDb, run};
    use crate::types::{
        AttachmentKind, DeleteAccountRequest, ImportStep, LedgerFilter, LedgerOrder,
        RevertImportRequest,
    };
    use crate::{accounts, imports, ledger, security};

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n0000";
    const JPEG: &[u8] = b"\xff\xd8\xff\xe00000";
    const PDF: &[u8] = b"%PDF-1.7\n0000";
    const LIMIT: u64 = 20 * 1024 * 1024;

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    fn source(db: &TestDb, name: &str, bytes: &[u8]) -> PathBuf {
        let dir = db.dir.join("source");
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        fs::write(&path, bytes).unwrap();
        path
    }

    fn sparse(db: &TestDb, name: &str, head: &[u8], size: u64) -> PathBuf {
        let path = source(db, name, head);
        fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(size)
            .unwrap();
        path
    }

    fn folder(db: &TestDb) -> PathBuf {
        db.dir.join("attachments")
    }

    fn stored(db: &TestDb) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(folder(db))
            .map(|entries| {
                entries
                    .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                    .collect()
            })
            .unwrap_or_default();
        names.sort();
        names
    }

    fn attach_to(db: &TestDb, transaction: i64, paths: &[PathBuf]) -> AttachFilesResult {
        run(attach(&db.state, transaction, paths.to_vec())).unwrap()
    }

    fn one(db: &TestDb, transaction: i64, name: &str, bytes: &[u8]) -> Attachment {
        let path = source(db, name, bytes);
        let mut result = attach_to(db, transaction, &[path]);
        assert!(result.refused.is_empty(), "{:?}", result.refused);
        result.attached.remove(0)
    }

    fn listed(db: &TestDb, transaction: i64) -> Vec<Attachment> {
        run(list(
            &db.state,
            ListAttachmentsRequest {
                transaction_id: transaction,
            },
        ))
        .unwrap()
    }

    fn request(id: i64) -> AttachmentRequest {
        AttachmentRequest { attachment_id: id }
    }

    fn ledger_rows(db: &TestDb) -> Vec<crate::types::Transaction> {
        let pool = db.pool();
        run(async {
            let mut conn = pool.acquire().await?;
            ledger::rows(&mut conn, &LedgerFilter::default(), LedgerOrder::Id, None).await
        })
        .unwrap()
        .into_iter()
        .map(|row| row.transaction)
        .collect()
    }

    fn zip_names(path: &Path) -> Vec<String> {
        let archive = zip::ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
        archive
            .file_names()
            .map(|name| name.unwrap().into_owned())
            .collect()
    }

    #[test]
    fn attach_copies_the_file_and_leaves_the_original() {
        let db = TestDb::unlocked("att-copy");
        let tx = db.row().insert();
        let path = source(&db, "receipt.png", PNG);

        let result = attach_to(&db, tx, std::slice::from_ref(&path));

        assert!(result.refused.is_empty());
        let [attachment] = &result.attached[..] else {
            panic!("{result:?}")
        };
        assert_eq!(attachment.transaction_id, tx);
        assert_eq!(attachment.name, "receipt.png");
        assert_eq!(attachment.kind, AttachmentKind::Image);
        assert_eq!(attachment.size_bytes, PNG.len() as u64);
        assert_eq!(fs::read(&path).unwrap(), PNG);
        assert_eq!(listed(&db, tx), result.attached);
        assert_eq!(
            fs::read(folder(&db).join(format!("{}.png", attachment.id))).unwrap(),
            PNG
        );
    }

    #[test]
    fn pictures_and_pdfs_are_told_apart_by_extension_and_start_bytes() {
        let db = TestDb::unlocked("att-kinds");
        let tx = db.row().insert();
        let jpg = one(&db, tx, "SCAN.JPG", JPEG);
        let jpeg = one(&db, tx, "photo.jpeg", JPEG);
        let pdf = one(&db, tx, "bill.pdf", PDF);

        assert_eq!(jpg.kind, AttachmentKind::Image);
        assert_eq!(jpeg.kind, AttachmentKind::Image);
        assert_eq!(pdf.kind, AttachmentKind::Pdf);
        assert_eq!(listed(&db, tx).len(), 3);
        let path = run(path_of(&db.state, request(pdf.id))).unwrap();
        assert_eq!(path, folder(&db).join(format!("{}.pdf", pdf.id)));
        assert_eq!(fs::read(path).unwrap(), PDF);
    }

    #[test]
    fn refused_files_are_named_and_the_rest_still_attach() {
        let db = TestDb::unlocked("att-refuse");
        let tx = db.row().insert();
        let paths = [
            source(&db, "good.png", PNG),
            source(&db, "notes.txt", b"hello"),
            source(&db, "liar.png", PDF),
            sparse(&db, "huge.pdf", PDF, LIMIT + 1),
            db.dir.join("source").join("gone.jpg"),
            source(&db, "also-good.pdf", PDF),
        ];

        let result = attach_to(&db, tx, &paths);

        let attached: Vec<_> = result.attached.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(attached, ["good.png", "also-good.pdf"]);
        let refused: Vec<_> = result.refused.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(refused, ["notes.txt", "liar.png", "huge.pdf", "gone.jpg"]);
        assert!(result.refused.iter().all(|r| !r.reason.is_empty()));
        assert_eq!(listed(&db, tx).len(), 2);
        assert_eq!(stored(&db).len(), 2);
    }

    #[test]
    fn a_file_of_exactly_the_size_limit_attaches() {
        let db = TestDb::unlocked("att-limit");
        let tx = db.row().insert();
        let path = sparse(&db, "edge.pdf", PDF, LIMIT);

        let result = attach_to(&db, tx, &[path]);

        assert!(result.refused.is_empty(), "{:?}", result.refused);
        assert_eq!(result.attached[0].size_bytes, LIMIT);
    }

    #[test]
    fn stored_files_are_private_and_named_by_generated_id() {
        let db = TestDb::unlocked("att-private");
        let tx = db.row().insert();
        let attachment = one(&db, tx, "my secret receipt.png", PNG);

        assert_eq!(mode(&folder(&db)), 0o700);
        let file = folder(&db).join(format!("{}.png", attachment.id));
        assert_eq!(mode(&file), 0o600);
        assert_eq!(stored(&db), [format!("{}.png", attachment.id)]);
    }

    #[test]
    fn attaching_to_a_missing_transaction_is_not_found_and_stores_nothing() {
        let db = TestDb::unlocked("att-missing-tx");
        let path = source(&db, "a.png", PNG);

        let error = run(attach(&db.state, 9999, vec![path])).unwrap_err();

        assert!(matches!(error, AppError::NotFound(_)), "{error:?}");
        assert!(stored(&db).is_empty());
    }

    #[test]
    fn remove_deletes_the_row_and_the_file() {
        let db = TestDb::unlocked("att-remove");
        let tx = db.row().insert();
        let keep = one(&db, tx, "keep.png", PNG);
        let gone = one(&db, tx, "gone.pdf", PDF);

        run(remove(&db.state, request(gone.id))).unwrap();

        assert_eq!(listed(&db, tx), std::slice::from_ref(&keep));
        assert_eq!(stored(&db), [format!("{}.png", keep.id)]);
        for result in [
            run(remove(&db.state, request(gone.id))),
            run(remove(&db.state, request(9999))),
        ] {
            assert!(matches!(result, Err(AppError::NotFound(_))));
        }
    }

    #[test]
    fn read_returns_the_stored_bytes() {
        let db = TestDb::unlocked("att-read");
        let tx = db.row().insert();
        let attachment = one(&db, tx, "a.jpg", JPEG);

        assert_eq!(run(read(&db.state, request(attachment.id))).unwrap(), JPEG);
        let error = run(read(&db.state, request(9999))).unwrap_err();
        assert!(matches!(error, AppError::NotFound(_)));
    }

    #[test]
    fn the_ledger_counts_attachments_per_row() {
        let db = TestDb::unlocked("att-count");
        let (a, b, c) = (db.row().insert(), db.row().insert(), db.row().insert());
        one(&db, a, "1.png", PNG);
        one(&db, a, "2.pdf", PDF);
        one(&db, c, "3.jpg", JPEG);

        let counts: Vec<_> = ledger_rows(&db)
            .iter()
            .map(|row| (row.id, row.attachment_count))
            .collect();
        assert_eq!(counts, [(a, 2), (b, 0), (c, 1)]);
    }

    #[test]
    fn deleting_a_transaction_row_removes_its_attachment_rows() {
        let db = TestDb::unlocked("att-cascade");
        let tx = db.row().insert();
        one(&db, tx, "1.png", PNG);

        run(sqlx::query("DELETE FROM raw_transactions WHERE id = ?")
            .bind(tx)
            .execute(&db.pool()))
        .unwrap();

        let left: i64 =
            run(sqlx::query_scalar("SELECT COUNT(*) FROM attachments").fetch_one(&db.pool()))
                .unwrap();
        assert_eq!(left, 0);
    }

    fn imported(db: &TestDb) -> (i64, Vec<i64>) {
        let ImportStep::Imported(summary) = db.import("checking-xml.ofx").unwrap() else {
            panic!("expected an import")
        };
        let ids = ledger_rows(db)
            .into_iter()
            .filter(|row| row.import_id == summary.import_id)
            .map(|row| row.id)
            .collect();
        (summary.import_id, ids)
    }

    #[test]
    fn reverting_an_import_deletes_its_files_but_the_safety_backup_keeps_them() {
        let db = TestDb::unlocked("att-revert");
        let (import_id, ids) = imported(&db);
        let savings = db.add_account(crate::testkit::fixture_savings());
        let other = db.row().account(savings).insert();
        let doomed = one(&db, ids[0], "a.png", PNG);
        let safe = one(&db, other, "b.pdf", PDF);

        run(imports::revert(
            &db.state,
            RevertImportRequest { import_id },
        ))
        .unwrap();

        assert_eq!(stored(&db), [format!("{}.pdf", safe.id)]);
        let backups: Vec<_> = fs::read_dir(db.dir.join("backups"))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|path| path.to_string_lossy().ends_with("-pre-revert.zip"))
            .collect();
        assert_eq!(backups.len(), 1);
        let names = zip_names(&backups[0]);
        let png = format!("attachments/{}.png", doomed.id);
        let pdf = format!("attachments/{}.pdf", safe.id);
        assert!(names.contains(&png) && names.contains(&pdf), "{names:?}");
    }

    #[test]
    fn a_failed_revert_keeps_the_files() {
        let db = TestDb::unlocked("att-revert-fail");
        let tx = db.row().insert();
        one(&db, tx, "a.png", PNG);

        let result = run(imports::revert(
            &db.state,
            RevertImportRequest { import_id: 9999 },
        ));

        assert!(result.is_err());
        assert_eq!(stored(&db).len(), 1);
    }

    #[test]
    fn deleting_an_account_deletes_only_its_files() {
        let db = TestDb::unlocked("att-account");
        let savings = db.add_account(crate::testkit::fixture_savings());
        let doomed_tx = db.row().account(savings).insert();
        let kept_tx = db.row().insert();
        one(&db, doomed_tx, "a.png", PNG);
        let kept = one(&db, kept_tx, "b.pdf", PDF);

        run(accounts::delete(
            &db.state,
            DeleteAccountRequest {
                account_id: savings,
            },
        ))
        .unwrap();

        assert_eq!(stored(&db), [format!("{}.pdf", kept.id)]);
        assert_eq!(listed(&db, kept_tx), [kept]);
    }

    #[test]
    fn erasing_zeni_deletes_every_attachment_file() {
        let db = TestDb::unlocked("att-erase");
        let tx = db.row().insert();
        one(&db, tx, "a.png", PNG);
        one(&db, tx, "b.pdf", PDF);
        *db.state.session.lock().unwrap() = None;

        run(security::reset(&db.state, &db.keyring)).unwrap();

        assert!(stored(&db).is_empty());
    }

    #[test]
    fn attaching_sets_an_existing_folder_to_owner_only() {
        let db = TestDb::unlocked("att-folder-mode");
        let tx = db.row().insert();
        fs::create_dir_all(folder(&db)).unwrap();
        fs::set_permissions(folder(&db), fs::Permissions::from_mode(0o755)).unwrap();

        one(&db, tx, "a.png", PNG);

        assert_eq!(mode(&folder(&db)), 0o700);
    }

    #[test]
    fn a_stored_extension_outside_the_allowed_set_is_not_found_and_touches_no_file() {
        let db = TestDb::unlocked("att-extension");
        let tx = db.row().insert();
        let attachment = one(&db, tx, "a.png", PNG);
        let outside = db.dir.join("outside.txt");
        fs::write(&outside, b"keep").unwrap();
        let extensionless = db.dir.join("outside");
        fs::write(&extensionless, b"keep").unwrap();
        let trail = folder(&db).join(format!("{}.png", attachment.id));
        fs::remove_file(&trail).unwrap();
        fs::create_dir(&trail).unwrap();

        for extension in ["png/../../outside.txt", "/../../outside", "exe", ""] {
            run(
                sqlx::query("UPDATE attachments SET extension = ? WHERE id = ?")
                    .bind(extension)
                    .bind(attachment.id)
                    .execute(&db.pool()),
            )
            .unwrap();
            assert!(
                matches!(
                    run(path_of(&db.state, request(attachment.id))),
                    Err(AppError::NotFound(_))
                ),
                "{extension}"
            );
            assert!(
                matches!(
                    run(read(&db.state, request(attachment.id))),
                    Err(AppError::NotFound(_))
                ),
                "{extension}"
            );
            assert!(
                matches!(
                    run(remove(&db.state, request(attachment.id))),
                    Err(AppError::NotFound(_))
                ),
                "{extension}"
            );
        }
        assert_eq!(fs::read(&outside).unwrap(), b"keep");
        assert_eq!(fs::read(&extensionless).unwrap(), b"keep");
    }

    #[test]
    fn cleanup_after_a_revert_or_account_delete_skips_stored_extensions_outside_the_allowed_set() {
        let db = TestDb::unlocked("att-extension-cleanup");
        let savings = db.add_account(crate::testkit::fixture_savings());
        let tx = db.row().account(savings).insert();
        let attachment = one(&db, tx, "a.png", PNG);
        let outside = db.dir.join("outside.txt");
        fs::write(&outside, b"keep").unwrap();
        let trail = folder(&db).join(format!("{}.png", attachment.id));
        fs::remove_file(&trail).unwrap();
        fs::create_dir(&trail).unwrap();
        run(
            sqlx::query("UPDATE attachments SET extension = 'png/../../outside.txt' WHERE id = ?")
                .bind(attachment.id)
                .execute(&db.pool()),
        )
        .unwrap();

        run(accounts::delete(
            &db.state,
            DeleteAccountRequest {
                account_id: savings,
            },
        ))
        .unwrap();

        assert!(outside.exists());
    }
}
