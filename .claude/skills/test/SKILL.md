---
name: test
description: The /ticket step that writes failing tests before any code exists, one test-writer for the whole plan, or one test for a review, CI or PR-comment finding. Use only when the ticket router, verify or land names it.
user-invocable: false
---

# test

Tests come before code, from the issue and the plan, so the code can't shape them.

## For the plan
1. Run one fresh `test-writer` for the whole plan. Give it the issue number, the worktree path and the link to the posted plan.
2. `checker` runs `.claude/skills/ticket/scripts/check.sh task` with the tests' filters. Each new test must fail on its assertion or on a `todo!()` stub. A test that fails on setup, a typo or an import goes back to a fresh `test-writer` with the checker's output.
3. Commit the tests and stubs alone as `Tests for #<n> (failing)` and push the branch. No PR exists yet, so no CI runs.

A piece whose criteria are docs or real-app evidence gets no test; the plan says what evidence replaces it. When no piece gets a test, still make the commit (`git commit --allow-empty`), so the router moves on.

## For a finding
A finding is a reviewer, security or verifier finding, a red check, a CI failure or a PR comment.
1. Run one fresh `test-writer` with the finding and the worktree path. It writes a test that catches the finding, or fixes or removes the tests the reviewer judged weak, with the reason.
2. `checker` confirms each new test fails on its assertion.
3. Commit as `Test for #<n>: <test name>` (a fixed test: `Test for #<n>: fix <test name>`, with the reason in the body). Don't push: with a PR open, `land` pushes once after `verify`; before that, `implement` pushes. A security finding's test gets a neutral name (what it checks, not what leaks), and its commit message never describes the problem.
4. No test can catch it (a lint error, a build break) → no commit; hand the finding itself to `implement`.

Next: `implement`.
