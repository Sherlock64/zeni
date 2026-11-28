---
name: gortex-src-tauri-src-1-dirs-matches
description: "Work in the src-tauri/src +1 dirs · matches area — 102 symbols across 18 files (70% cohesion)"
---

# src-tauri/src +1 dirs · matches

102 symbols | 18 files | 70% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/accounts.rs`
- `src-tauri/src/backup.rs`
- `src-tauri/src/builds.rs`
- `src-tauri/src/categories.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/csv_layouts.rs`
- `src-tauri/src/imports.rs`
- `src-tauri/src/nicknames.rs`
- `src-tauri/src/overlay.rs`
- `src-tauri/src/release_notes.rs`
- `src-tauri/src/review.rs`
- `src-tauri/src/security.rs`
- `src-tauri/src/spending.rs`
- `src-tauri/src/startup.rs`
- `src-tauri/src/transactions.rs`
- `src-tauri/src/types/backup.rs`
- `src-tauri/src/types/security.rs`
- `src-tauri/src/updates.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/accounts.rs` | key, connection, sample_account, insert, account |
| `src-tauri/src/backup.rs` | undo_path, temp, db_path, state, lock, ... |
| `src-tauri/src/builds.rs` | reports_a_missing_database, stream, num_ctx, serve, seen, ... |
| `src-tauri/src/categories.rs` | reports_a_missing_database, a_fresh_database_lists_the_starter_categories_in_order |
| `src-tauri/src/commands.rs` | app_info_fails_while_db_unavailable, app_info_maps_query_failure_to_database_error, picked_returns_the_given_error_for_a_non_file_url, picked_returns_the_chosen_path, picked_returns_none_on_cancel, ... |
| `src-tauri/src/csv_layouts.rs` | database_unavailable_is_reported |
| `src-tauri/src/imports.rs` | reports_a_missing_database |
| `src-tauri/src/nicknames.rs` | matches |
| `src-tauri/src/overlay.rs` | reports_a_missing_database |
| `src-tauri/src/release_notes.rs` | commands_need_an_open_database |
| `src-tauri/src/review.rs` | reports_a_missing_database |
| `src-tauri/src/security.rs` | new_password, setup_validates_before_touching_the_db, migration_creates_key_wraps_and_accounts, run, setup, ... |
| `src-tauri/src/spending.rs` | reports_a_missing_database |
| `src-tauri/src/startup.rs` | continue_startup_runs_only_after_a_failed_backup |
| `src-tauri/src/transactions.rs` | reports_a_missing_database |
| `src-tauri/src/types/backup.rs` | daily_warning, undo_path, picked_file, BackupState |
| `src-tauri/src/types/security.rs` | KeyringUnavailable, KeyringLocked, KeyMissing, key, Session, ... |
| `src-tauri/src/updates.rs` | commands_need_an_open_database, request |

## Entry Points

- `src-tauri/src/security.rs::status_reports_each_lock_reason_and_reads_the_keyring`
- `src-tauri/src/security.rs::unlock_checks_the_password_and_restores_the_keyring_item`
- `src-tauri/src/security.rs::recover_uses_up_a_code_and_replaces_the_password`
- `src-tauri/src/security.rs::every_command_reports_a_missing_database`
- `src-tauri/src/security.rs::reset_also_erases_imports_and_their_raw_rows`

## Connected Communities

- **src-tauri/src +1 dirs · Category** (9 cross-edges)
- **src-tauri/src +1 dirs · complete_setup** (7 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (4 cross-edges)
- **src-tauri/src +1 dirs · json** (4 cross-edges)
- **src-tauri/src +1 dirs · decrypt** (4 cross-edges)
- **src-tauri/src +1 dirs · run · commands · lib** (3 cross-edges)
- **src-tauri/src +1 dirs · run · backup** (3 cross-edges)
- **src-tauri/src +1 dirs · fixture** (2 cross-edges)
- **src-tauri/src +1 dirs · run · categories** (2 cross-edges)
- **src-tauri/src +1 dirs · exec** (2 cross-edges)
- **src-tauri/src +1 dirs · insert** (2 cross-edges)
- **src-tauri/src +1 dirs · reveal** (2 cross-edges)
- **src-tauri/src +1 dirs · parse** (2 cross-edges)
- **src-tauri/src · answer** (1 cross-edges)
- **src-tauri/src +1 dirs · load_app_info** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-58")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · matches", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/security.rs::status_reports_each_lock_reason_and_reads_the_keyring"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
