---
name: gortex-pages-5-dirs
description: "Work in the pages +5 dirs area — 82 symbols across 16 files (75% cohesion)"
---

# pages +5 dirs

82 symbols | 16 files | 75% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `src/components/text-field.tsx`
- `src/components/text-size-card.tsx`
- `src/components/ui/card.tsx`
- `src/components/ui/input.tsx`
- `src/components/ui/sidebar.tsx`
- `src/hooks/use-security-status.ts`
- `src/hooks/use-text-size.ts`
- `src/pages/accounts.tsx`
- `src/pages/review.test.tsx`
- `src/pages/settings.test.tsx`
- `src/pages/settings.tsx`
- `src/pages/setup.test.tsx`
- `src/pages/setup.tsx`
- `src/pages/unlock.tsx`
- `src/types/ui.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | add, size, delete |
| `src/components/text-field.tsx` | describedBy, TextField, hint, id |
| `src/components/text-size-card.tsx` | id, size, TextSizeCard |
| `src/components/ui/card.tsx` | CardTitle, CardDescription, CardHeader, Card, CardContent |
| `src/components/ui/input.tsx` | Input |
| `src/components/ui/sidebar.tsx` | SidebarInput |
| `src/hooks/use-security-status.ts` | useSecurityStatus |
| `src/hooks/use-text-size.ts` | useTextSize |
| `src/pages/accounts.tsx` | numbers, toggle, SecretValue, AccountCard, reveal |
| `src/pages/review.test.tsx` | next, pending, frames, stubFrames |
| `src/pages/settings.test.tsx` | BackupCard, CsvLayoutsCard, OllamaCard, AboutCard |
| `src/pages/settings.tsx` | SettingsPage, security, value, codesLeft, settings, ... |
| `src/pages/setup.test.tsx` | client, invalidate, renderPage |
| `src/pages/setup.tsx` | SetupPage, setSubmitted, queryClient, codesHeading, submitted, ... |
| `src/pages/unlock.tsx` | switchTo, heading, canUndoRestore, setMode, next, ... |
| `src/types/ui.ts` | TextSize |

## Connected Communities

- **pages +3 dirs · focus** (3 cross-edges)
- **components +5 dirs** (1 cross-edges)
- **. +3 dirs** (1 cross-edges)
- **components +7 dirs · BackupCard** (1 cross-edges)
- **hooks · step** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-155")
explore(operation:"context", task:"understand pages +5 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
