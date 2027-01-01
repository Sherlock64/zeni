use std::fs::{self, DirBuilder, OpenOptions, Permissions};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::PoisonError;

use sqlx::SqlitePool;
use sqlx::sqlite::SqliteConnectOptions;

use crate::types::{AppError, AppState};

pub fn data_dir(app_data_dir: PathBuf) -> PathBuf {
    if cfg!(debug_assertions) {
        app_data_dir.join("dev")
    } else {
        app_data_dir
    }
}

#[cfg(test)]
pub async fn connect(data_dir: &Path) -> Result<crate::types::Database, String> {
    let path = data_dir.join("zeni.db");
    let pool = async {
        create_private_dir(data_dir)?;
        open(&path).await
    }
    .await
    .map_err(|error| open_failed(&path, error))?;
    Ok(crate::types::Database { pool, path })
}

pub fn open_failed(path: &Path, error: AppError) -> String {
    format!("Couldn't open the database at {}: {error}", path.display())
}

pub fn create_private_dir(dir: &Path) -> Result<(), AppError> {
    DirBuilder::new().recursive(true).mode(0o700).create(dir)?;
    fs::set_permissions(dir, Permissions::from_mode(0o700))?;
    Ok(())
}

pub async fn open(path: &Path) -> Result<SqlitePool, AppError> {
    let pool = open_unmigrated(path).await?;
    migrate(&pool).await?;
    Ok(pool)
}

pub async fn open_unmigrated(path: &Path) -> Result<SqlitePool, AppError> {
    OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .open(path)?;
    fs::set_permissions(path, Permissions::from_mode(0o600))?;
    Ok(SqlitePool::connect_with(SqliteConnectOptions::new().filename(path)).await?)
}

pub async fn migrate(pool: &SqlitePool) -> Result<(), AppError> {
    Ok(sqlx::migrate!("./migrations").run(pool).await?)
}

pub fn current(state: &AppState) -> Result<(SqlitePool, PathBuf), AppError> {
    match &*state.db.read().unwrap_or_else(PoisonError::into_inner) {
        Ok(database) => Ok((database.pool.clone(), database.path.clone())),
        Err(error) => Err(AppError::Database(error.clone())),
    }
}

pub(crate) async fn meta(pool: &SqlitePool, key: &str) -> Result<Option<String>, AppError> {
    Ok(
        sqlx::query_scalar("SELECT value FROM app_meta WHERE key = ?")
            .bind(key)
            .fetch_optional(pool)
            .await?,
    )
}

pub(crate) async fn set_meta(pool: &SqlitePool, key: &str, value: &str) -> Result<(), AppError> {
    sqlx::query("INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)")
        .bind(key)
        .bind(value)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn applied_migrations(pool: &SqlitePool) -> Result<u32, AppError> {
    let count = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations WHERE success")
        .fetch_one(pool)
        .await?;
    Ok(count)
}

#[cfg(test)]
pub fn temp_dir(name: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("zeni-test-{}-{name}", std::process::id()))
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::SqliteJournalMode;

    use super::*;

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn debug_builds_use_a_separate_dev_folder() {
        let base = PathBuf::from("/data/com.sherlock64.zeni");
        assert_eq!(data_dir(base.clone()), base.join("dev"));
    }

    #[test]
    fn open_creates_private_db_and_applies_migrations_once() {
        let dir = temp_dir("db");
        let path = dir.join("zeni.db");
        let expected = sqlx::migrate!("./migrations").migrations.len() as u32;

        create_private_dir(&dir).unwrap();
        fs::set_permissions(&dir, Permissions::from_mode(0o755)).unwrap();
        create_private_dir(&dir).unwrap();
        assert_eq!(mode(&dir), 0o700);

        tauri::async_runtime::block_on(async {
            let pool = open(&path).await.unwrap();
            assert_eq!(applied_migrations(&pool).await.unwrap(), expected);
            pool.close().await;
            assert_eq!(mode(&path), 0o600);

            let pool = open(&path).await.unwrap();
            assert_eq!(applied_migrations(&pool).await.unwrap(), expected);
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn open_unmigrated_creates_a_private_db_that_migrate_then_fills() {
        let dir = temp_dir("unmigrated");
        let path = dir.join("zeni.db");
        let expected = sqlx::migrate!("./migrations").migrations.len() as u32;
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = open_unmigrated(&path).await.unwrap();
            assert_eq!(mode(&path), 0o600);
            let tables: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(tables, 0);
            migrate(&pool).await.unwrap();
            assert_eq!(applied_migrations(&pool).await.unwrap(), expected);
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn sqlite_side_files_are_private() {
        let dir = temp_dir("wal");
        let path = dir.join("zeni.db");
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = open(&path).await.unwrap();
            let wal = SqliteConnectOptions::new()
                .filename(&path)
                .journal_mode(SqliteJournalMode::Wal);
            let wal_pool = SqlitePool::connect_with(wal).await.unwrap();
            sqlx::query("INSERT INTO app_meta (key, value) VALUES ('probe', 'x')")
                .execute(&wal_pool)
                .await
                .unwrap();
            assert_eq!(mode(&path), 0o600);
            assert_eq!(mode(&dir.join("zeni.db-wal")), 0o600);
            assert_eq!(mode(&dir.join("zeni.db-shm")), 0o600);
            wal_pool.close().await;
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn open_tightens_existing_db_without_truncating() {
        let dir = temp_dir("tighten");
        let path = dir.join("zeni.db");
        let expected = sqlx::migrate!("./migrations").migrations.len() as u32;
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            open(&path).await.unwrap().close().await;
            fs::set_permissions(&path, Permissions::from_mode(0o644)).unwrap();

            let pool = open(&path).await.unwrap();
            assert_eq!(mode(&path), 0o600);
            assert_eq!(applied_migrations(&pool).await.unwrap(), expected);
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn csv_migration_keeps_v3_rows_and_constraints() {
        let dir = temp_dir("migrate-0004");
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("zeni.db");
        create_private_dir(&dir).unwrap();
        let exec = |pool: &SqlitePool, sql: &'static str| {
            let pool = pool.clone();
            async move { sqlx::query(sql).execute(&pool).await }
        };
        tauri::async_runtime::block_on(async {
            let mut v3 = sqlx::migrate!("./migrations");
            v3.migrations = v3
                .migrations
                .iter()
                .filter(|m| m.version <= 3)
                .cloned()
                .collect();
            let options = SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true);
            let pool = SqlitePool::connect_with(options).await.unwrap();
            v3.run(&pool).await.unwrap();
            for sql in [
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number) \
                 VALUES (1, 'Checking', 'Sam', 'Bank', x'00', x'00')",
                "INSERT INTO imports (id, account_id, file_name, format, ledger_balance_cents, balance_as_of, \
                 expected_balance_cents, balance_check) VALUES \
                 (1, 1, 'a.ofx', 'ofx', 1000, '2026-10-01', NULL, 'baseline'), \
                 (2, 1, 'b.qfx', 'qfx', 1500, '2026-10-31', 1500, 'passed')",
                "INSERT INTO raw_transactions (import_id, account_id, fitid, posted_date, amount_cents, \
                 raw_description, original_row) VALUES \
                 (1, 1, 'A1', '2026-09-30', -100, 'x', 'o'), (1, 1, 'A2', '2026-10-01', 200, 'y', 'o'), \
                 (2, 1, 'B1', '2026-10-15', 500, 'z', 'o')",
            ] {
                exec(&pool, sql).await.unwrap();
            }
            let snapshot = |pool: SqlitePool| async move {
                sqlx::query_as::<_, (i64, String, String, String, Option<i64>, Option<String>, Option<i64>, String)>(
                    "SELECT id, file_name, format, imported_at, ledger_balance_cents, balance_as_of, \
                     expected_balance_cents, balance_check FROM imports ORDER BY id",
                )
                .fetch_all(&pool)
                .await
                .unwrap()
            };
            let raw_count = |pool: SqlitePool| async move {
                sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM raw_transactions")
                    .fetch_one(&pool)
                    .await
                    .unwrap()
            };
            let before = snapshot(pool.clone()).await;
            pool.close().await;

            let pool = open(&path).await.unwrap();
            assert_eq!(snapshot(pool.clone()).await, before);
            assert_eq!(raw_count(pool.clone()).await, 3);
            let checks: Vec<String> = sqlx::query_scalar("SELECT file_balance_check FROM imports")
                .fetch_all(&pool)
                .await
                .unwrap();
            assert_eq!(checks, ["notChecked", "notChecked"]);
            let foreign_keys: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(foreign_keys, 1);
            assert!(
                sqlx::query("PRAGMA foreign_key_check")
                    .fetch_all(&pool)
                    .await
                    .unwrap()
                    .is_empty()
            );

            exec(&pool, "DELETE FROM imports WHERE id = 1")
                .await
                .unwrap();
            assert_eq!(raw_count(pool.clone()).await, 1);

            for sql in [
                "INSERT INTO csv_layouts (id, name, header_fingerprint, date_format, posted_date_column, \
                 description_column, amount_column) VALUES (7, 'Bank', 'posting date\namount', 'MM/DD/YYYY', 0, 1, 2)",
                "INSERT INTO imports (id, account_id, file_name, format, balance_check, csv_layout_id, \
                 file_balance_check) VALUES (3, 1, 'c.csv', 'csv', 'notChecked', 7, 'mismatch')",
                "INSERT INTO raw_transactions (import_id, account_id, posted_date, amount_cents, \
                 raw_description, bank_category, original_row) VALUES (3, 1, '2026-11-01', -5, 'w', 'Food', 'o')",
                "DELETE FROM csv_layouts WHERE id = 7",
            ] {
                exec(&pool, sql).await.unwrap();
            }
            let row: (Option<i64>, String) = sqlx::query_as(
                "SELECT csv_layout_id, file_balance_check FROM imports WHERE id = 3",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(row, (None, "mismatch".into()));

            for sql in [
                "UPDATE imports SET file_name = 'x' WHERE id = 2",
                "UPDATE imports SET format = 'csv' WHERE id = 2",
                "UPDATE imports SET file_balance_check = 'passed' WHERE id = 3",
            ] {
                let error = exec(&pool, sql).await.unwrap_err().to_string();
                assert!(
                    error.contains("imported file data is never modified"),
                    "{error}"
                );
            }
            exec(
                &pool,
                "UPDATE imports SET balance_check = 'mismatch' WHERE id = 2",
            )
            .await
            .unwrap();
            assert!(
                exec(
                    &pool,
                    "INSERT INTO csv_layouts (name, header_fingerprint, date_format, posted_date_column, \
                     description_column, amount_column, debit_column, credit_column) \
                     VALUES ('Both', 'x', 'M/D/YYYY', 0, 1, 2, 3, 4)"
                )
                .await
                .is_err()
            );
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn nickname_tables_enforce_their_constraints_and_cascades() {
        let dir = temp_dir("nickname-schema");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let exec = |sql: &'static str| {
                let pool = pool.clone();
                async move { sqlx::query(sql).execute(&pool).await }
            };
            let count = |sql: &'static str| {
                let pool = pool.clone();
                async move {
                    sqlx::query_scalar::<_, i64>(sql)
                        .fetch_one(&pool)
                        .await
                        .unwrap()
                }
            };
            for sql in [
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number) \
                 VALUES (1, 'Checking', 'Sam', 'Bank', x'00', x'00')",
                "INSERT INTO imports (id, account_id, file_name, format, balance_check) \
                 VALUES (1, 1, 'a.ofx', 'ofx', 'baseline')",
                "INSERT INTO raw_transactions (id, import_id, account_id, fitid, posted_date, \
                 amount_cents, raw_description, original_row) VALUES \
                 (1, 1, 1, 'A1', '2026-10-01', -100, 'x', 'o'), \
                 (2, 1, 1, 'A2', '2026-10-02', -200, 'y', 'o'), \
                 (3, 1, 1, 'A3', '2026-10-03', -300, 'z', 'o')",
                "INSERT INTO nicknames (id, name) VALUES (1, 'Coffee'), (2, 'Rent')",
                "INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern) VALUES \
                 (1, 1, 'exact', 'description', 'x'), (2, 1, 'contains', 'memo', 'y'), \
                 (3, 2, 'regex', 'description', 'z')",
                "INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (1, 1), (2, 2), (3, 3)",
            ] {
                exec(sql).await.unwrap();
            }
            for sql in [
                "INSERT INTO nickname_rules (nickname_id, mode, field, pattern) \
                 VALUES (1, 'glob', 'description', 'x')",
                "INSERT INTO nickname_rules (nickname_id, mode, field, pattern) \
                 VALUES (1, 'exact', 'payee', 'x')",
                "INSERT INTO nicknames (name) VALUES ('COFFEE')",
            ] {
                assert!(exec(sql).await.is_err(), "{sql}");
            }

            exec("DELETE FROM nickname_rules WHERE id = 1")
                .await
                .unwrap();
            let matches = "SELECT COUNT(*) FROM nickname_matches";
            assert_eq!(count(matches).await, 2);
            exec("DELETE FROM nicknames WHERE id = 1").await.unwrap();
            assert_eq!(count("SELECT COUNT(*) FROM nickname_rules").await, 1);
            assert_eq!(count(matches).await, 1);
            exec("DELETE FROM imports WHERE id = 1").await.unwrap();
            assert_eq!(count(matches).await, 0);
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn categories_migration_seeds_and_derives_the_effective_category() {
        let dir = temp_dir("categories-schema");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let exec = |sql: &'static str| {
                let pool = pool.clone();
                async move { sqlx::query(sql).execute(&pool).await }
            };
            let seeded: Vec<(String, String, i64)> =
                sqlx::query_as("SELECT name, kind, sort_order FROM categories ORDER BY sort_order")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            assert_eq!(seeded.len(), 26);
            assert!(seeded.iter().zip(1..).all(|(row, order)| row.2 == order));
            assert_eq!(seeded[0], ("Housing".into(), "spending".into(), 1));
            assert_eq!(seeded[18], ("Paycheck".into(), "income".into(), 19));
            assert_eq!(
                seeded[21],
                ("Credit card payment".into(), "transfer".into(), 22)
            );

            for sql in [
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number) \
                 VALUES (1, 'Checking', 'Sam', 'Bank', x'00', x'00')",
                "INSERT INTO imports (id, account_id, file_name, format, balance_check) \
                 VALUES (1, 1, 'a.ofx', 'ofx', 'baseline')",
                "INSERT INTO raw_transactions (id, import_id, account_id, fitid, posted_date, \
                 amount_cents, raw_description, original_row) VALUES \
                 (1, 1, 1, 'A1', '2026-10-01', -100, 'x', 'o'), \
                 (2, 1, 1, 'A2', '2026-10-02', -200, 'y', 'o'), \
                 (3, 1, 1, 'A3', '2026-10-03', -300, 'z', 'o'), \
                 (4, 1, 1, 'A4', '2026-10-04', -400, 'w', 'o')",
                "INSERT INTO nicknames (id, name, default_category_id) VALUES (1, 'Coffee', 5)",
                "INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern) \
                 VALUES (1, 1, 'contains', 'description', 'x')",
                "INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (1, 1), (2, 1)",
                "INSERT INTO model_builds (id, name, base_model, example_count, sent) \
                 VALUES (1, 'zeni-1', 'phi4-mini', 3, '{}')",
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id, \
                 model_category_id, model_build_id, model_reviewed, note) VALUES \
                 (1, 4, 8, 1, 0, 'mine'), (2, NULL, 8, 1, 0, NULL), (3, NULL, 8, 1, 0, NULL)",
            ] {
                exec(sql).await.unwrap();
            }
            type Effective = (
                i64,
                Option<i64>,
                Option<String>,
                i64,
                Option<i64>,
                Option<String>,
            );
            let effective = |pool: SqlitePool| async move {
                sqlx::query_as::<_, Effective>(
                    "SELECT raw_transaction_id, category_id, set_by, reviewed, model_build_id, note \
                     FROM effective_categories ORDER BY raw_transaction_id",
                )
                .fetch_all(&pool)
                .await
                .unwrap()
            };
            assert_eq!(
                effective(pool.clone()).await,
                vec![
                    (
                        1,
                        Some(4),
                        Some("user".into()),
                        1,
                        None,
                        Some("mine".into())
                    ),
                    (2, Some(5), Some("nickname".into()), 1, None, None),
                    (3, Some(8), Some("model".into()), 0, Some(1), None),
                    (4, None, None, 0, None, None),
                ]
            );
            exec("UPDATE nicknames SET enabled = 0 WHERE id = 1")
                .await
                .unwrap();
            assert_eq!(effective(pool.clone()).await[1].2.as_deref(), Some("model"));

            exec("UPDATE categories SET description = 'd' WHERE id = 1")
                .await
                .unwrap();
            let out_of_date: i64 = sqlx::query_scalar("SELECT out_of_date FROM model_builds")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(out_of_date, 1);
            assert!(exec("INSERT INTO categories (name, kind, sort_order) VALUES ('HOUSING', 'spending', 23)").await.is_err());

            exec("DELETE FROM categories WHERE id = 5").await.unwrap();
            let default: Option<i64> =
                sqlx::query_scalar("SELECT default_category_id FROM nicknames WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(default, None);
            exec("DELETE FROM imports WHERE id = 1").await.unwrap();
            let overlay: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM transaction_categories")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(overlay, 0);
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn account_kind_migration_makes_existing_account_checking() {
        let dir = temp_dir("migrate-0007");
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("zeni.db");
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let mut v6 = sqlx::migrate!("./migrations");
            v6.migrations = v6
                .migrations
                .iter()
                .filter(|m| m.version <= 6)
                .cloned()
                .collect();
            let options = SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true);
            let pool = SqlitePool::connect_with(options).await.unwrap();
            v6.run(&pool).await.unwrap();
            sqlx::query(
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number, created_at) \
                 VALUES (1, 'Bills', 'Sam', 'Bank', x'0102', x'0304', '2026-01-02 03:04:05')",
            )
            .execute(&pool)
            .await
            .unwrap();
            pool.close().await;

            let pool = open(&path).await.unwrap();
            let row: (i64, String, String, String, String, Vec<u8>, Vec<u8>, String) = sqlx::query_as(
                "SELECT id, name, kind, owner, bank_name, account_number, routing_number, created_at FROM accounts",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(
                row,
                (
                    1,
                    "Bills".into(),
                    "checking".into(),
                    "Sam".into(),
                    "Bank".into(),
                    vec![1, 2],
                    vec![3, 4],
                    "2026-01-02 03:04:05".into()
                )
            );
            let bad = sqlx::query("UPDATE accounts SET kind = 'credit' WHERE id = 1")
                .execute(&pool)
                .await;
            assert!(bad.is_err());
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn budget_migration_marks_the_card_payment_category_even_when_renamed() {
        let card = "SELECT id FROM categories WHERE card_payment = 1";
        for (name, before, expected) in [
            ("kept", "SELECT 1", vec![22]),
            (
                "renamed",
                "UPDATE categories SET name = 'Visa' WHERE id = 22",
                vec![22],
            ),
            (
                "own",
                "DELETE FROM categories WHERE id = 22; \
                 INSERT INTO categories (id, name, kind, sort_order) \
                 VALUES (90, 'credit card payment', 'transfer', 90)",
                vec![90],
            ),
            ("deleted", "DELETE FROM categories WHERE id = 22", vec![]),
            (
                "spending",
                "UPDATE categories SET kind = 'spending' WHERE id = 22",
                vec![],
            ),
        ] {
            let dir = temp_dir(&format!("migrate-0015-{name}"));
            let _ = fs::remove_dir_all(&dir);
            let path = dir.join("zeni.db");
            create_private_dir(&dir).unwrap();
            tauri::async_runtime::block_on(async {
                let mut v14 = sqlx::migrate!("./migrations");
                v14.migrations = v14
                    .migrations
                    .iter()
                    .filter(|m| m.version <= 14)
                    .cloned()
                    .collect();
                let options = SqliteConnectOptions::new()
                    .filename(&path)
                    .create_if_missing(true);
                let pool = SqlitePool::connect_with(options).await.unwrap();
                v14.run(&pool).await.unwrap();
                sqlx::raw_sql(before).execute(&pool).await.unwrap();
                sqlx::raw_sql(
                    "INSERT INTO model_builds (name, base_model, example_count, sent) \
                     VALUES ('zeni-1', 'phi4-mini', 1, '{}')",
                )
                .execute(&pool)
                .await
                .unwrap();
                pool.close().await;

                let pool = open(&path).await.unwrap();
                let marked: Vec<i64> = sqlx::query_scalar(card).fetch_all(&pool).await.unwrap();
                assert_eq!(marked, expected, "{name}");
                let stale = "SELECT out_of_date FROM model_builds";
                let after: i64 = sqlx::query_scalar(stale).fetch_one(&pool).await.unwrap();
                assert_eq!(after, 0, "the update leaves builds up to date");
                sqlx::raw_sql("UPDATE categories SET name = 'Food' WHERE id = 4")
                    .execute(&pool)
                    .await
                    .unwrap();
                let after: i64 = sqlx::query_scalar(stale).fetch_one(&pool).await.unwrap();
                assert_eq!(after, 1, "a later edit still marks them");
                pool.close().await;
            });
            fs::remove_dir_all(&dir).unwrap();
        }
    }

    #[test]
    fn budget_plans_migration_keeps_months_and_bills_and_starts_with_no_planned_amounts() {
        let dir = temp_dir("migrate-0016");
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("zeni.db");
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let mut v15 = sqlx::migrate!("./migrations");
            v15.migrations = v15
                .migrations
                .iter()
                .filter(|m| m.version <= 15)
                .cloned()
                .collect();
            let options = SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true);
            let pool = SqlitePool::connect_with(options).await.unwrap();
            v15.run(&pool).await.unwrap();
            sqlx::raw_sql(
                "INSERT INTO budget_months (month) VALUES ('2026-09'), ('2026-10'); \
                 INSERT INTO budget_bills (id, month, name, bill_type, owner, amount_cents, category_id) \
                 VALUES (7, '2026-09', 'Rent', 'need', 'Me', 100000, 1)",
            )
            .execute(&pool)
            .await
            .unwrap();
            pool.close().await;

            let pool = open(&path).await.unwrap();
            let months: Vec<String> =
                sqlx::query_scalar("SELECT month FROM budget_months ORDER BY month")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            assert_eq!(months, ["2026-09", "2026-10"]);
            let bills: Vec<(i64, String, String, String, String, i64, i64)> = sqlx::query_as(
                "SELECT id, month, name, bill_type, owner, amount_cents, category_id FROM budget_bills",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(
                bills,
                [(
                    7,
                    "2026-09".into(),
                    "Rent".into(),
                    "need".into(),
                    "Me".into(),
                    100_000,
                    1
                )]
            );
            let planned: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM budget_plans")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(planned, 0);
            let row = "INSERT INTO budget_plans (month, owner, kind, amount_cents) \
                       VALUES ('2026-09', 'Me', 'savings', 1)";
            sqlx::raw_sql(row).execute(&pool).await.unwrap();
            assert!(
                sqlx::raw_sql(row).execute(&pool).await.is_err(),
                "one amount per month, owner and kind"
            );
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn account_names_migration_numbers_repeats_and_joins_owner_spellings() {
        let dir = temp_dir("migrate-0014");
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("zeni.db");
        create_private_dir(&dir).unwrap();
        let long = "x".repeat(100);
        let long_variant = format!("{}y", "x".repeat(99));
        let accounts = [
            ("Checking", "sam"),
            ("Checking (2)", ""),
            ("checking", "Sam"),
            ("CHECKING", "Alex"),
            ("Bills", "SAM"),
            (&long, "alex"),
            (&long, "Jo"),
            (&long_variant, "Jo"),
            (&long_variant, ""),
        ];
        tauri::async_runtime::block_on(async {
            let mut v13 = sqlx::migrate!("./migrations");
            v13.migrations = v13
                .migrations
                .iter()
                .filter(|m| m.version <= 13)
                .cloned()
                .collect();
            let options = SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true);
            let pool = SqlitePool::connect_with(options).await.unwrap();
            v13.run(&pool).await.unwrap();
            for (name, owner) in accounts {
                sqlx::query(
                    "INSERT INTO accounts (name, owner, bank_name, account_number, routing_number) \
                     VALUES (?, ?, 'Bank', x'00', x'00')",
                )
                .bind(name)
                .bind(owner)
                .execute(&pool)
                .await
                .unwrap();
            }
            pool.close().await;

            let pool = open(&path).await.unwrap();
            let rows: Vec<(String, String)> =
                sqlx::query_as("SELECT name, owner FROM accounts ORDER BY id")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            let cut = "x".repeat(94);
            let expected = [
                ("Checking", "sam"),
                ("Checking (2)", ""),
                ("checking (3)", "sam"),
                ("CHECKING (4)", "Alex"),
                ("Bills", "sam"),
                (&long, "Alex"),
                (&format!("{cut} (2)"), "Jo"),
                (&long_variant, "Jo"),
                (&format!("{cut} (3)"), ""),
            ]
            .map(|(name, owner)| (name.to_owned(), owner.to_owned()));
            assert_eq!(rows, expected);
            let repeat = sqlx::query("UPDATE accounts SET name = 'BILLS' WHERE id = 1")
                .execute(&pool)
                .await;
            assert!(repeat.is_err());
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn transfer_migration_renames_a_users_account_transfer_and_adds_the_built_in_one() {
        let dir = temp_dir("migrate-0008");
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("zeni.db");
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let mut v7 = sqlx::migrate!("./migrations");
            v7.migrations = v7
                .migrations
                .iter()
                .filter(|m| m.version <= 7)
                .cloned()
                .collect();
            let options = SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true);
            let pool = SqlitePool::connect_with(options).await.unwrap();
            v7.run(&pool).await.unwrap();
            for sql in [
                "INSERT INTO categories (id, name, description, kind, sort_order) \
                 VALUES (23, 'account TRANSFER', 'mine', 'spending', 23)",
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number) \
                 VALUES (1, 'Checking', 'Sam', 'Bank', x'00', x'00')",
                "INSERT INTO imports (id, account_id, file_name, format, balance_check) \
                 VALUES (1, 1, 'a.ofx', 'ofx', 'baseline')",
                "INSERT INTO raw_transactions (id, import_id, account_id, fitid, posted_date, \
                 amount_cents, raw_description, original_row) VALUES \
                 (1, 1, 1, 'A1', '2026-10-01', -100, 'x', 'o')",
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) \
                 VALUES (1, 23)",
            ] {
                sqlx::query(sql).execute(&pool).await.unwrap();
            }
            pool.close().await;

            let pool = open(&path).await.unwrap();
            let mine: (String, String, String) =
                sqlx::query_as("SELECT name, description, kind FROM categories WHERE id = 23")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(
                mine,
                (
                    "Account transfer (23)".into(),
                    "mine".into(),
                    "spending".into()
                )
            );
            let effective: (i64, String) = sqlx::query_as(
                "SELECT category_id, set_by FROM effective_categories WHERE raw_transaction_id = 1",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(effective, (23, "user".into()));
            let built_in: Vec<(String, String, bool)> = sqlx::query_as(
                "SELECT name, kind, built_in FROM categories WHERE built_in AND kind = 'transfer' ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(
                built_in,
                [("Account transfer".into(), "transfer".into(), true)]
            );
            let mine_built_in: bool =
                sqlx::query_scalar("SELECT built_in FROM categories WHERE id = 23")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert!(!mine_built_in);
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    async fn at_v9(dir: &std::path::Path) -> SqlitePool {
        at_version(dir, 9).await
    }

    async fn at_v10(dir: &std::path::Path) -> SqlitePool {
        at_version(dir, 10).await
    }

    async fn at_version(dir: &std::path::Path, version: i64) -> SqlitePool {
        let mut v9 = sqlx::migrate!("./migrations");
        v9.migrations = v9
            .migrations
            .iter()
            .filter(|m| m.version <= version)
            .cloned()
            .collect();
        let options = SqliteConnectOptions::new()
            .filename(dir.join("zeni.db"))
            .create_if_missing(true);
        let pool = SqlitePool::connect_with(options).await.unwrap();
        v9.run(&pool).await.unwrap();
        pool
    }

    #[test]
    fn tax_tip_migration_adds_locked_spending_categories_at_the_end() {
        let dir = temp_dir("migrate-0010-add");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            at_v9(&dir).await.close().await;
            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let rows: Vec<(String, String, String, bool, i64)> = sqlx::query_as(
                "SELECT name, description, kind, built_in, sort_order FROM categories \
                 ORDER BY sort_order DESC LIMIT 3 OFFSET 1",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(
                rows,
                [
                    (
                        "Tip".into(),
                        "Tips and gratuities for restaurants, services and deliveries".into(),
                        "spending".into(),
                        true,
                        25
                    ),
                    (
                        "Sales tax".into(),
                        "Sales tax charged on purchases".into(),
                        "spending".into(),
                        true,
                        24
                    ),
                    (
                        "Account transfer".into(),
                        "Money moved between two of your own accounts".into(),
                        "transfer".into(),
                        true,
                        23
                    ),
                ]
            );
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn tax_tip_migration_marks_an_existing_build_out_of_date_and_leaves_it_active() {
        let dir = temp_dir("migrate-0010-build");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = at_v9(&dir).await;
            sqlx::query(
                "INSERT INTO model_builds (id, name, base_model, example_count, active, sent) \
                 VALUES (1, 'zeni-1', 'phi4-mini', 3, 1, '{}')",
            )
            .execute(&pool)
            .await
            .unwrap();
            pool.close().await;

            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let build: (bool, bool) =
                sqlx::query_as("SELECT active, out_of_date FROM model_builds WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(build, (true, true));
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn tax_tip_migration_renames_existing_categories_any_case_and_keeps_their_rows() {
        let dir = temp_dir("migrate-0010-rename");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = at_v9(&dir).await;
            for sql in [
                "INSERT INTO categories (id, name, description, kind, sort_order) \
                 VALUES (30, 'tip', 'mine', 'income', 30), \
                        (31, 'SALES TAX', 'also mine', 'spending', 31)",
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number) \
                 VALUES (1, 'Checking', 'Sam', 'Bank', x'00', x'00')",
                "INSERT INTO imports (id, account_id, file_name, format, balance_check) \
                 VALUES (1, 1, 'a.ofx', 'ofx', 'baseline')",
                "INSERT INTO raw_transactions (id, import_id, account_id, fitid, posted_date, \
                 amount_cents, raw_description, original_row) VALUES \
                 (1, 1, 1, 'A1', '2026-10-01', -100, 'x', 'o')",
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) \
                 VALUES (1, 31)",
                "INSERT INTO nicknames (id, name, default_category_id) VALUES (1, 'Coffee', 30)",
            ] {
                sqlx::query(sql).execute(&pool).await.unwrap();
            }
            pool.close().await;

            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let mine: Vec<(i64, String, String, String, bool)> = sqlx::query_as(
                "SELECT id, name, description, kind, built_in FROM categories \
                 WHERE id IN (30, 31) ORDER BY id",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(
                mine,
                [
                    (30, "Tip (30)".into(), "mine".into(), "income".into(), false),
                    (
                        31,
                        "Sales tax (31)".into(),
                        "also mine".into(),
                        "spending".into(),
                        false
                    ),
                ]
            );
            let row: (i64, String) = sqlx::query_as(
                "SELECT category_id, set_by FROM effective_categories WHERE raw_transaction_id = 1",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(row, (31, "user".into()));
            let default: i64 =
                sqlx::query_scalar("SELECT default_category_id FROM nicknames WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(default, 30);
            let built_in: Vec<String> = sqlx::query_scalar(
                "SELECT name FROM categories WHERE built_in = 1 ORDER BY sort_order",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(
                built_in,
                ["Account transfer", "Sales tax", "Tip", "Discount"]
            );
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn tax_tip_migration_keeps_account_transfer_the_only_transfer_category() {
        let dir = temp_dir("migrate-0010-transfer");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            at_v9(&dir).await.close().await;
            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let transfers: Vec<String> = sqlx::query_scalar(
                "SELECT name FROM categories WHERE built_in = 1 AND kind = 'transfer'",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(transfers, ["Account transfer"]);
            let second = sqlx::query(
                "INSERT INTO categories (name, kind, sort_order, built_in) \
                 VALUES ('Another transfer', 'transfer', 99, 1)",
            )
            .execute(&pool)
            .await;
            assert!(second.is_err());
            let extra = sqlx::query(
                "INSERT INTO categories (name, kind, sort_order, built_in) \
                 VALUES ('Another built in', 'spending', 99, 1)",
            )
            .execute(&pool)
            .await;
            assert!(extra.is_ok(), "{extra:?}");
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn discount_migration_adds_a_locked_spending_category_at_the_end() {
        let dir = temp_dir("migrate-0011-add");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            at_v10(&dir).await.close().await;
            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let row: (String, String, String, bool, i64) = sqlx::query_as(
                "SELECT name, description, kind, built_in, sort_order FROM categories \
                 ORDER BY sort_order DESC LIMIT 1",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(
                row,
                (
                    "Discount".into(),
                    "Coupons and discounts taken off a purchase".into(),
                    "spending".into(),
                    true,
                    26
                )
            );
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn discount_migration_marks_an_existing_build_out_of_date_and_leaves_it_active() {
        let dir = temp_dir("migrate-0011-build");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = at_v10(&dir).await;
            sqlx::query(
                "INSERT INTO model_builds (id, name, base_model, example_count, active, sent) \
                 VALUES (1, 'zeni-1', 'phi4-mini', 3, 1, '{}')",
            )
            .execute(&pool)
            .await
            .unwrap();
            pool.close().await;

            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let build: (bool, bool) =
                sqlx::query_as("SELECT active, out_of_date FROM model_builds WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(build, (true, true));
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn discount_migration_renames_an_existing_category_any_case_and_keeps_its_rows() {
        let dir = temp_dir("migrate-0011-rename");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = at_v10(&dir).await;
            for sql in [
                "INSERT INTO categories (id, name, description, kind, sort_order) \
                 VALUES (30, 'DISCOUNT', 'mine', 'income', 30)",
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number) \
                 VALUES (1, 'Checking', 'Sam', 'Bank', x'00', x'00')",
                "INSERT INTO imports (id, account_id, file_name, format, balance_check) \
                 VALUES (1, 1, 'a.ofx', 'ofx', 'baseline')",
                "INSERT INTO raw_transactions (id, import_id, account_id, fitid, posted_date, \
                 amount_cents, raw_description, original_row) VALUES \
                 (1, 1, 1, 'A1', '2026-10-01', -100, 'x', 'o')",
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) \
                 VALUES (1, 30)",
                "INSERT INTO nicknames (id, name, default_category_id) VALUES (1, 'Coupons', 30)",
            ] {
                sqlx::query(sql).execute(&pool).await.unwrap();
            }
            pool.close().await;

            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let mine: (String, String, String, bool) = sqlx::query_as(
                "SELECT name, description, kind, built_in FROM categories WHERE id = 30",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(
                mine,
                (
                    "Discount (30)".into(),
                    "mine".into(),
                    "income".into(),
                    false
                )
            );
            let row: (i64, String) = sqlx::query_as(
                "SELECT category_id, set_by FROM effective_categories WHERE raw_transaction_id = 1",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert_eq!(row, (30, "user".into()));
            let default: i64 =
                sqlx::query_scalar("SELECT default_category_id FROM nicknames WHERE id = 1")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(default, 30);
            let built_in: Vec<String> = sqlx::query_scalar(
                "SELECT name FROM categories WHERE built_in = 1 AND name = 'Discount'",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(built_in, ["Discount"]);
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn discount_migration_keeps_account_transfer_the_only_transfer_category() {
        let dir = temp_dir("migrate-0011-transfer");
        let _ = fs::remove_dir_all(&dir);
        create_private_dir(&dir).unwrap();
        tauri::async_runtime::block_on(async {
            let pool = at_v10(&dir).await;
            for sql in [
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number) \
                 VALUES (1, 'Checking', 'Sam', 'Bank', x'00', x'00'), \
                        (2, 'Savings', 'Sam', 'Bank', x'01', x'01')",
                "INSERT INTO imports (id, account_id, file_name, format, balance_check) \
                 VALUES (1, 1, 'a.ofx', 'ofx', 'baseline'), (2, 2, 'b.ofx', 'ofx', 'baseline')",
                "INSERT INTO raw_transactions (id, import_id, account_id, fitid, posted_date, \
                 amount_cents, raw_description, original_row) VALUES \
                 (1, 1, 1, 'A1', '2026-10-01', -100, 'x', 'o'), \
                 (2, 2, 2, 'B1', '2026-10-01', 100, 'y', 'o')",
                "INSERT INTO transfer_links (outflow_id, inflow_id, status) \
                 VALUES (1, 2, 'linked')",
            ] {
                sqlx::query(sql).execute(&pool).await.unwrap();
            }
            pool.close().await;

            let pool = open(&dir.join("zeni.db")).await.unwrap();
            let transfers: Vec<String> = sqlx::query_scalar(
                "SELECT name FROM categories WHERE built_in = 1 AND kind = 'transfer'",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(transfers, ["Account transfer"]);
            let names: Vec<String> = sqlx::query_scalar(
                "SELECT c.name FROM effective_categories e \
                 JOIN categories c ON c.id = e.category_id ORDER BY e.raw_transaction_id",
            )
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(names, ["Account transfer", "Account transfer"]);
            pool.close().await;
        });
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn connect_describes_failure_with_path() {
        let blocker = temp_dir("blocker");
        fs::write(&blocker, "").unwrap();
        let error = tauri::async_runtime::block_on(connect(&blocker.join("data")))
            .err()
            .unwrap();
        let expected = format!(
            "Couldn't open the database at {}: ",
            blocker.join("data/zeni.db").display()
        );
        assert!(error.starts_with(&expected), "{error}");
        fs::remove_file(&blocker).unwrap();
    }
}
