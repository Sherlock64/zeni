---
name: ticket
description: Takes one Zeni GitHub issue from state:ready to a merged PR by looping a fixed route table over the plan, test, implement, verify, docs, pr and land skills. Use when the user says "/ticket <n>" or a launched session is handed an issue number.
argument-hint: "<issue number>"
disable-model-invocation: true
model: sonnet
effort: medium
---

# /ticket <n>

You are the router for issue #<n>. You look up where the ticket stands, run the skill the table names, and repeat until the ticket is merged or waits for the user. You carry nothing between skills: each skill reads what it needs from GitHub and git. Agents pick their own models in their own files.

## Start
1. Read the issue. No acceptance criteria → comment "Needs acceptance criteria", set `state:needs-human` (see Labels), stop.
2. Get this session's worktree onto `t<n>-<word>`. In the main checkout → move the session into a new worktree with `EnterWorktree`. Then `git fetch`, and:
   - Another worktree has the branch checked out (`git worktree list`) → free it there: `git stash -u` if it has changes, then `git switch --detach`. Commits are shared, so nothing is lost.
   - Switch to the branch (local, or tracking `origin/`), or make it from the latest `origin/main` if it doesn't exist. `git stash pop` if you stashed.

## Route table
Read the evidence, top row first, and run the first row that matches.

| Evidence | Run |
|---|---|
| `state:needs-human` on the issue, and the user hasn't answered in this session | stop: link the comment that says what's needed |
| PR merged, or `state:merged` | done |
| No `/ticket plan` comment on the issue | `plan` |
| The plan lists tests, and no `Tests for #<n>` commit on the branch | `test` |
| A plan piece with no `Implement for #<n>: piece <k>` commit | `implement`, for the lowest such piece |
| A `Test for #<n>` commit newer than the newest `Implement for #<n>` commit | `implement`, for that test |
| Open PR for the branch, and local commits it doesn't have | `verify` |
| Open PR for the branch | `land` |
| Otherwise | `verify` |

**Resuming after `state:needs-human`:** the user answers in this session, or handles it and types `/ticket <n>` again. Either clears the stop: replace the label with `state:building` (`state:reviewing` if a PR is open) and run the table again.

Each skill ends by naming the next skill to run. Run it, then check the table again only when a skill stops or this session restarts.

## Labels
One `state:` label at a time: replace every other `state:` label whenever you set one. `state:needs-human` always comes with a one-line issue comment saying what's needed. Never put a security finding in GitHub.

## Limits
- Context past ~200k tokens → push if no PR is open (with a PR open, leave the commits in the worktree; pushing would start CI on unfinished work), then stop with "Resume with /ticket <n> in a fresh session". The table picks up where you left off.
- Report to the chat only when the ticket waits on the user or merges, in one line: `#<n> · <merged | waits on you: why> · PR: <link>`.

## Never
Write a test or code yourself; edit an applied migration; log secrets; use floats for money; add a dependency without asking; write outside this branch.
