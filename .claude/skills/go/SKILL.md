---
name: go
description: Takes one Zeni GitHub issue from state:ready to a merged PR by resuming from its step label over the plan, test, implement, verify, docs, pr and land skills. Use when the user says "/go <n>" or a launched session is handed an issue number.
argument-hint: "<issue number>"
disable-model-invocation: true
model: sonnet
effort: medium
---

# /go <n>

You are the router for issue #<n>. You look up where the ticket stands, run the skill the table names, and repeat until the ticket is merged or waits for the user. You carry nothing between skills: each skill reads what it needs from GitHub and git. Agents pick their own models in their own files. The skills below start and resume agents as Session agents says.

## Start
0. Not running on Sonnet (your own model id has no `sonnet`) → print one line `/go needs Sonnet; this session runs <model>`, comment the same on the issue, add `state:needs-human` (see Labels) and stop.
1. Read the issue. No acceptance criteria → comment "Needs acceptance criteria", add `state:needs-human` (see Labels), stop. A `Blocked by: #<m>` issue still open → report `#<n> · waits on #<m>` and stop, changing no label: run `/go <n>` again once it closes.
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
| `state:testing` | `test`: for the plan while `Tests` is unticked, else for the first unticked finding; none left → `verify` (a security finding is never listed, so verify finds it again) |
| `state:implementing` | `implement`: the whole plan while no implementer commit exists, else the first unticked finding; none left → `verify` |
| `state:verifying` | `verify` |
| `state:documenting` | `docs`; a `door:docs` ticket with a `Docs for #<n>` commit after the plan comment has its docs done: `verify` (see below) |
| `state:landing` | `pr` if no PR is open, else `land` |

Set a skill's step label before you run it, whether the table picked it or the skill before named it. Each skill ends by naming the next one, and only after its work is pushed, so a fresh session that runs the table picks up where the last one stopped.

**`door:docs` tickets** skip `test` and `implement`: `plan` (no Tests), then `docs` (the doc-writer makes all of the ticket's changes), then `verify` (reviewer and security on the result, no real-app verifier; a finding goes back to `docs`, not `test`), then `pr`. Set `state:documenting` after `plan` and `state:verifying` after `docs`.

**Resuming after `state:needs-human`:** the user answers in this session, or handles it and types `/go <n>` again. Either clears the stop: remove `state:needs-human` and run the table again. The step label was never removed.

## Session agents
Keep one agent per role (planner, test-writer, implementer, reviewer, security, verifier, doc-writer) for the whole session. Note each one's agent id and the time of its last reply. A later round goes to the same agent with `SendMessage`. Start a fresh one only when the role has none yet, or its last reply is over 5 minutes old (its cache has expired). A new session starts every role fresh.

## Failed attempts
Nothing is reset: a red check, a missing commit, a test-code change or a test that failed on setup goes back to the same agent, which fixes forward. No limit counts the rounds. After a failed attempt, resume the `reviewer` on the full `git diff origin/main` and the failing output, and ask whether progress is being made. If not, add `state:needs-human` with the comment `No progress: <reason>` (for a security finding, only "a security finding"). A test that may be wrong is the user's call, never the implementer's.

## Push
Push right after every commit (`--force-with-lease` after a rebase), so any session on any machine can resume from GitHub. CI cancels a run when a newer push lands, so extra pushes cost little.

## Labels
One step label at a time: replace the old one whenever you set one. `state:needs-human` is added beside the step label, never in place of it, and always comes with a one-line issue comment saying what's needed. Never put a security finding in GitHub.

## Report
Report to the chat only when the ticket waits on the user or merges, in one line: `#<n> · <merged | waits on you: why> · PR: <link>`.

## Never
Write a test or code yourself; edit an applied migration; log secrets; use floats for money; add a dependency without asking; write outside this branch.
