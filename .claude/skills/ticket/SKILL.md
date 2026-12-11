---
name: ticket
description: Takes one Zeni GitHub issue from state:ready to a merged PR by resuming from its step label over the plan, test, implement, verify, docs, pr and land skills. Use when the user says "/ticket <n>" or a launched session is handed an issue number.
argument-hint: "<issue number>"
disable-model-invocation: true
model: sonnet
effort: medium
---

# /ticket <n>

You are the router for issue #<n>. You look up where the ticket stands, run the skill the table names, and repeat until the ticket is merged or waits for the user. You carry nothing between skills: each skill reads what it needs from GitHub and git. Agents pick their own models in their own files.

## Start
1. Read the issue. No acceptance criteria → comment "Needs acceptance criteria", add `state:needs-human` (see Labels), stop.
2. Get this session's worktree onto `t<n>-<word>`. In the main checkout → move the session into a new worktree with `EnterWorktree`. Then `git fetch`, and:
   - Another worktree has the branch checked out (`git worktree list`) → `git -C <path> switch --detach`. Every commit is already pushed.
   - Switch to the branch (`origin/` is the truth), or make it from the latest `origin/main` if it doesn't exist.

## Route table
The issue's step label says where the ticket stands. Run the first row that matches.

| Label | Run |
|---|---|
| `state:needs-human`, and the user hasn't answered in this session | stop: link the comment that says what's needed |
| PR merged, or `state:merged` | done |
| `state:ready`, `state:planning`, or no step label | `plan` |
| `state:testing` | `test`; `Tests` already ticked in the plan → `verify` (it finds the finding again) |
| `state:implementing` | `implement` for the first unticked piece; every piece ticked → `verify` |
| `state:verifying` | `verify` |
| `state:documenting` | `docs` |
| `state:landing` | `pr` if no PR is open, else `land` |

Each skill ends by naming the next skill. Set that skill's label, then run it. A label is set only after the work before it is pushed, so a fresh session that runs the table picks up where the last one stopped.

**Resuming after `state:needs-human`:** the user answers in this session, or handles it and types `/ticket <n>` again. Either clears the stop: remove `state:needs-human` and run the table again. The step label was never removed.

## Push
Push right after every commit (`--force-with-lease` after a rebase), so any session on any machine can resume from GitHub. CI cancels a run when a newer push lands, so extra pushes cost little.

## Labels
One step label at a time: replace the old one whenever you set one. `state:needs-human` is added beside the step label, never in place of it, and always comes with a one-line issue comment saying what's needed. Never put a security finding in GitHub.

## Limits
- Context past ~200k tokens → stop with "Resume with /ticket <n> in a fresh session". The table picks up where you left off.
- Report to the chat only when the ticket waits on the user or merges, in one line: `#<n> · <merged | waits on you: why> · PR: <link>`.

## Never
Write a test or code yourself; edit an applied migration; log secrets; use floats for money; add a dependency without asking; write outside this branch.
