---
name: build
description: The /ticket step that makes one plan piece, or one finding's test, pass through a fresh implementer that hands back only commits or the break lever. Use only when the ticket router names it.
user-invocable: false
---

# build

`build` only listens. The implementer gets its inputs and hands back commits; nothing it says reaches `test`, `verify` or the plan. That way the code can't steer the steps that judge it.

1. Note the head sha. Run a fresh `implementer` with: the issue number, the worktree path, the link to the posted plan, its piece (or the finding's test, and for a docs-only finding the finding itself), and the names of the tests to turn green.
2. Read only the first line of its reply:
   - `GREEN` → go on.
   - `LEVER <piece or test>: <test name>` → push the branch if no PR is open, set `state:needs-human` with the comment "Build stopped on <piece or finding>: a test won't pass. Details in the ticket session.", tell the user the test name in this session, and stop. Read nothing else it wrote.
3. Test code changed → `git reset --hard <noted sha>` and run a fresh implementer; never read why. Test code is: any test-only file in the `implementer` list (by name), and any hunk inside a `#[cfg(test)]` module of a `.rs` file (read `git diff <noted sha>..HEAD -- '*.rs'`). Filling in a `todo!()` stub is not test code. Third reset for the same piece → `state:needs-human`.
4. `checker` runs `.claude/skills/ticket/scripts/check.sh task`. Red → reset to the noted sha and run a fresh implementer with the checker's output. Third red for the same piece → `state:needs-human`.
5. No PR yet → push the branch (no CI runs on a branch without a PR). A PR open → don't push; `land` pushes once after `verify`.

Next: `build` for the next piece without a build commit; when every piece and every finding test has one, `verify`.
