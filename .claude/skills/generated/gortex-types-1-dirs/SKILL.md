---
name: gortex-types-1-dirs
description: "Work in the types +1 dirs area — 245 symbols across 22 files (65% cohesion)"
---

# types +1 dirs

245 symbols | 22 files | 65% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/accounts.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/crypto.rs`
- `src-tauri/src/csv_import.rs`
- `src-tauri/src/csv_layouts.rs`
- `src-tauri/src/money.rs`
- `src-tauri/src/nicknames.rs`
- `src-tauri/src/overlay.rs`
- `src-tauri/src/types/accounts.rs`
- `src-tauri/src/types/backup.rs`
- `src-tauri/src/types/categories.rs`
- `src-tauri/src/types/categorize.rs`
- `src-tauri/src/types/imports.rs`
- `src-tauri/src/types/jobs.rs`
- `src-tauri/src/types/money.rs`
- `src-tauri/src/types/nicknames.rs`
- `src-tauri/src/types/ollama.rs`
- `src-tauri/src/types/security.rs`
- `src-tauri/src/types/spending.rs`
- `src-tauri/src/types/startup.rs`
- `src-tauri/src/types/transactions.rs`
- `src-tauri/src/types/updates.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/accounts.rs` | field, value, max, digits, min |
| `src-tauri/src/commands.rs` | request, request, state, complete_setup, state, ... |
| `src-tauri/src/crypto.rs` | params, params |
| `src-tauri/src/csv_import.rs` | dates_follow_each_format_and_must_be_real, rows, format, format, iso_date, ... |
| `src-tauri/src/csv_layouts.rs` | request |
| `src-tauri/src/money.rs` | csv_amounts_parse_to_cents_without_floats, text, ofx_amounts_parse_to_cents_without_floats, parse_amount, style |
| `src-tauri/src/nicknames.rs` | rule |
| `src-tauri/src/overlay.rs` | request, request |
| `src-tauri/src/types/accounts.rs` | TS, Deserialize, Serialize, RevealAccountNumbersRequest, account_id, ... |
| `src-tauri/src/types/backup.rs` | PartialEq, Clone, RestoreBackupRequest, source, Copy, ... |
| `src-tauri/src/types/categories.rs` | category_id, DeleteCategoryRequest, id, Model, SetTransactionCategoryRequest, ... |
| `src-tauri/src/types/categorize.rs` | scope, MarkReviewedRequest, transaction_ids, StartCategorizeRequest |
| `src-tauri/src/types/imports.rs` | rows, UpdateCsvLayoutRequest, layout_id, ParsedStatement, csv_import_types_match_contract_json, ... |
| `src-tauri/src/types/jobs.rs` | couldnt_categorize, RunSummary, done, not_reached, label, ... |
| `src-tauri/src/types/money.rs` | AmountStyle, Ofx, Csv, NotWholeCents, NotAnAmount, ... |
| `src-tauri/src/types/nicknames.rs` | MatchField, match_count, nickname_id, NicknameRule, mode, ... |
| `src-tauri/src/types/ollama.rs` | InstalledModel, note, SetOllamaPortRequest, SetExamplesPerCategoryRequest, name, ... |
| `src-tauri/src/types/security.rs` | t, master_password, master_password, UnlockRequest, recovery_codes, ... |
| `src-tauri/src/types/spending.rs` | count, from, kind, CategorySpending, income_cents, ... |
| `src-tauri/src/types/startup.rs` | without_backup, ContinueStartupRequest |
| `src-tauri/src/types/transactions.rs` | nickname, reviewed, uncategorized, transaction_types_match_contract_json, Amount, ... |
| `src-tauri/src/types/updates.rs` | ReleaseNote, lines, url, date, result, ... |

## Entry Points

- `src-tauri/src/types/imports.rs::csv_import_types_match_contract_json`

## Connected Communities

- **src-tauri/src +1 dirs · new** (7 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (5 cross-edges)
- **src-tauri/src +1 dirs · parse** (2 cross-edges)
- **src-tauri/src +1 dirs · run · commands · lib** (1 cross-edges)
- **src-tauri/src +1 dirs · insert** (1 cross-edges)
- **src-tauri/src · rejects_invalid_queries** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-64")
explore(operation:"context", task:"understand types +1 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/types/imports.rs::csv_import_types_match_contract_json"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
