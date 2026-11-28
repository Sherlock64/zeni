---
name: gortex-src-tauri-src-1-dirs-new
description: "Work in the src-tauri/src +1 dirs · new area — 99 symbols across 6 files (80% cohesion)"
---

# src-tauri/src +1 dirs · new

99 symbols | 6 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/commands.rs`
- `src-tauri/src/csv_import.rs`
- `src-tauri/src/imports.rs`
- `src-tauri/src/ofx.rs`
- `src-tauri/src/types/imports.rs`
- `src-tauri/src/types/money.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/commands.rs` | state, request, revert_import |
| `src-tauri/src/csv_import.rs` | rows, balance_check, running_balance_oldest_first_passes, running_balance_single_row_passes_and_unmapped_or_empty_is_not_checked, running_balance_newest_first_passes_and_ignores_pending_rows, ... |
| `src-tauri/src/imports.rs` | state, list, statement, check_balance, revert_removes_exactly_one_import_and_its_rows, ... |
| `src-tauri/src/ofx.rs` | parses_sgml_with_unclosed_leaves, statement, sum, parses_every_fixture |
| `src-tauri/src/types/imports.rs` | posted_date, BalanceCheck, import_types_match_contract_json, bank_category, running_balance_cents, ... |
| `src-tauri/src/types/money.rs` | Ord, Cents, f, checked_sub, amounts, ... |

## Entry Points

- `src-tauri/src/imports.rs::nickname_matches_follow_commit_and_revert`
- `src-tauri/src/imports.rs::suspects_follow_the_cross_format_rule`
- `src-tauri/src/imports.rs::balance_check_compares_with_the_prior_ledger_balance`
- `src-tauri/src/imports.rs::revert_removes_exactly_one_import_and_its_rows`
- `src-tauri/src/ofx.rs::parses_every_fixture`

## Connected Communities

- **src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…** (10 cross-edges)
- **src-tauri/src +1 dirs · Category** (5 cross-edges)
- **src-tauri/src +1 dirs · import_path** (4 cross-edges)
- **src-tauri/src +1 dirs · parse** (4 cross-edges)
- **src-tauri/src +1 dirs · matches** (3 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (3 cross-edges)
- **src-tauri/src +1 dirs · fixture** (2 cross-edges)
- **src-tauri/src +1 dirs · run · backup** (2 cross-edges)
- **src-tauri/src +1 dirs · exec** (2 cross-edges)
- **src-tauri/src · parse** (2 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-69")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · new", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/imports.rs::nickname_matches_follow_commit_and_revert"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
