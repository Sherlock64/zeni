---
name: gortex-src-tauri-src-1-dirs-fixture-sequence-imports-dedupe
description: "Work in the src-tauri/src +1 dirs · fixture_sequence_imports_dedupe… area — 80 symbols across 4 files (72% cohesion)"
---

# src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…

80 symbols | 4 files | 72% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/commands.rs`
- `src-tauri/src/import_acceptance_tests.rs`
- `src-tauri/src/security.rs`
- `src-tauri/src/types/imports.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/commands.rs` | commit_import, request, state |
| `src-tauri/src/import_acceptance_tests.rs` | name, step, csv_counts, import_error, step_at, ... |
| `src-tauri/src/security.rs` | state, pool |
| `src-tauri/src/types/imports.rs` | ImportSummary, balance_check, import_id, duplicates, not_posted, ... |

## Entry Points

- `src-tauri/src/import_acceptance_tests.rs::fixture_sequence_imports_dedupes_checks_balances_and_reverts`
- `src-tauri/src/import_acceptance_tests.rs::csv_overlapping_ofx_is_reviewed_before_anything_is_stored`
- `src-tauri/src/import_acceptance_tests.rs::csv_fixtures_follow_the_ofx_steps`
- `src-tauri/src/import_acceptance_tests.rs::unknown_csv_header_needs_a_mapping_once`
- `src-tauri/src/import_acceptance_tests.rs::editing_and_deleting_a_layout_keeps_imported_data`

## Connected Communities

- **src-tauri/src +1 dirs · matches** (7 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (6 cross-edges)
- **src-tauri/src +1 dirs · new** (4 cross-edges)
- **src-tauri/src +1 dirs · Category** (3 cross-edges)
- **src-tauri/src +1 dirs · get** (3 cross-edges)
- **src-tauri/src +1 dirs · exec** (2 cross-edges)
- **src-tauri/src +1 dirs · import_path** (2 cross-edges)
- **src-tauri/src +1 dirs · parse** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-42")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/import_acceptance_tests.rs::fixture_sequence_imports_dedupes_checks_balances_and_reverts"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
