---
name: gortex-factory-board-2-dirs
description: "Work in the factory-board +2 dirs area — 109 symbols across 15 files (89% cohesion)"
---

# factory-board +2 dirs

109 symbols | 15 files | 89% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `tools/factory-board/collect.check.js`
- `tools/factory-board/collect.js`
- `tools/factory-board/directions/proto.js`
- `tools/factory-board/light.check.js`
- `tools/factory-board/light.js`
- `tools/factory-board/page.check.js`
- `tools/factory-board/page.js`
- `tools/factory-board/paths.js`
- `tools/factory-board/runs.check.js`
- `tools/factory-board/runs.js`
- `tools/factory-board/server.check.js`
- `tools/factory-board/server.js`
- `tools/factory-board/state.check.js`
- `tools/factory-board/state.js`

## Key Files

| File | Symbols |
|------|---------|
| `` | toLowerCase, trim, parse, values, padStart, ... |
| `tools/factory-board/collect.check.js` | fold, issue, card, pr, labels |
| `tools/factory-board/collect.js` | toDoors, all, toBoard, stateOf, fetchGitHub, ... |
| `tools/factory-board/directions/proto.js` | byState, epicOf |
| `tools/factory-board/light.check.js` | iso, usage, at, slots, word, ... |
| `tools/factory-board/light.js` | worse, wakeSeconds, held, keep, arg, ... |
| `tools/factory-board/page.check.js` | vars, ratio, lum |
| `tools/factory-board/page.js` | clock, slotsLine, cells, safeHref, y, ... |
| `tools/factory-board/paths.js` | factoryDir, defaultEvents |
| `tools/factory-board/runs.check.js` | fold |
| `tools/factory-board/runs.js` | parseTrust, findTranscript, readRuns, read, defaultSpine, ... |
| `tools/factory-board/server.check.js` | start |
| `tools/factory-board/server.js` | collect, snap, broadcast, readNew |
| `tools/factory-board/state.check.js` | at, light, r, doors, fold, ... |
| `tools/factory-board/state.js` | page2, slotCount, bump, sumBy, rank, ... |

## Connected Communities

- **factory-board +1 dirs** (13 cross-edges)
- **factory-board · renderPage2** (6 cross-edges)
- **factory-board/directions +2 dirs** (3 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-180")
explore(operation:"context", task:"understand factory-board +2 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
