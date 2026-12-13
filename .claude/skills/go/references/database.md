# Database

For changes in `src-tauri/migrations/` or any SQL. Schema detail: `docs/database.md`.

## Rules
- Real data: `~/.local/share/com.sherlock64.zeni/zeni.db`. Dev builds use `.../dev/zeni.db`.
  - Never point a dev build or a test at the real database.
  - Test erase, restore and migrations only in dev or temp-dir tests.
- Folder 0700, file 0600. Keep it that way.
- Never edit an applied migration. Add a new one.
- Imported data is never updated. Triggers abort every `UPDATE` on `raw_transactions` and the file-read columns of `imports`. Reverting an import hard-deletes it and its rows.
- `AppState.db` is a `RwLock` a restore swaps. `security::pool` returns a clone. Never hold the lock across an `await`.

## New migration
- Name it `src-tauri/migrations/NNNN_<snake_name>.sql`, one past the highest number on `origin/main`.
  - Another ticket may take the same number first. On every rebase, check and renumber yours (`git mv`, then `cargo sqlx prepare`).
  - Git and sqlx both accept two `0007_*.sql` files. `check.sh` fails on it.
  - `sqlx::migrate!` embeds them. `build.rs` already reruns on change.
- Then run `cargo sqlx prepare` in `src-tauri/` against a scratch database the migrations built. Commit `.sqlx/`. `check.sh` fails on a stale cache. `sqlx_check` there shows the commands.
- Add a test for its schema or data behaviour. The migration-count test needs no update.
- A raw-data table gets no update path in code and a `BEFORE UPDATE` abort trigger, like `raw_transactions_no_update` in `0003_imports.sql`.
- Adding `REFERENCES` to an existing table → grep every `DELETE` and `UPDATE` on it and test each. Foreign keys are on.

## Table rebuild (a table others reference)
Dropping it with foreign keys on cascade-deletes child rows. Follow `0004_csv_import.sql`:

```sql
-- no-transaction
PRAGMA foreign_keys = OFF;
BEGIN;
-- create new, copy, drop old, rename, recreate triggers and indexes
PRAGMA foreign_key_check;
COMMIT;
PRAGMA foreign_keys = ON;
```

A migration is risky work. Plan it before writing it. In `/go`, the posted plan does this.
