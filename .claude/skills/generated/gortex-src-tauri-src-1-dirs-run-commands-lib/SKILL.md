---
name: gortex-src-tauri-src-1-dirs-run-commands-lib
description: "Work in the src-tauri/src +1 dirs · run · commands · lib area — 123 symbols across 5 files (76% cohesion)"
---

# src-tauri/src +1 dirs · run · commands · lib

123 symbols | 5 files | 76% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/commands.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/src/types/state.rs`
- `src-tauri/src/types/updates.rs`
- `src-tauri/src/updates.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/commands.rs` | dismiss_update, state, state, state, state, ... |
| `src-tauri/src/lib.rs` | run, handle, spawn_ready_tasks |
| `src-tauri/src/types/state.rs` | AppState, backup, session, jobs, pending_import, ... |
| `src-tauri/src/types/updates.rs` | enabled, UpdateStatus, SetUpdateChecksRequest, checking, checks_enabled, ... |
| `src-tauri/src/updates.rs` | fake, Fake, check_now, state, request, ... |

## Entry Points

- `src-tauri/src/updates.rs::dismiss_hides_the_banner_until_the_next_day_launch_check`

## Connected Communities

- **src-tauri/src +1 dirs · outcome** (9 cross-edges)
- **src-tauri/src +1 dirs · matches** (7 cross-edges)
- **src-tauri/src +1 dirs · run · backup** (4 cross-edges)
- **src-tauri/src +1 dirs · fixture** (3 cross-edges)
- **src-tauri/src +1 dirs · run · categories** (2 cross-edges)
- **src-tauri/src +1 dirs · exec** (2 cross-edges)
- **src-tauri/src +1 dirs · Category** (2 cross-edges)
- **src-tauri/src +2 dirs** (2 cross-edges)
- **src-tauri/src +1 dirs · JobKind** (1 cross-edges)
- **src-tauri/src +1 dirs · parse** (1 cross-edges)
- **src-tauri/src +1 dirs · json** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-73")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · run · commands · lib", format:"gcx")
relations(operation:"usages", target:{symbol:"src-tauri/src/updates.rs::dismiss_hides_the_banner_until_the_next_day_launch_check"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
