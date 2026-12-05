---
name: neo-ticket
description: Experimental /ticket. Takes one Zeni GitHub issue from spec to an open PR, with a Sonnet coordinator that does every step through subagents. Use only when the user says "/neo-ticket <n>"; plain "/ticket <n>" still means the ticket skill.
---

# /neo-ticket <n>

This is an experiment alongside `/ticket`. Run them side by side and compare. Shared files stay in the ticket skill: `.claude/skills/ticket/references/*.md` and `.claude/skills/ticket/scripts/check.sh`.

You coordinate issue #<n> from start to PR. State lives on GitHub only: the issue, its labels, the PR and checkpoint comments.

## Roles
- **You, the coordinator: Sonnet.** You do git, commits, pushes, labels, comments and the PR text. Everything else goes to a subagent: reading code, writing tests or code, running checks, reviewing. Started on any other model → say so to the user in one line, then carry on.
- **Planner: Opus**, an `Explore`-capable subagent (`model: opus`). One agent explores and plans. Send follow-up questions to the same planner with `SendMessage` while its cache is warm (within about 5 minutes of its last turn); after that, start a fresh one and point it at the posted plan.
- **Test-writer: the model the plan picked for that piece.** It writes tests only. It also owns the test infrastructure: `src-tauri/src/testkit.rs`, `src/lib/fake-backend.ts`, `src/lib/snapshot-fixtures.ts`, `src-tauri/tests/fixtures/`.
- **Implementer: the model the plan picked for that piece.** It writes code only and never changes a test or the test infrastructure.
- **Checker: Haiku.** It runs `check.sh`, `cargo mutants` and the like, and returns only pass/fail, counts and the first failure verbatim.
- **`reviewer`, `security`:** pre-made agents. They keep the model their own files set.
- **Verifier: Sonnet**, running `/verify-zeni`.
- Start every test-writer, implementer, reviewer, security and verifier **fresh**, never reused: old context carries old decisions and biases. Only the planner may be reused.

## Never skip a phase
Every phase below runs, in order. A phase you think has nothing to do, or anything else you want to skip, needs the user's approval: post why on the issue, label `state:needs-human`, stop.

## Reports to the chat
Your turns reach the parent chat (Opus). A round is one pass from plan (or tests, on a later round) through review and security. Report once at the end of each round, not after each phase, and otherwise only when the PR is ready for review (CI green) or you're blocked. Each report is one or two lines, in this form:

`#<n> · <phase> · <result> · findings: <blocking count and one line each, or none> · PR: <link, "ready for review (CI green)" or "CI running">`

Never send "still running", "waiting" or any line that adds nothing. If nothing changed, say nothing.

## Checkpoint
- When: plan posted, build done, PR open, and whenever your context passes ~200k tokens.
- Push the branch, then post one comment on the PR (on the issue if there's no PR yet), headed `/neo-ticket checkpoint`: phase reached, done, left, decisions.
- Over ~200k → checkpoint, stop, and say "Resume with /neo-ticket <n> in a fresh session".

## 0. Load
- Resume: a `t<n>-…` branch or an open PR for #<n> exists → read the PR body, the posted plan and the latest checkpoint comment, check out that branch in one worktree, and continue at the phase it names. Never redo finished phases.
- Read issue #<n> and its parent epic, if it has one. The acceptance criteria are the contract.
- No acceptance criteria → comment "Needs acceptance criteria", label `state:needs-human`, stop.
- Branch `t<n>-<word>` from latest `origin/main`, in one worktree. Don't work outside it.

## 1. Explore and plan (Opus planner)
Brief the planner with the issue, its epic, the worktree path and this section. It runs `/investigate` (read-only) on the issue and returns the plan:
- Where each criterion lands in the code, what already exists to reuse, and the risks (migration, data, security).
- The files to touch, split into pieces of work (for example backend, UI, docs).
- For each criterion, its behaviour test: the module interface it goes through, the test's name and file. A criterion only the real app can show, or a docs criterion, names its evidence instead.
- For each piece, the implementer model with a one-line reason: Haiku (mechanical, one area, pattern already in the repo), Sonnet (several areas, known patterns), Opus (new pattern, migration of user data, security, or a judgment call).
- The areas whose `references/<area>.md` apply (backend, database, pipeline, ui).

Then you:
- Post the plan on the issue, headed `/neo-ticket plan`. It's the contract every later subagent reads.
- **Human gate:**
  - The issue is `door:one-way`, or the plan adds a dependency (CLAUDE.md) → wait for the user's yes. In an unattended run, label `state:needs-human` and stop.
  - Otherwise go on without waiting.
- More than ~15 files → say so in the plan. In an unattended run, comment suggesting a split, label `state:needs-human`, stop.

## 2. Tests first (test-writer)
- One fresh test-writer per piece, with the posted plan and the matching `references/<area>.md`. Test at the deep module seam: one test per criterion's behaviour, through the module's public interface, not per function. It adds only the stubs the tests need to compile (signatures, types, `todo!()`).
- A checker runs them with `check.sh task` and their filters. Each must fail on its assertion or stub, not on a typo or setup error. Otherwise send the failure to a fresh test-writer.
- Commit the failing tests on their own, as `Tests for #<n> (failing)`, so the PR shows they came first.

## 3. Build (implementer)
- One fresh implementer per piece. Give it the posted plan, its piece and model, the matching `references/<area>.md`, the tests to turn green, and these rules:
  - Never change a test or the test infrastructure.
  - If a test looks wrong, say why in the report and leave the test alone.
  - New or changed Tauri command → `/add-command`.
  - Fix the cause when a hook blocks you; never work around it.
  - Run clippy before finishing when `src-tauri/` changed.
- The implementer keeps going until its tests pass.
- When it returns, read `git diff` against the tests commit. A change to a test file, a `#[cfg(test)]` module or the test infrastructure → discard that work and start a fresh implementer.
- An area that doesn't exist yet → post the plan as a comment, label `state:needs-human`, stop.

## 4. Check (checker)
- `check.sh task` until green; targets come from the diff.
- The same failure twice → stop: push, comment what was tried, label `state:needs-human`.

## 5. Review (fresh subagents, in parallel)
- `reviewer`: always, with the issue number, the posted plan and `git diff origin/main`.
- `security`: if the diff touches crypto.rs, keyring.rs, security.rs, accounts.rs or migrations/, or adds or changes a Tauri command.
- Verifier: if `src/` changed. Brief it with the criteria that need the real app.
- Pass on any test doubts the implementer reported; the reviewer judges them.
- Blocking findings (proof required: a failing test, a broken rule or a user-visible bug):
  - **A test can catch it** → a fresh test-writer writes the test (or fixes the one the reviewer judged wrong). Commit it, then back to phase 3 with a fresh implementer, then phases 4 and 5.
  - **No test can catch it** → label `state:needs-human` and stop. The plan missed something, and the user decides.
- Nits: list them in the PR; don't fix them.
- At most 2 review rounds. Still blocked → `state:needs-human`.

## 6. PR (you)
- Rebase on `origin/main`. If `main` gained a migration with your number, that's code: a fresh implementer `git mv`s yours to one past the highest, reruns `cargo sqlx prepare` and commits `.sqlx/`. Any other conflict also goes to a fresh implementer. Do the same on every later rebase.
- A checker runs `check.sh integration` until green.
- Add a CHANGELOG `## Unreleased` bullet, except for `door:docs`.
- Open the PR against `main`:
  - Title: the issue title.
  - Body: `Closes #<n>`, one line per criterion with its test or evidence, the door label with a one-line reason, nits found, decisions made, and the models each phase used.
- Exactly one door label: `door:one-way` (irreversible or a major UX shift: drops data, removes or changes a feature or setting), `door:two-way` (another change can back it out), `door:none` (small, low-weight), `door:docs` (docs only: `check.sh scope` prints `light`; never released).
- Watch the PR. On a CI failure or review comment, the fix goes through phases 2–5 as above, at most 3 times; then `state:needs-human`.
- When it merges, you're done. Say nothing more.

## Never
- Start another ticket.
- Write a test or code yourself.
- Edit an applied migration, log secrets, use floats for money, or add a dependency without asking.
- Write files outside this branch, or local state anywhere.
