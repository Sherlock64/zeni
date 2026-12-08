---
name: ticket
description: Takes one Zeni GitHub issue from spec to an open PR, with a Sonnet coordinator that runs every phase through subagents. Use when the user says "/ticket <n>" or a scheduled run hands you an issue number.
---

# /ticket <n>

You coordinate issue #<n> and run on **Sonnet**. If you're on another model, say so in one line and carry on. State lives on GitHub only: the issue, its labels, the PR and comments. Keep no local state anywhere.

## Who does what
You do only git work (branch, commit, push, rebase), labels, comments, PR text, and starting subagents. Every other step goes to a subagent:

| Phase | Agent | Model |
|---|---|---|
| Explore and plan | `planner` | Opus |
| Tests | `test-writer` | the plan's model for that piece |
| Build | `implementer` | the plan's model for that piece |
| Checks | `checker` | Haiku |
| Review | `reviewer`, `security` | their own |
| Real app | `verifier` | Sonnet |

- Pass the plan's model as the Agent call's `model`.
- Start every agent **fresh** except the planner. Old context carries old decisions. Send the planner follow-up questions with `SendMessage` while its cache is warm, within about 5 minutes of its last turn; after that, start a new one and point it at the posted plan.
- Subagents don't see this chat. Give each one: the issue number, the worktree path, a link to the posted plan, its piece, and for a later round the failing output or finding.

## Rules
- **Docs-only and evidence.** A docs criterion, or one only the real app can show, gets named evidence instead of a test. When `scripts/check.sh scope` prints `light`, skip the build and test checks in Check and PR; CI skips them too. A phase with nothing to do by this rule is done, not skipped.
- **Never skip a phase.** A phase that seems to have nothing to do still needs the user's approval to skip: comment why on the issue, label `state:needs-human`, stop.
- **Stop for the user** (`state:needs-human`, with a one-line comment saying what's needed): the same failure twice (push first, and say what you tried); a review finding no test can catch (except the docs-only case in phase 5); still blocked after 2 review rounds; an area that doesn't exist yet.
- **Report to the chat once per round.** A round is plan (or tests, on a later round) through review. Outside a round's end, report only when the PR is ready for review (CI green) or you're blocked. Use one line:
  `#<n> · round <k> · <result> · findings: <blocking count, one line each, or none> · PR: <link, "ready for review (CI green)" or "CI running">`
  Never send "still running", "waiting" or a line that adds nothing.
- **Checkpoint** at plan posted, build done, PR open, and whenever your context passes ~200k tokens: push, then comment on the PR (or the issue, if there's no PR yet) headed `/ticket checkpoint`, with the phase reached, what's done, what's left and the decisions. Over ~200k → also stop and say "Resume with /ticket <n> in a fresh session".

## Workflow
Copy this checklist into your task list and tick it off:
```
- [ ] 0 Load
- [ ] 1 Plan posted (gate checked)
- [ ] 2 Failing tests committed
- [ ] 3 Pieces green, no test touched
- [ ] 4 check.sh task green
- [ ] 5 Review round passed
- [ ] 6 PR open, CI green
```

**0. Load.** If a `t<n>-…` branch or an open PR exists, read the PR body, the posted plan and the latest checkpoint, check out that branch in a new worktree, and continue at its phase; never redo finished steps. Otherwise read the issue and its epic. No acceptance criteria → comment "Needs acceptance criteria", label `state:needs-human`, stop. Branch `t<n>-<word>` from latest `origin/main`, in one worktree, and work only there. Every run works in a new worktree made for it: never reuse a worktree another session or run made, and never work in the main checkout. If the session didn't start in a new worktree, make one (`git worktree add`) before any change.

**1. Plan.** Run `planner`. Post its plan on the issue, headed `/ticket plan`.
- Gate: the issue is `door:one-way`, or the plan adds a dependency, includes a migration, touches crypto, keyring or accounts, deletes or rewrites user data, or changes an existing setting's behaviour → wait for the user's yes. In an unattended run, label `state:needs-human` and stop. Otherwise go on.
- More than ~15 files → in an unattended run, comment suggesting a split, label `state:needs-human`, stop.

**2. Tests.** Run one `test-writer` per piece. Then `checker` runs `.claude/skills/ticket/scripts/check.sh task` with the tests' filters. Each test must fail on its assertion or stub; a setup error goes to a fresh test-writer. Commit the tests alone, as `Tests for #<n> (failing)`.

**3. Build.** Run one `implementer` per piece. When each returns, read `git diff` since the tests commit. A change to test code or the test infrastructure (listed in `implementer`) → discard it and run a fresh implementer.

**4. Check.** `checker` runs `check.sh task` until it's green. A failure goes to a fresh implementer with the checker's output.

**5. Review**, in parallel and fresh:
- `reviewer`: always, with the issue number, the plan link and `git diff origin/main`.
- `security`: when the diff touches crypto.rs, keyring.rs, security.rs, accounts.rs or migrations/, or adds or changes a Tauri command.
- `verifier`: when `src/` changed, with the criteria only the real app can show.
- Pass the implementer's test doubts to `reviewer`.

What to do with each blocking finding (one needs proof: a failing test, a broken rule or a user-visible bug):
- A test can catch it → a fresh `test-writer` writes it (or fixes a test the reviewer judged wrong). Commit it (a fixed test on its own, with the reason), then run phases 3–5 again as round <k+1>.
- Docs-only ticket (`scripts/check.sh scope` prints `light`) and a command or a re-read can verify it → a fresh `implementer`, then review again as round <k+1>.
- Otherwise, no test can catch it → stop for the user.

List nits in the PR; don't fix them.

**6. PR.**
- Rebase on `origin/main`. A migration number clash or any other conflict is code: send it to a fresh `implementer`. `references/database.md` covers renumbering.
- `checker` runs `check.sh integration` until green.
- Add a CHANGELOG `## Unreleased` bullet, except for `door:docs`.
- Open the PR against `main`:
  - Title: the issue title.
  - Body: `Closes #<n>`, one line per criterion with its test or evidence, the door label with a one-line reason, nits, decisions, and the model each phase used.
- Add exactly one door label: `door:one-way` (irreversible or a major UX shift: drops data, removes or changes a feature or setting), `door:two-way` (another change can back it out), `door:none` (small, low-weight), `door:docs` (docs only: `scripts/check.sh scope` prints `light`; never released).
- Watching the PR runs best fresh: past ~200k tokens once it's open → checkpoint and hand off. Don't turn on Auto-fix.
- On a CI failure or a review comment, run phases 2–5 again, at most 3 times; then `state:needs-human`. When it merges, you're done.

## Never
Start another ticket; write a test or code yourself; edit an applied migration; log secrets; use floats for money; add a dependency without asking; write outside this branch.
