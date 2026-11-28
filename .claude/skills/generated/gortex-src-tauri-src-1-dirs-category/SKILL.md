---
name: gortex-src-tauri-src-1-dirs-category
description: "Work in the src-tauri/src +1 dirs · Category area — 93 symbols across 6 files (61% cohesion)"
---

# src-tauri/src +1 dirs · Category

93 symbols | 6 files | 61% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/categories.rs`
- `src-tauri/src/categorize.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/transactions.rs`
- `src-tauri/src/types/categories.rs`
- `src-tauri/src/types/error.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/categories.rs` | count, state, delete_refuses_a_bad_replacement_or_unknown_id_and_changes_nothing, state, drop, ... |
| `src-tauri/src/categorize.rs` | scope, request |
| `src-tauri/src/commands.rs` | reorder_categories, update_category, state, request, add_category, ... |
| `src-tauri/src/transactions.rs` | query |
| `src-tauri/src/types/categories.rs` | sort_order, kind, description, Category, id, ... |
| `src-tauri/src/types/error.rs` | error, from |

## Entry Points

- `src-tauri/src/categories.rs::edits_are_refused_while_categorizing`

## Connected Communities

- **src-tauri/src +1 dirs · JobKind** (6 cross-edges)
- **src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…** (6 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (5 cross-edges)
- **src-tauri/src +1 dirs · run · backup** (4 cross-edges)
- **src-tauri/src +1 dirs · exec** (2 cross-edges)
- **src-tauri/src +1 dirs · insert** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-33")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · Category", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/categories.rs::edits_are_refused_while_categorizing"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
