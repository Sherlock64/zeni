---
name: ticket
description: Take one Zeni GitHub issue from spec to an open PR in this session. Use when the user says "/ticket <n>" or a scheduled run hands you an issue number.
---

# /ticket <n>

You own issue #<n> from start to PR. One session per stretch of work; hand off only via a checkpoint (below).
State lives on GitHub only: the issue, its labels, the PR, checkpoint comments.

## Checkpoint
- When: explore done (if stopping to resize), plan done, build done, PR open, and whenever context passes ~200k tokens.
- Push the branch, then post one comment on the PR (on the issue if no PR yet), headed `/ticket checkpoint`: step reached, done, left, decisions.
- Over ~200k → checkpoint, stop, say "Resume with /ticket <n> in a fresh session".
- Watching the PR (step 7) runs best fresh: past the budget once the PR is open → checkpoint and hand off; don't turn on Auto-fix.

## Keep output out of context
- `check.sh task`, `check.sh integration` and `cargo mutants` run in a subagent that returns only pass/fail, score/counts and the first failure verbatim.
- Same mechanical edit across ~5+ files → subagents in batches, each given the pattern and its file list; you review `git diff --stat` and spot-check.

## 0. Load
- Resume: a `t<n>-…` branch or an open PR for #<n> exists → read the PR body and the latest `/ticket checkpoint` comment, check out that branch in a single worktree, continue at the step it names. Never redo finished steps.
- Read issue #<n> and its parent epic, if it has one. The acceptance criteria are the contract.
- If it has no acceptance criteria → comment "Needs acceptance criteria", label `state:needs-human`, stop.
- Branch `t<n>-<word>` from latest `origin/main`.
- Use a single worktree, do not work outside of that worktree.

## 1. Explore
- Run `/investigate` (read-only) on the issue: where each criterion lands in the code, what already exists to reuse, and the risks (migration, data, security). A search across many files goes to an `Explore` subagent.
- From the findings, size the build model: Haiku (mechanical, one area, pattern already in the repo), Sonnet (several areas, known patterns), Opus (new pattern, migration of user data, security, or a judgment call). One line with the reason.
- Sized above this session's model → checkpoint with the findings and the size, stop, say "Resume with /ticket <n> on <model>". Sized below → batch subagents may run on that model.

## 2. Plan
- List the files you expect to touch, the build model from step 1, and for each criterion its behaviour test: the module interface it goes through, its name and file.
- Plan mode first (wait for the user) if the change involves:
  a migration, crypto/keyring/accounts, deleting or rewriting user data,
  a new dependency, or changing an existing setting's behaviour.
  Unattended run → don't build; post the plan as a comment, label `state:needs-human`, stop.
- Otherwise state the plan in 5 lines or fewer and go.
- More than ~15 files → say so in the plan and prefer batches via subagents. Unattended run → comment suggesting a split, label `state:needs-human`, stop.

## 3. Tests first
- Write the test for each criterion before its code, from the plan's list. Test behaviour, not functions: one test per criterion's visible result, at the public interface of the deep module that owns it (a backend `pub fn` like `imports::commit_import` or a pure plan like `imports::plan_rows`, a page or shared component in the UI). No tests of helpers, wiring or internals; a shallow pass-through (a command wrapper, a one-line hook) gets none of its own.
- Add only the stubs the tests need to compile (signatures, types, `todo!()`).
- Run them (`check.sh task` with their filters): each must fail on its assertion or stub, not on a typo or setup error.
- A criterion only the real app can show (verifier) or a docs criterion gets no test; name its evidence instead.
- Commit the failing tests on their own (`Tests for #<n> (failing)`), so the PR shows they came first.

## 4. Build
- Read `references/<area>.md` (backend, database, pipeline, ui) for each area you touch, and nothing else up front. Docs-only changes need none.
- If an area does not exist yet, don't continue; post the plan as a comment, label `state:needs-human`, stop.
- New or changed Tauri command → `/add-command`.
- Build until the tests from step 3 pass; don't weaken a test to pass it. A test that turns out wrong is fixed in its own commit, with the reason.
- Hooks format edited Rust files, run clippy before you finish when `src-tauri/` changed, and block edits to applied migrations. If a hook blocks you, fix the cause; never work around it.

## 5. Check
- Docs-only change (`scripts/check.sh scope` prints `light`: only `docs/`, `.claude/`, `plans/`, `LICENSE` or root `*.md` other than `CHANGELOG.md`) → skip all build and test checks here and in step 7; CI skips them too.
- `.claude/skills/ticket/scripts/check.sh task` until green (targets come from the diff; pass `--rust <filter>` / `--ts <path>` to override).
- Same failure twice on the same idea → stop: push, comment what you tried, label `state:needs-human`.

## 6. Review (subagents, in parallel)
- `reviewer`: always. Give it the issue number and `git diff origin/main`.
- `security`: only if the diff touches crypto.rs, keyring.rs, security.rs,
  accounts.rs, migrations/, or adds or changes a Tauri command.
- Verifier with `/verify-zeni`: only if src/ changed. Brief: the criteria that need the real app.
- Fix every blocking finding (proof required: a failing test, a broken rule, or a user-visible bug).
  List the nits in the PR; don't fix them.
- At most 2 review rounds. Still blocked → `state:needs-human`.

## 7. PR
- Rebase on `origin/main`. If `main` gained a migration with your number, `git mv` yours to one past the highest, rerun `cargo sqlx prepare` and commit `.sqlx/`. Git won't flag this: two `0007_*.sql` files merge cleanly and sqlx doesn't reject a duplicate version, so the app fails at startup instead. Do the same on every later rebase.
- `.claude/skills/ticket/scripts/check.sh integration` green (not for a docs-only change).
- Add a CHANGELOG `## Unreleased` bullet, except for `door:docs` (touching `CHANGELOG.md` makes CI run the full build).
- Open the PR against `main`:
  - Title: the issue title
  - Body: `Closes #<n>`, one line per criterion and its test or evidence,
    the door label with a one-line reason, nits found, decisions made
- Exactly one door label: `door:one-way` (irreversible or a major UX shift: drops data, removes or changes a feature or setting), `door:two-way` (another change can back it out), `door:none` (small, low-weight), `door:docs` (docs only: `scripts/check.sh scope` prints `light`; never released).
- Watch the PR. On CI failure or a review comment, fix and push, at most 3 times; then `state:needs-human`.
- When it merges, you're done. Say nothing more.

## Never
- Start another ticket.
- Edit an applied migration, log secrets, use floats for money, or add a dependency.
  (Hooks and check.sh catch some of these; this is the reminder.)
- Write files outside this branch, or local state anywhere.
