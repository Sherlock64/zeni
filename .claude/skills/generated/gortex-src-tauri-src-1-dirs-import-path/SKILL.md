---
name: gortex-src-tauri-src-1-dirs-import-path
description: "Work in the src-tauri/src +1 dirs · import_path area — 81 symbols across 4 files (65% cohesion)"
---

# src-tauri/src +1 dirs · import_path

81 symbols | 4 files | 65% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/commands.rs`
- `src-tauri/src/import_acceptance_tests.rs`
- `src-tauri/src/imports.rs`
- `src-tauri/src/types/imports.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/commands.rs` | app, state, save_csv_layout, state, import_file, ... |
| `src-tauri/src/import_acceptance_tests.rs` | name, mapping, save |
| `src-tauri/src/imports.rs` | mapping, import_path_decodes_non_utf8_files_as_latin1, cancel_import, state, import_path, ... |
| `src-tauri/src/types/imports.rs` | file_name, PendingStep, csv_layout_id, Ofx, ImportFormat, ... |

## Entry Points

- `src-tauri/src/imports.rs::pending_steps_without_a_pending_import_are_not_found`

## Connected Communities

- **src-tauri/src +1 dirs · run · backup** (13 cross-edges)
- **src-tauri/src +1 dirs · matches** (7 cross-edges)
- **src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…** (7 cross-edges)
- **src-tauri/src +1 dirs · parse** (6 cross-edges)
- **src-tauri/src +1 dirs · new** (6 cross-edges)
- **src-tauri/src +1 dirs · Category** (5 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (4 cross-edges)
- **src-tauri/src +1 dirs · insert** (4 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-43")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · import_path", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/imports.rs::pending_steps_without_a_pending_import_are_not_found"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
