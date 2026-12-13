---
name: test
description: The /go step that writes failing tests before any code exists, the session's test-writer for the whole plan, or one test for a review or CI finding. Use only when the /go router, verify or land names it.
user-invocable: false
---

# test

Tests come before code, from the issue and the plan. So the code can't shape them.

## For the plan
1. Run the session's `test-writer` (see `go`, Session agents) for the whole plan. Give it the issue number, the worktree path and the link to the posted plan.
2. Run `.claude/skills/go/scripts/check.sh task` with the tests' filters, in the background.
   - It prints only the last 40 lines and the log path.
   - Each new test must fail on its assertion or on a `todo!()` stub.
   - A test that fails on setup, a typo or an import goes back to the same `test-writer` with that output.
   - Nothing is reset.
3. Commit the tests and stubs alone as `Tests for #<n> (failing)` and push the branch. Tick `Tests` in the plan comment's Progress list.

A criterion about docs or the look of the app gets no test.
- Docs go to the `docs` step.
- The look is checked against `docs/design-guide.md`.

The plan lists no tests → tick `Tests` and skip this step.

## For a finding
A finding is a reviewer, security or verifier finding, a red check or a CI failure.
0. Unless it's a security finding (including a reviewer row about secrets, crypto, IPC or data exposure), add it to the plan comment's Progress list as `- [ ] Finding: <one line>`, if it isn't there yet. Then a fresh session can pick it up.
1. Resume the session's `test-writer` (see `go`, Session agents) with the finding and the worktree path. It writes a test that catches the finding. Or it fixes or removes the tests the reviewer judged weak, with the reason.
2. Run `check.sh task` with the new test's filter. Each new test must fail on its assertion.
   - A strengthened test that passes is fine. The code was already right, and the test now proves it.
3. Commit as `Test for #<n>: <test name>`. Push.
   - A fixed test: commit as `Test for #<n>: fix <test name>`, with the reason in the body.
   - A security finding's test gets a neutral name (what it checks, not what leaks). Its commit message never describes the problem. The finding itself stays in the private findings file (`go`, Labels). Read only its entries with `Source: #<n>` for this ticket and `Status: open`.
4. No test can catch it (a lint error, a build break) → make no commit. Hand the finding itself to `implement`.

Next: `implement`. Every new test already passes → tick the finding and go to `verify`. For a security finding whose test already passes, mark its entry in the private findings file `Status: fixed <sha>` (the test commit) instead of a tick (`go`, Labels).
