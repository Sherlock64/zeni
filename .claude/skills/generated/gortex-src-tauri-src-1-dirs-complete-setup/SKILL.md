---
name: gortex-src-tauri-src-1-dirs-complete-setup
description: "Work in the src-tauri/src +1 dirs · complete_setup area — 87 symbols across 4 files (71% cohesion)"
---

# src-tauri/src +1 dirs · complete_setup

87 symbols | 4 files | 71% cohesion

## When to Use

Use this skill when working on files in:
- `src-tauri/src/commands.rs`
- `src-tauri/src/keyring.rs`
- `src-tauri/src/security.rs`
- `src-tauri/src/types/security.rs`

## Key Files

| File | Symbols |
|------|---------|
| `src-tauri/src/commands.rs` | request, reset_security, regenerate_recovery_codes, state, state |
| `src-tauri/src/keyring.rs` | Keyring, SecretService |
| `src-tauri/src/security.rs` | keyring, key, validate_new_password, load, unlock_first, ... |
| `src-tauri/src/types/security.rs` | default_owner, SecurityStatus, Unlocked, keyring_saved, Locked, ... |

## Connected Communities

- **src-tauri/src +1 dirs · matches** (11 cross-edges)
- **src-tauri/src +1 dirs · decrypt** (8 cross-edges)
- **src-tauri/src +1 dirs · Category** (5 cross-edges)
- **src-tauri/src +1 dirs · run · commands · db** (4 cross-edges)
- **src-tauri/src +1 dirs · get** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-67")
explore(operation:"context", task:"understand src-tauri/src +1 dirs · complete_setup", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
