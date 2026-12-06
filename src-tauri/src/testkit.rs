//! The shared test kit (#148): every Rust test builds its database, keyring and raw rows here.
//! A new `raw_transactions` column is one edit in `RowBuilder`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use chrono::NaiveDateTime;
use serde_json::{Value, json};
use sqlx::SqlitePool;
use tokio::sync::Notify;
use zeroize::Zeroizing;

use crate::accounts::sample_account;
use crate::clock::Clock;
use crate::keyring::Keyring;
use crate::ollama::{OllamaClient, not_running};
use crate::types::{
    AccountKind, AppError, AppState, Cents, DataKey, ImportFormat, ImportStep, InstalledModel,
    JobCtx, KeyringLoad, LockReason, NewAccount, SetupRequest, SystemClock,
};
use crate::{accounts, db, imports, security};

pub const PASSWORD: &str = "correct horse battery";

pub fn run<T>(future: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(future)
}

/// Property test settings: `cases` random inputs, and no `proptest-regressions/` folder; a failure
/// becomes an example test instead.
pub fn proptest_config(cases: u32) -> proptest::test_runner::Config {
    proptest::test_runner::Config {
        cases,
        failure_persistence: None,
        // A failing case stops shrinking after 10 s, so a broken property fails instead of hanging.
        max_shrink_time: 10_000,
        ..Default::default()
    }
}

/// Amounts no sum of `MAX_PROPERTY_ROWS` of them can overflow, in any order.
pub const PROPERTY_CENTS: std::ops::RangeInclusive<i64> = -1_000_000_000_000..=1_000_000_000_000;
pub const MAX_PROPERTY_ROWS: usize = 50;

/// A file in `src-tauri/tests/fixtures/`.
pub fn fixture_path(file: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(file)
}

/// The fixtures' and samples' checking account: account `0000000000`, routing `000000000`.
pub fn fixture_checking() -> NewAccount {
    NewAccount {
        name: "Checking".into(),
        kind: AccountKind::Checking,
        owner: "Me".into(),
        bank_name: "Example Community Bank".into(),
        account_number: "0000000000".into(),
        routing_number: "000000000".into(),
    }
}

/// The fixtures' and samples' savings account: account `1111111111`, routing `000000000`.
pub fn fixture_savings() -> NewAccount {
    NewAccount {
        name: "Savings".into(),
        kind: AccountKind::Savings,
        account_number: "1111111111".into(),
        ..fixture_checking()
    }
}

/// In-memory Secret Service. `blocked` simulates a locked or unreachable keyring.
#[derive(Default)]
pub struct FakeKeyring {
    blocked: Mutex<Option<LockReason>>,
    pub items: Mutex<HashMap<String, [u8; 32]>>,
}

impl FakeKeyring {
    pub fn block(&self, reason: Option<LockReason>) {
        *self.blocked.lock().unwrap() = reason;
    }
}

impl Keyring for FakeKeyring {
    async fn load(&self, key_id: &str) -> KeyringLoad {
        match *self.blocked.lock().unwrap() {
            Some(LockReason::KeyringLocked) => KeyringLoad::Locked,
            Some(_) => KeyringLoad::Unavailable,
            None => match self.items.lock().unwrap().get(key_id) {
                Some(key) => KeyringLoad::Found(DataKey(Zeroizing::new(*key))),
                None => KeyringLoad::Missing,
            },
        }
    }

    async fn store(&self, key_id: &str, key: &DataKey) -> bool {
        let open = self.blocked.lock().unwrap().is_none();
        if open {
            self.items.lock().unwrap().insert(key_id.into(), *key.0);
        }
        open
    }

    async fn delete(&self, key_id: &str) {
        if self.blocked.lock().unwrap().is_none() {
            self.items.lock().unwrap().remove(key_id);
        }
    }
}

/// A test's temp folder, removed on drop.
pub struct TempDir(PathBuf);

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

impl std::ops::Deref for TempDir {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}

/// A test database in its own temp folder. Destructure it to own the state; keep `dir` alive.
pub struct TestDb {
    pub state: AppState,
    pub keyring: FakeKeyring,
    pub dir: TempDir,
}

impl TestDb {
    /// A migrated database with no accounts, locked.
    pub fn empty(name: &str) -> TestDb {
        // The counter keeps folders apart when two modules pick the same name.
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = db::temp_dir(&format!(
            "kit{}-{name}",
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        TestDb {
            state: open(&dir),
            keyring: FakeKeyring::default(),
            dir: TempDir(dir),
        }
    }

    /// `empty` plus one placeholder account, id 1 ("Checking"), with no real account numbers.
    pub fn new(name: &str) -> TestDb {
        let db = TestDb::empty(name);
        db.account("Checking");
        db
    }

    /// Set up through `security::complete_setup` with `sample_account()` and `PASSWORD`; unlocked.
    pub fn unlocked(name: &str) -> TestDb {
        let db = TestDb::empty(name);
        db.set_up(PASSWORD, sample_account());
        db
    }

    /// Set up like `unlocked`, with `account` as account 1.
    pub fn unlocked_with(name: &str, account: NewAccount) -> TestDb {
        let db = TestDb::empty(name);
        db.set_up(PASSWORD, account);
        db
    }

    pub fn set_up(&self, password: &str, account: crate::types::NewAccount) {
        let request = SetupRequest {
            master_password: password.into(),
            account,
        };
        run(security::complete_setup(
            &self.state,
            &self.keyring,
            request,
        ))
        .unwrap();
    }

    pub fn pool(&self) -> SqlitePool {
        security::pool(&self.state).unwrap()
    }

    /// Runs one SQL statement (or several, separated by `;`).
    pub fn exec(&self, sql: &'static str) {
        run(sqlx::raw_sql(sql).execute(&self.pool())).unwrap();
    }

    /// Adds a placeholder account (owner "Me", bank "Bank", blank numbers) and returns its id.
    pub fn account(&self, name: &str) -> i64 {
        run(sqlx::query_scalar(
            "INSERT INTO accounts (name, owner, bank_name, account_number, routing_number) \
             VALUES (?, 'Me', 'Bank', x'00', x'00') RETURNING id",
        )
        .bind(name)
        .fetch_one(&self.pool()))
        .unwrap()
    }

    /// Adds a real account through `accounts::add` (needs an unlocked database) and returns its id.
    pub fn add_account(&self, account: NewAccount) -> i64 {
        run(accounts::add(&self.state, account)).unwrap().id
    }

    /// Imports a fixture file into account 1 through the real preview and commit
    /// (`imports::import_text`, which needs no data key).
    pub fn import(&self, file: &str) -> Result<ImportStep, AppError> {
        let format = match file.rsplit('.').next() {
            Some("csv") => ImportFormat::Csv,
            Some("qfx") => ImportFormat::Qfx,
            _ => ImportFormat::Ofx,
        };
        let text = std::fs::read_to_string(fixture_path(file)).unwrap();
        run(imports::import_text(
            &self.state,
            file.into(),
            format,
            text,
            Some(1),
        ))
    }

    /// A raw row in account 1's first import (made if there is none); set what the test needs.
    pub fn row(&self) -> RowBuilder {
        raw_row(&self.pool())
    }
}

/// A clock stopped at one moment.
pub struct FixedClock(NaiveDateTime);

impl FixedClock {
    /// `at` is "YYYY-MM-DD HH:MM:SS", local.
    pub fn at(at: &str) -> Self {
        Self(NaiveDateTime::parse_from_str(at, "%Y-%m-%d %H:%M:%S").unwrap())
    }
}

impl Clock for FixedClock {
    fn now(&self) -> NaiveDateTime {
        self.0
    }
}

/// The `AppState` a launch builds over `dir`, before setup or unlock.
pub fn open(dir: &Path) -> AppState {
    AppState {
        db: std::sync::RwLock::new(run(db::connect(dir))),
        session: Default::default(),
        backup: Default::default(),
        pending_import: Default::default(),
        jobs: Default::default(),
        clock: Box::new(SystemClock),
    }
}

/// An `AppState` whose database failed to open.
pub fn missing_db() -> AppState {
    AppState {
        db: std::sync::RwLock::new(Err("no database".into())),
        session: Default::default(),
        backup: Default::default(),
        pending_import: Default::default(),
        jobs: Default::default(),
        clock: Box::new(SystemClock),
    }
}

/// `TestDb::row` for code that only has a pool.
pub fn raw_row(pool: &SqlitePool) -> RowBuilder {
    RowBuilder {
        pool: pool.clone(),
        id: None,
        import_id: None,
        account_id: 1,
        fitid: None,
        posted_date: "2026-10-01".into(),
        amount: Cents::new(-100),
        description: "Row".into(),
        memo: None,
        original_row: "<STMTTRN>".into(),
        bank_category: None,
    }
}

/// Builds one `raw_transactions` row. The only test code that inserts raw rows.
pub struct RowBuilder {
    pool: SqlitePool,
    id: Option<i64>,
    import_id: Option<i64>,
    account_id: i64,
    fitid: Option<String>,
    posted_date: String,
    amount: Cents,
    description: String,
    memo: Option<String>,
    original_row: String,
    bank_category: Option<String>,
}

impl RowBuilder {
    pub fn id(mut self, id: i64) -> Self {
        self.id = Some(id);
        self
    }
    pub fn import(mut self, import_id: i64) -> Self {
        self.import_id = Some(import_id);
        self
    }
    pub fn account(mut self, account_id: i64) -> Self {
        self.account_id = account_id;
        self
    }
    pub fn fitid(mut self, fitid: &str) -> Self {
        self.fitid = Some(fitid.into());
        self
    }
    pub fn date(mut self, posted_date: &str) -> Self {
        self.posted_date = posted_date.into();
        self
    }
    pub fn amount(mut self, amount: Cents) -> Self {
        self.amount = amount;
        self
    }
    pub fn desc(mut self, description: &str) -> Self {
        self.description = description.into();
        self
    }
    pub fn memo(mut self, memo: Option<&str>) -> Self {
        self.memo = memo.map(Into::into);
        self
    }
    pub fn original(mut self, original_row: &str) -> Self {
        self.original_row = original_row.into();
        self
    }
    pub fn bank_category(mut self, bank_category: Option<&str>) -> Self {
        self.bank_category = bank_category.map(Into::into);
        self
    }

    /// Inserts the row and returns its id; for code already inside `run`.
    pub async fn add(self) -> i64 {
        let import_id = match self.import_id {
            Some(id) => id,
            None => default_import(&self.pool, self.account_id).await,
        };
        sqlx::query_scalar(
            "INSERT INTO raw_transactions (id, import_id, account_id, fitid, posted_date, \
             amount_cents, raw_description, memo, original_row, bank_category) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(self.id)
        .bind(import_id)
        .bind(self.account_id)
        .bind(self.fitid)
        .bind(self.posted_date)
        .bind(self.amount)
        .bind(self.description)
        .bind(self.memo)
        .bind(self.original_row)
        .bind(self.bank_category)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    pub fn insert(self) -> i64 {
        run(self.add())
    }
}

/// The account's first import, or a new placeholder one ("a.ofx").
async fn default_import(pool: &SqlitePool, account_id: i64) -> i64 {
    let existing: Option<i64> =
        sqlx::query_scalar("SELECT MIN(id) FROM imports WHERE account_id = ?")
            .bind(account_id)
            .fetch_one(pool)
            .await
            .unwrap();
    match existing {
        Some(id) => id,
        None => sqlx::query_scalar(
            "INSERT INTO imports (account_id, file_name, format, balance_check) \
             VALUES (?, 'a.ofx', 'ofx', 'notChecked') RETURNING id",
        )
        .bind(account_id)
        .fetch_one(pool)
        .await
        .unwrap(),
    }
}

/// The stand-in for Ollama: no sockets. Records each model call as the `(method path, body)` the
/// real client sends. Set the fields, then hand `connect()` to the function under test.
#[derive(Clone, Default)]
pub struct FakeOllama {
    /// Every call fails as if nothing listened on the port.
    pub down: bool,
    pub installed: Vec<(&'static str, u64)>,
    pub window: u32,
    /// The chat reply; `None` fails the chat.
    pub chat: Option<&'static str>,
    /// What `create` fails with.
    pub create_error: Option<&'static str>,
    /// `create` waits for one `notify_one`.
    pub hold_create: Option<Arc<Notify>>,
    /// `pull` runs until its job is cancelled.
    pub hold_pull: bool,
    /// What `pull` fails with.
    pub pull_error: Option<&'static str>,
    pub requests: Arc<Mutex<Vec<(String, Value)>>>,
    /// The port `connect` was given.
    pub port: u16,
}

impl FakeOllama {
    pub fn connect(&self) -> impl Fn(u16) -> FakeOllama + '_ {
        |port| FakeOllama {
            port,
            ..self.clone()
        }
    }

    fn reachable(&self) -> Result<(), AppError> {
        match self.down {
            true => Err(not_running(self.port)),
            false => Ok(()),
        }
    }

    fn record(&self, target: &str, body: Value) -> Result<(), AppError> {
        self.reachable()?;
        self.requests.lock().unwrap().push((target.into(), body));
        Ok(())
    }
}

impl OllamaClient for FakeOllama {
    async fn version(&self) -> Result<String, AppError> {
        self.reachable().map(|()| "0.12.0".into())
    }

    async fn installed(&self) -> Result<Vec<InstalledModel>, AppError> {
        self.reachable()?;
        Ok(self
            .installed
            .iter()
            .map(|&(name, size_bytes)| InstalledModel {
                name: name.into(),
                size_bytes,
            })
            .collect())
    }

    async fn context_window(&self, model: &str) -> Result<u32, AppError> {
        self.record("POST /api/show", json!({ "model": model }))?;
        Ok(self.window)
    }

    async fn chat(
        &self,
        model: &str,
        system: &str,
        user: &str,
        schema: Value,
    ) -> Result<String, AppError> {
        let body = json!({ "model": model, "system": system, "user": user, "format": schema });
        self.record("POST /api/chat", body)?;
        self.chat
            .map(str::to_string)
            .ok_or_else(|| AppError::Ollama("Ollama said: not found".into()))
    }

    async fn create(&self, body: &Value, _: &JobCtx) -> Result<(), AppError> {
        self.record("POST /api/create", body.clone())?;
        if let Some(gate) = &self.hold_create {
            gate.notified().await;
        }
        match self.create_error {
            Some(error) => Err(AppError::Ollama(format!("Ollama said: {error}"))),
            None => Ok(()),
        }
    }

    async fn delete_model(&self, name: &str) -> Result<(), AppError> {
        self.record("DELETE /api/delete", json!({ "model": name }))
    }

    async fn pull(&self, name: &str, ctx: &JobCtx) -> Result<bool, AppError> {
        self.record("POST /api/pull", json!({ "model": name }))?;
        if self.hold_pull {
            ctx.until_cancelled().await;
            return Ok(false);
        }
        match self.pull_error {
            Some(error) => Err(AppError::Ollama(format!("Ollama said: {error}"))),
            None => Ok(true),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::BalanceCheck;

    #[test]
    fn import_matches_a_normal_commit_of_the_fixture() {
        // Expected counts: tests/fixtures/README.md, step 1.
        let db = TestDb::new("kit-import");
        let ImportStep::Imported(summary) = db.import("checking-sgml.qfx").unwrap() else {
            panic!("expected Imported");
        };
        assert_eq!((summary.added, summary.duplicates), (8, 0));
        assert_eq!(summary.balance_check, BalanceCheck::Baseline);
        let rows: i64 = run(sqlx::query_scalar(
            "SELECT COUNT(*) FROM raw_transactions WHERE account_id = 1 AND fitid IS NOT NULL",
        )
        .fetch_one(&db.pool()))
        .unwrap();
        assert_eq!(rows, 8);
    }

    #[test]
    fn row_defaults_and_its_import() {
        let db = TestDb::new("kit-row");
        let savings = db.account("Savings");
        let first = db.row().insert();
        let second = db
            .row()
            .id(10)
            .account(savings)
            .amount(Cents::new(5))
            .insert();
        assert_eq!((first, second), (1, 10));
        let rows: Vec<(i64, i64, String, i64, String, String)> = run(sqlx::query_as(
            "SELECT r.import_id, r.account_id, r.posted_date, r.amount_cents, \
             r.raw_description, i.file_name FROM raw_transactions r \
             JOIN imports i ON i.id = r.import_id ORDER BY r.id",
        )
        .fetch_all(&db.pool()))
        .unwrap();
        assert_eq!(
            rows,
            [
                (
                    1,
                    1,
                    "2026-10-01".into(),
                    -100,
                    "Row".into(),
                    "a.ofx".into()
                ),
                (
                    2,
                    savings,
                    "2026-10-01".into(),
                    5,
                    "Row".into(),
                    "a.ofx".into()
                ),
            ]
        );
        // A second row reuses the account's first import.
        db.row().insert();
        let imports: i64 =
            run(sqlx::query_scalar("SELECT COUNT(*) FROM imports").fetch_one(&db.pool())).unwrap();
        assert_eq!(imports, 2);
    }

    #[test]
    fn unlocked_is_set_up_with_the_sample_account() {
        let db = TestDb::unlocked("kit-unlocked");
        assert!(db.state.session.lock().unwrap().is_some());
        let names: Vec<String> =
            run(sqlx::query_scalar("SELECT name FROM accounts").fetch_all(&db.pool())).unwrap();
        assert_eq!(names, ["Checking"]);
    }
}
