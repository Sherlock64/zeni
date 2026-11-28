---
name: gortex-src-tauri-src-1-dirs-parse
description: "Work in the src-tauri/src +1 dirs · parse area — 99 symbols across 5 files (80% cohesion)"
---

# src-tauri/src +1 dirs · parse

99 symbols | 5 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/commands.rs`
- `src-tauri/src/csv_import.rs`
- `src-tauri/src/import_acceptance_tests.rs`
- `src-tauri/src/types/imports.rs`
- `src-tauri/src/version.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/commands.rs` | request, state, preview_csv_mapping |
| `src-tauri/src/csv_import.rs` | T, next, only_posted_rows_import_and_others_are_counted_unparsed, line, signed_amount_errors_name_the_line, ... |
| `src-tauri/src/import_acceptance_tests.rs` | split_mapping |
| `src-tauri/src/types/imports.rs` | amount_cents, description, CsvPreviewRow, transaction_type, bank_category, ... |
| `src-tauri/src/version.rs` | app_version_parses, orders_as_tuples, text, parses_only_three_decimal_parts, parse |

## Entry Points

- `src-tauri/src/csv_import.rs::parses_every_csv_fixture_as_the_readme_says`

## Connected Communities

- **src-tauri/src · amount** (9 cross-edges)
- **src-tauri/src +1 dirs · new** (8 cross-edges)
- **src-tauri/src +1 dirs · get** (4 cross-edges)
- **types +1 dirs** (1 cross-edges)
- **src-tauri/src +1 dirs · matches** (1 cross-edges)
- **src-tauri/src +1 dirs · insert** (1 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-39")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · parse", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/csv_import.rs::parses_every_csv_fixture_as_the_readme_says"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
