---
name: gortex-src-tauri-src-1-dirs-run-commands-db
description: "Work in the src-tauri/src +1 dirs · run · commands · db area — 198 symbols across 6 files (82% cohesion)"
---

# src-tauri/src +1 dirs · run · commands · db

198 symbols | 6 files | 82% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/commands.rs`
- `src-tauri/src/db.rs`
- `src-tauri/src/import_acceptance_tests.rs`
- `src-tauri/src/nicknames.rs`
- `src-tauri/src/ollama.rs`
- `src-tauri/src/types/nicknames.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/commands.rs` | save_nickname_rule, update_nickname, set_nickname_stale_days, request, state, ... |
| `src-tauri/src/db.rs` | Effective |
| `src-tauri/src/import_acceptance_tests.rs` | commit, skip_rows |
| `src-tauri/src/nicknames.rs` | modes_on_memo_and_null_memo_never_matches, save_rule, equal_length_ties_go_to_the_older_rule, by_name, future, ... |
| `src-tauri/src/ollama.rs` | check, response |
| `src-tauri/src/types/nicknames.rs` | DeleteNicknameRequest, last_matched, enabled, default_category_id, Regex, ... |

## Entry Points

- `src-tauri/src/nicknames.rs::nickname_default_category_oracle`
- `src-tauri/src/nicknames.rs::pattern_validation`
- `src-tauri/src/nicknames.rs::commands_fail_while_the_database_is_unavailable`
- `src-tauri/src/nicknames.rs::stale_boundary_never_matched_exempt_and_setting`
- `src-tauri/src/nicknames.rs::rule_update_and_delete`

## Connected Communities

- **src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…** (20 cross-edges)
- **src-tauri/src +1 dirs · Category** (17 cross-edges)
- **src-tauri/src +1 dirs · fixture** (6 cross-edges)
- **src-tauri/src +1 dirs · matches** (4 cross-edges)
- **src-tauri/src +1 dirs · insert** (4 cross-edges)
- **src-tauri/src +1 dirs · exec** (2 cross-edges)
- **src-tauri/src +1 dirs · run · backup** (1 cross-edges)
- **src-tauri/src +1 dirs · json** (1 cross-edges)
- **src-tauri/src +1 dirs · new** (1 cross-edges)
- **src-tauri/src +1 dirs · parse** (1 cross-edges)
- **src-tauri/src +2 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-47")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · run · commands · db", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/nicknames.rs::nickname_default_category_oracle"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
