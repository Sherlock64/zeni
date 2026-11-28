---
name: gortex-src-tauri-src-1-dirs-fixture
description: "Work in the src-tauri/src +1 dirs · fixture area — 156 symbols across 6 files (78% cohesion)"
---

# src-tauri/src +1 dirs · fixture

156 symbols | 6 files | 78% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/backup.rs`
- `src-tauri/src/builds.rs`
- `src-tauri/src/categorize.rs`
- `src-tauri/src/jobs.rs`
- `src-tauri/src/types/categorize.rs`
- `src-tauri/src/types/jobs.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/backup.rs` | pool |
| `src-tauri/src/builds.rs` | wait_until_idle |
| `src-tauri/src/categorize.rs` | pool, port, closed_port, store, categories, ... |
| `src-tauri/src/jobs.rs` | total, done, progress |
| `src-tauri/src/types/categorize.rs` | OllamaCategorizer, description, memo, name, id, ... |
| `src-tauri/src/types/jobs.rs` | error, label, JobOutcome, JobStatus, summary, ... |

## Entry Points

- `src-tauri/src/categorize.rs::start_needs_a_model_a_running_ollama_and_no_other_job`
- `src-tauri/src/categorize.rs::a_run_uses_the_active_build_else_the_base_model`
- `src-tauri/src/categorize.rs::after_import_returns_a_notice_when_the_run_cant_start`

## Connected Communities

- **src-tauri/src +1 dirs · matches** (11 cross-edges)
- **src-tauri/src +1 dirs · json** (8 cross-edges)
- **src-tauri/src +1 dirs · JobKind** (8 cross-edges)
- **src-tauri/src +1 dirs · exec** (7 cross-edges)
- **src-tauri/src +1 dirs · Category** (5 cross-edges)
- **src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…** (4 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (3 cross-edges)
- **src-tauri/src · answer** (2 cross-edges)
- **src-tauri/src +1 dirs · run · backup** (2 cross-edges)
- **src-tauri/src +1 dirs · parse** (1 cross-edges)
- **src-tauri/src +1 dirs · new** (1 cross-edges)
- **src-tauri/src · set** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-34")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · fixture", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/categorize.rs::start_needs_a_model_a_running_ollama_and_no_other_job"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
