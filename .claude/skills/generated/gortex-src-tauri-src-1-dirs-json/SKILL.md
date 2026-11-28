---
name: gortex-src-tauri-src-1-dirs-json
description: "Work in the src-tauri/src +1 dirs · json area — 162 symbols across 5 files (80% cohesion)"
---

# src-tauri/src +1 dirs · json

162 symbols | 5 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/builds.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/ollama.rs`
- `src-tauri/src/types/jobs.rs`
- `src-tauri/src/types/ollama.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/builds.rs` | prepare, pool, build_plan, pool, examples, ... |
| `src-tauri/src/commands.rs` | request, state, request, request, set_allow_over_window, ... |
| `src-tauri/src/ollama.rs` | load_settings, state, path, path, ctx, ... |
| `src-tauri/src/types/jobs.rs` | JobCtx, cancel, jobs |
| `src-tauri/src/types/ollama.rs` | OllamaSettings, Ollama, fit, base, name, ... |

## Entry Points

- `src-tauri/src/ollama.rs::a_download_reports_summed_bytes_refuses_a_second_job_and_stops_on_cancel`

## Connected Communities

- **src-tauri/src +1 dirs · fixture_sequence_imports_dedupe…** (15 cross-edges)
- **src-tauri/src +1 dirs · run · backup** (12 cross-edges)
- **src-tauri/src +1 dirs · matches** (12 cross-edges)
- **src-tauri/src +1 dirs · fixture** (7 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (7 cross-edges)
- **src-tauri/src +1 dirs · Category** (6 cross-edges)
- **src-tauri/src +1 dirs · JobKind** (5 cross-edges)
- **src-tauri/src +1 dirs · parse** (4 cross-edges)
- **src-tauri/src +1 dirs · get** (3 cross-edges)
- **src-tauri/src · fit** (2 cross-edges)
- **src-tauri/src +1 dirs · exec** (2 cross-edges)
- **src-tauri/src +1 dirs · insert** (1 cross-edges)
- **src-tauri/src +2 dirs** (1 cross-edges)
- **src-tauri/src · set** (1 cross-edges)
- **src-tauri/src · answer** (1 cross-edges)
- **src-tauri/src +1 dirs · run · commands · lib** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-50")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · json", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/ollama.rs::a_download_reports_summed_bytes_refuses_a_second_job_and_stops_on_cancel"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
