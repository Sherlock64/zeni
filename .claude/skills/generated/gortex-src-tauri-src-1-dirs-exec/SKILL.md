---
name: gortex-src-tauri-src-1-dirs-exec
description: "Work in the src-tauri/src +1 dirs · exec area — 133 symbols across 7 files (74% cohesion)"
---

# src-tauri/src +1 dirs · exec

133 symbols | 7 files | 74% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/builds.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/db.rs`
- `src-tauri/src/startup.rs`
- `src-tauri/src/types/ollama.rs`
- `src-tauri/src/types/startup.rs`
- `src-tauri/src/types/state.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/builds.rs` | body, gone, fixture, Requests, create_status, ... |
| `src-tauri/src/commands.rs` | activate_build, build_preview, state, state, app_info_reports_db_and_migrations, ... |
| `src-tauri/src/db.rs` | path, open_unmigrated_creates_a_private_db_that_migrate_then_fills, open_tightens_existing_db_without_truncating, applied_migrations, pool, ... |
| `src-tauri/src/startup.rs` | blocked_by_newer_data, pool, pool, app, path, ... |
| `src-tauri/src/types/ollama.rs` | total, fit, BuildRequest, BuildPreview, window_tokens, ... |
| `src-tauri/src/types/startup.rs` | 0, Blocked, 0, StartupProblem, Failed |
| `src-tauri/src/types/state.rs` | pool, path, Database |

## Entry Points

- `src-tauri/src/db.rs::csv_migration_keeps_v3_rows_and_constraints`
- `src-tauri/src/db.rs::categories_migration_seeds_and_derives_the_effective_category`
- `src-tauri/src/builds.rs::build_sends_create_and_stores_what_it_sent_after_success`
- `src-tauri/src/db.rs::nickname_tables_enforce_their_constraints_and_cascades`
- `src-tauri/src/builds.rs::one_build_is_active_and_a_category_change_marks_it_out_of_date`

## Connected Communities

- **src-tauri/src +1 dirs · fixture** (19 cross-edges)
- **src-tauri/src +1 dirs · Category** (19 cross-edges)
- **src-tauri/src +1 dirs · json** (16 cross-edges)
- **src-tauri/src +1 dirs · run · backup** (9 cross-edges)
- **src-tauri/src +1 dirs · matches** (7 cross-edges)
- **src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…** (4 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (3 cross-edges)
- **src-tauri/src +1 dirs · JobKind** (2 cross-edges)
- **src-tauri/src · delete** (2 cross-edges)
- **src-tauri/src +1 dirs · insert** (2 cross-edges)
- **src-tauri/src +1 dirs · load_app_info** (1 cross-edges)
- **src-tauri/src +1 dirs · ModelBuild** (1 cross-edges)
- **src-tauri/src +1 dirs · outcome** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-41")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · exec", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/db.rs::csv_migration_keeps_v3_rows_and_constraints"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
