---
name: gortex-src-tauri-src-1-dirs-run-backup
description: "Work in the src-tauri/src +1 dirs · run · backup area — 263 symbols across 9 files (74% cohesion)"
---

# src-tauri/src +1 dirs · run · backup

263 symbols | 9 files | 74% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/backup.rs`
- `src-tauri/src/categories.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/csv_import.rs`
- `src-tauri/src/db.rs`
- `src-tauri/src/imports.rs`
- `src-tauri/src/security.rs`
- `src-tauri/src/types/backup.rs`
- `src-tauri/src/types/error.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/backup.rs` | setup, prune, pick, state, folder, ... |
| `src-tauri/src/categories.rs` | result, id, name, not_found, validate, ... |
| `src-tauri/src/commands.rs` | state, request, backup_settings, state, state, ... |
| `src-tauri/src/csv_import.rs` | no_header |
| `src-tauri/src/db.rs` | set_meta, state, key, pool, value, ... |
| `src-tauri/src/imports.rs` | imports_schema_protects_raw_rows |
| `src-tauri/src/security.rs` | wrong_password |
| `src-tauri/src/types/backup.rs` | BackupKind, Other, folder, file_name, created_at, ... |
| `src-tauri/src/types/error.rs` | Validation, InvalidRecoveryCode, 0, Busy, Ollama, ... |

## Entry Points

- `src-tauri/src/backup.rs::data_commands_need_an_unlocked_database`
- `src-tauri/src/backup.rs::restore_rejects_damaged_foreign_and_newer_files_and_changes_nothing`
- `src-tauri/src/backup.rs::restore_and_undo_failures_say_what_happened_to_the_data`
- `src-tauri/src/backup.rs::restore_replaces_the_data_keeps_a_safety_copy_and_undo_puts_it_back`
- `src-tauri/src/imports.rs::imports_schema_protects_raw_rows`

## Connected Communities

- **src-tauri/src +1 dirs · matches** (31 cross-edges)
- **src-tauri/src +1 dirs · Category** (15 cross-edges)
- **src-tauri/src +1 dirs · exec** (11 cross-edges)
- **src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…** (9 cross-edges)
- **src-tauri/src +1 dirs · JobKind** (3 cross-edges)
- **src-tauri/src +1 dirs · fixture** (3 cross-edges)
- **src-tauri/src +1 dirs · insert** (3 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (3 cross-edges)
- **src-tauri/src +1 dirs · parse** (2 cross-edges)
- **src-tauri/src +1 dirs · json** (1 cross-edges)
- **src-tauri/src +1 dirs · complete_setup** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-31")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · run · backup", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/backup.rs::data_commands_need_an_unlocked_database"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
