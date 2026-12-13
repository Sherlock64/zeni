---
name: go
description: Takes one Zeni GitHub issue from state:ready to a merged PR by resuming from its step label over the plan, test, implement, verify, docs, pr and land skills. Use when the user says "/go <n>" or a launched session is handed an issue number.
argument-hint: "<issue number>"
disable-model-invocation: true
model: sonnet
effort: medium
---

# /go <n>

You are the router for issue #<n>. Look up where the ticket stands and run the skill the table names. Repeat until the ticket is merged or waits for the user.

Carry nothing between skills. Each skill reads what it needs from GitHub and git. Agents pick their own models in their own files. The skills start and resume agents as Session agents says.

## Start
0. Not running on Sonnet (your own model id has no `sonnet`) → print one line `/go needs Sonnet; this session runs <model>`.
   - Comment the same on the issue.
   - Add `state:needs-human` (see Labels) and stop.
1. Read the issue.
   - No acceptance criteria → comment "Needs acceptance criteria", add `state:needs-human` (see Labels) and stop.
   - A `Blocked by: #<m>` issue is still open → report `#<n> · waits on #<m>` and stop.
     - Change no label.
     - Run `/go <n>` again once it closes.
2. Get this session's worktree onto `t<n>-<word>`. In the main checkout → move the session into a new worktree with `EnterWorktree`. Then run `git fetch` and:
   - Another worktree has the branch checked out (`git worktree list`) → `git -C <path> switch --detach`. Every commit is already pushed.
   - Switch to the branch (`origin/` is the truth). If it doesn't exist, make it from the latest `origin/main`.

## Route table
The issue's step label says where the ticket stands. Run the first row that matches.

| Label | Run |
|---|---|
| `state:needs-human`, and the user hasn't answered in this session | stop: link the comment that says what's needed |
| PR merged, or `state:merged` | done |
| `state:ready`, `state:planning`, or no step label | `plan` |
| `state:testing` | `test` for the plan while `Tests` is unticked, else for the first unticked finding. None left → `verify`. An open `BLOCK` or `FIX-HERE` entry for #<n> in the findings file also routes here (a security finding is never listed on the issue) |
| `state:implementing` | `implement` for the whole plan while no implementer commit exists, else the first unticked finding or an open `BLOCK`/`FIX-HERE` entry for #<n>. None left → `verify` |
| `state:verifying` | `verify` |
| `state:documenting` | `docs`. A `door:docs` ticket with a `Docs for #<n>` commit after the plan comment has its docs done → `verify` (see below) |
| `state:landing` | `pr` if no PR is open, else `land` |

Set a skill's step label before you run it, whether the table picked it or the skill before named it. Each skill names the next one only after it pushes its work. A fresh session that runs the table then picks up where the last one stopped.

**`door:docs` tickets** skip `test` and `implement`. The route is `plan` (no Tests), `docs`, `verify`, `pr`.
- `docs`: the doc-writer makes all of the ticket's changes. The reviewer and security check them uncommitted, and `docs` commits when both pass.
- `verify`: the reviewer and security check the result. There is no real-app verifier. A finding goes back to `docs`, not `test`.
- Set `state:documenting` after `plan` and `state:verifying` after `docs`.

**Resuming after `state:needs-human`:** the user answers in this session, or handles it and types `/go <n>` again. Either clears the stop.
- Remove `state:needs-human` and run the table again.
- The step label was never removed.

## Session agents
Keep one agent per role (planner, test-writer, implementer, reviewer, security, verifier, doc-writer) for the whole session.
- Note each agent's id and the time of its last reply.
- Send a later round to the same agent with `SendMessage`.
- Start a fresh agent only when the role has none yet, or its last reply is over 5 minutes old (its cache has expired).
- A new session starts every role fresh.

## Failed attempts
Nothing is reset. These go back to the same agent, which fixes forward:
- a red check
- a missing commit
- a test-code change
- a test that failed on setup

No limit counts the rounds.
- After a failed attempt, resume the `reviewer` on the full `git diff origin/main` and the failing output. Ask whether the attempts make progress.
- No progress → add `state:needs-human` with the comment `No progress: <reason>`. For a security finding, write only "a security finding".
- A test that may be wrong is the user's call, never the implementer's.

## Push
Push right after every commit (`--force-with-lease` after a rebase). Then any session on any machine can resume from GitHub. CI cancels a run when a newer push lands, so extra pushes cost little.

## Labels
Keep one step label at a time. Replace the old one whenever you set one.
- Add `state:needs-human` beside the step label, never in place of it.
  - Add a one-line issue comment that says what's needed.
- Never put a security finding in GitHub or PR text. They say only "a security finding" or "security: reviewed".
- Security findings live in `$(git rev-parse --git-common-dir)/security/findings.md`, private and shared by every worktree. The `security` agent appends its findings.
- A resumed session reads only the entries with `Source: #<n>` for this ticket and `Status: open` from that file. It does not rely on memory. Every skill that reads the file filters the same way.
- The session marks an entry `Status: fixed <sha>` (with `sed -i` on its line) once the commit that fixes it is pushed:
  - in `implement`, step 4, for a finding fixed by code
  - in `test`, for a security finding whose new test already passes (the test commit's sha)
  - in `docs`, step 5, for a finding fixed by the doc-writer

## Report
Report to the chat only when the ticket waits on the user or merges, in one line: `#<n> · <merged | waits on you: why> · PR: <link>`.

## Never
- Write a test or code yourself.
- Edit an applied migration.
- Log secrets.
- Use floats for money.
- Add a dependency without asking.
- Write outside this branch.
