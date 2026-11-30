//! The shared test kit (#148): every Rust test builds its database, keyring and raw rows here.
//! A new `raw_transactions` column is one edit in `RowBuilder`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

use sqlx::SqlitePool;
use zeroize::Zeroizing;

use crate::accounts::sample_account;
use crate::keyring::Keyring;
use crate::types::{
    AppError, AppState, Cents, DataKey, ImportStep, KeyringLoad, LockReason, SetupRequest,
};
use crate::{db, imports, security};

pub const PASSWORD: &str = "correct horse battery";

pub fn run<T>(future: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(future)
}

/// A file in `src-tauri/tests/fixtures/`.
pub fn fixture_path(file: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(file)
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

/// A test database in its own temp folder, removed on drop.
pub struct TestDb {
    pub state: AppState,
    pub keyring: FakeKeyring,
    pub dir: PathBuf,
}

impl Drop for TestDb {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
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
            dir,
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

    /// Imports a fixture file through the real preview and commit (`imports::import_path`).
    pub fn import(&self, file: &str) -> Result<ImportStep, AppError> {
        run(imports::import_path(&self.state, &fixture_path(file)))
    }

    /// A raw row in account 1's first import (made if there is none); set what the test needs.
    pub fn row(&self) -> RowBuilder {
        raw_row(&self.pool())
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
        transaction_type: None,
        running_balance: None,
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
    transaction_type: Option<String>,
    running_balance: Option<Cents>,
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
    pub fn transaction_type(mut self, transaction_type: &str) -> Self {
        self.transaction_type = Some(transaction_type.into());
        self
    }
    pub fn running_balance(mut self, balance: Cents) -> Self {
        self.running_balance = Some(balance);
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
             amount_cents, raw_description, memo, transaction_type, running_balance_cents, \
             original_row, bank_category) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(self.id)
        .bind(import_id)
        .bind(self.account_id)
        .bind(self.fitid)
        .bind(self.posted_date)
        .bind(self.amount)
        .bind(self.description)
        .bind(self.memo)
        .bind(self.transaction_type)
        .bind(self.running_balance)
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
