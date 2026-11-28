---
name: gortex-pages-3-dirs-focus
description: "Work in the pages +3 dirs · focus area — 119 symbols across 15 files (84% cohesion)"
---

# pages +3 dirs · focus

119 symbols | 15 files | 84% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `src/components/app-shell.tsx`
- `src/components/page.tsx`
- `src/components/update-banner.tsx`
- `src/hooks/use-app-info.ts`
- `src/pages/accounts.tsx`
- `src/pages/categories.test.tsx`
- `src/pages/categories.tsx`
- `src/pages/nicknames.tsx`
- `src/pages/review.test.tsx`
- `src/pages/review.tsx`
- `src/pages/settings.tsx`
- `src/pages/setup.tsx`
- `src/pages/transactions.tsx`
- `src/pages/unlock.tsx`

## Key Files

| File | Symbols |
|------|---------|
| `` | keys, includes, querySelector |
| `src/components/app-shell.tsx` | state, AppShell, previousPathname, info, shownPathname, ... |
| `src/components/page.tsx` | headingId, Page |
| `src/components/update-banner.tsx` | status, dismiss.onSuccess |
| `src/hooks/use-app-info.ts` | useAppInfo |
| `src/pages/accounts.tsx` | retry, result |
| `src/pages/categories.test.tsx` | tick, handle, moveFirstDownByKeyboard, resolve, resolve, ... |
| `src/pages/categories.tsx` | retry, sensors, opener, result, doneEditing, ... |
| `src/pages/nicknames.tsx` | returnFocus, event, retry, result, menu |
| `src/pages/review.test.tsx` | renderPage, client, renderWithClient |
| `src/pages/review.tsx` | categories, setSelected, selectedIds, selected, drawn, ... |
| `src/pages/settings.tsx` | error, result, event, mutation.onError, submit, ... |
| `src/pages/setup.tsx` | found, event, submit |
| `src/pages/transactions.tsx` | returnFocus, event |
| `src/pages/unlock.tsx` | focus, event, error, event, submit, ... |

## Connected Communities

- **components +7 dirs · OllamaCard** (3 cross-edges)
- **components +7 dirs · BackupCard** (3 cross-edges)
- **pages +5 dirs** (1 cross-edges)
- **. +3 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-165")
explore(operation:"context", task:"understand pages +3 dirs · focus", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
