---
name: factory-digest
description: Write one digest of the current (or last) Zeni factory run - what shipped, what waits on the user, how the factory did, repeated lessons merged, and at most three proposed changes - as a local HTML page. Use when the user says "/factory-digest", "digest", or asks how the factory run went.
---

# Factory digest

Local state: `F=$(git rev-parse --git-common-dir)/factory/`. The factory run starts at `started_at` in `$F/run.json`.

## Gather, since `started_at`

- Shipped: PRs merged (`gh pr list --state merged --search "merged:>=<date>"`) with doors, and any releases cut.
- Waiting on the user: `state:needs-human` tickets with their eject briefs, PRs at a trust gate.
- How it did: rows of `$F/runs.tsv` (runs per station, outcomes, ejects, sent back), escapes found.
- Cost: `python3 -I .claude/factory/tools/tally.py <session.jsonl>` on every session of the factory run (dispatcher, watchdog, each run; the session id is in its `runs.tsv` row), targeted reads only. Its `total.by_model` gives exact tokens, weighted units and API dollars per model (from each request's `message.model`; prices from the Prices table in `.claude/factory/models.md`). Never estimate a model's share.
- Lessons: the retros in `$F/retros/` written since `started_at`, if any (at shutdown Learn runs after the digest, so it reads this page rather than the reverse). Merge points that repeat; keep the evidence.

## Write

One self-contained HTML page at `$F/digests/<YYYY-MM-DD>-<run id>.html`: no external scripts or fonts, readable at 800px, dark and light. Sections: Summary (three lines), Shipped, Needs you, How the factory did (a table per station), Cost (API dollars and weighted units per model, per role (station) and per merged ticket, summed from the tally's `by_model`; models it lists as `unpriced` named with tokens only), Lessons, Proposed changes (at most three, each preferring a check over more text, with evidence). No secrets, keys, account numbers or recovery codes, even fake ones; private items as a count only.

## Then

Give the user the path and the proposed changes. At shutdown, Learn runs next and files them (they count toward its three). Run on its own, file each change as a request (`state:intake`) on the user's yes.
