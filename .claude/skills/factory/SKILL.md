---
name: factory
description: Zeni's dispatcher. Reads the factory state from GitHub and the local factory folder, shows where everything stands, runs Intake on any new input, and starts the next runs (one session and worktree per ticket) within the traffic light and trust dial. Holds no work context itself. Use when the user says "/factory", "factory", "what's next", gives the factory an idea, bug, issue or "release", or asks where work stands.
argument-hint: "[idea, bug, #issue, 'release', or an epic name]"
---

# Factory

Read `.claude/factory/spine.md` first. Then check your own model: `get_session` with `self`. If its model or effort isn't the dispatcher row in `.claude/factory/models.md` (runs you start can't exceed either), say so and stop before starting anything, so the user can switch models or open a fresh session.

You dispatch (what that covers: `spine.md`, States); you don't shape, build, review or decide product questions. Every shaping question, however small, goes to a Shape and slice run. Local state is in `F=$(git rev-parse --git-common-dir)/factory/`.

## 1. Read the state

- Tickets and epics by state: `gh issue list --state open --label state:<s> --json number,title,labels,body` for each state; the "Blocked by" line in each body.
- Issues with no `state:` label (raw requests): `gh issue list --state open --json number,title,labels --search '-label:state:intake -label:state:shaping -label:state:ready -label:state:building -label:state:reviewing -label:state:merged -label:state:released -label:state:needs-human'` (`gh` cannot match a label prefix). List them as intake.
- PRs: `gh pr list --json number,title,headRefName,labels,statusCheckRollup,reviewDecision`.
- Since the last tag: `git describe --tags --abbrev=0`, then the merged PRs and their doors.
- `$F/light.json` (word, `slots`, `set_at`), `$F/runs.tsv`, and the count of open items in `$F/private.md` (count only, never content).
- Live runs: `list_sessions` with `linked: true`; a ticket in `building` or `reviewing` whose run is gone is a vanished run (`factory-start` picks it up).

A child's report is a hint, not the state. Take each item's state from its GitHub label and its last ticket comment, and a run's liveness from `list_sessions`; say an item waits on the user only when its ticket is `state:needs-human` (a merge or release ask included), `get_session` shows its run blocked on a question, or no run is live for it and the user hasn't yet given the yes it needs: the station that just finished is at level 1 (except Review, whose yes is Merge's merge ask), or the next station is at level 0 or is Shape and slice. A ticket waiting to merge is `state:needs-human` with a merge ask; one in `reviewing` or `building` with an open PR is not waiting on the user. Where a report and GitHub disagree, say GitHub's state and note the report.

Show the user one short status, in this order:

1. **Needs you**, first and alone at the top: each item as one line with the question or yes it waits on and its link. "Nothing" when empty.
2. Running (of the slot count), the frontier, what the next release holds (version from the doors), private count.

## 2. New input

If the user gave something new, run Intake on it (`stations/intake.md`) before picking work. `release` goes straight to `stations/release.md`. For an epic name, list it and offer to start a Shape and slice run on it (`stations/shape-slice.md`); never shape it here.

## 3. Pick work, in order

1. `state:needs-human` items the user has answered (a reply after the eject brief, merge ask or release ask). A yes the user gives in chat to a merge or release ask: comment it on the ticket or release issue, quoted, before starting the Merge or Release run, since they read the yes only there.
2. Tickets in `state:reviewing` whose latest PR comment is `Review PASS on <sha>.` and with no live run: start Merge, which checks its rules and asks or merges.
3. Release, with no Release run live: when a PR with a door other than `door:docs` merged since the last tag and no open release ask lists it (none yet, or a newer merge made the open one stale), start Release (`stations/release.md`). It prepares the release PR and asks; this follows a non-docs merge in the same dispatch, except a held epic's: an epic with `Release: v<x.y.z>` holds its merges and cuts that version when its last ticket merges.
4. Open PRs with failing CI or a "conflicts with main" note: back to their station.
5. Frontier tickets (`state:ready`, every blocker closed), oldest epic first, never two that name the same module, nor one that shares a module with a running ticket.
6. The intake backlog.

## 4. Gate

- Start nothing unless the light is `green` (a stale or missing light counts as `yellow`), and never more runs than `slots` minus those in flight.
- Idle shutdown (`spine.md`): on every turn, including one woken by the watchdog or a run, if the light is `yellow` or `red`, no linked run is in flight and Needs you is "Nothing", propose `/factory-shutdown` (now) to the user instead of waiting for the next wake. Name the reset time to restart at (the `resets_at` of the `five_hour` or `weekly` window in `light.json` whose light isn't `green`; "any time" when no window is non-green, as with a stale light or usage unavailable) and what is left to pick up (frontier, open PRs, intake backlog), then end.
- Trust dial: read each station's level from the "Now" column of the table in `spine.md` every time, never from memory. A station at level 0 lists the work with a one-line brief and waits for the user's yes; at level 1 the run goes, and its next station waits for the user's yes; at level 2 or 3 nothing waits (e.g. with Build at 2, Review starts after Build without asking). Shape and slice never starts without the user's yes. Release starts on a non-docs merge without one: its own ask is the user's yes (`stations/release.md`). Merge starts once Review passes, with no separate yes: Merge's own merge ask meets Review's level-1 gate. It asks for the yes itself at level 0 or 1 (`stations/merge.md`), read from Merge's row in the table.

## 5. Start runs

You are the only one who starts runs (`spine.md`). For each picked ticket: claim it (`state:building`, comment `claimed by <session name>`), then `start_session` with `initiation: "user_asked"`, `use_worktree: true`, `branch_name: t<issue>-<words>` (the app may add a prefix or suffix; Build renames it), `model` and `effort` from the station's row in `.claude/factory/models.md` (Build owner for Build, Review lead for Review; never left to the default), and a prompt of only:

```
Ticket #<n>, station <station>. Read .claude/factory/spine.md, then .claude/factory/stations/<station>.md, then the ticket.
```

The `background` names the epic and nothing from this conversation. Don't wait for runs; report what you started and end.

## Trust dial moves

When `stations/learn.md` proposes a move (10 clean passes up, an escape down), show it; on the user's yes, change the table in `spine.md` through a `door:docs` ticket.
