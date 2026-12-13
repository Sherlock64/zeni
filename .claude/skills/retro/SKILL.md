---
name: retro
description: Looks back on Zeni build runs (tickets, an epic, or a month) and publishes a private retro page with their cost by role, model and ticket, cost per merged PR against earlier runs, and what to change next. Use when the user says "/retro", or asks for a retrospective or what a run cost.
argument-hint: "<ticket numbers | epic number | month YYYY-MM>"
disable-model-invocation: true
model: sonnet
effort: medium
---

# /retro $ARGUMENTS

The private retro page is the product. Its data lives in `retros/`, which git ignores. Never commit a retro, its data or its numbers. Never put them in an issue or PR.

## 1. Window
- **Tickets:** from the earliest issue's `state:ready` (or its creation) to the last merge.
- **Epic:** its tickets, plus the shaping sessions since the epic was opened.
- **Month:** the calendar month, local time.

## 2. Cost
```bash
python3 -I .claude/skills/retro/scripts/retro.py --since <ISO> --until <ISO> [--tickets 12,13] --data retros/<name>.json
```
It reads every session transcript of this repo (worktrees included) in the window. It reports dollars at API prices by:
- session
- role (the slash command that started it)
- model
- ticket (from the `t<n>-` branch)
- subagent type

Per subagent role it counts:
- fresh starts
- resumes (later prompts to the same agent)
- cold restarts (a resume more than 5 minutes after that agent's previous entry, so its cache had likely expired)
- cache writes and reads

Per ticket it counts:
- later rounds (resumes of the implementer and test-writer). Transcripts don't say whether a red check, a missing commit, a test-code change or a finding caused one.
- the reviewer's no-progress stops (`gh` comments whose body starts `No progress:`)

A model without a price row is listed as unpriced. Add its row to `PRICES` in the script.

## 3. Flow
For each ticket, from GitHub, note:
- merged or not
- time between `state:ready` and the merge
- each `state:needs-human` stop and why (the issue comments)
- review rounds (count `Test for #<n>` commits)
- CI runs on the PR

## 4. Notes
Write `retros/<name>.notes.json`:
```json
{"title": "<the finding, as a sentence>", "kind": "<Tickets | Epic #n | Month>", "merged": 0, "rate": 0.34,
 "delta": "<$/PR change against the last run>", "finding": "<two or three sentences>",
 "worked": ["..."], "wrong": ["..."], "actions": ["..."],
 "baseline": [{"run": "<label>", "usd": 0, "merged": 0}]}
```
- `rate` is dollars per 1% of the 5-hour window. Keep 0.34 unless the user gives a newer one.
- `baseline`: the earlier rows from `retros/baselines.csv` (`run,usd,merged`), then this run. The file is missing → start it with this run.
- Each item is one line with its evidence.
- Actions name the skill, agent or script to change.
- Lead with the most expensive or most repeated problem.

## 5. Publish
```bash
python3 -I .claude/skills/retro/scripts/retro.py --since x --data retros/<name>.json --notes retros/<name>.notes.json --html retros/<name>.html
```
Publish `retros/<name>.html` as a private artifact. Append this run to `retros/baselines.csv`. Give the user the link and the finding in two lines. Offer to file the actions as issues. File nothing without their yes.

Run the self-test after changing the script: `.claude/skills/retro/scripts/retro.test.sh`.
