---
name: implement
description: The /ticket step that makes one plan piece, or one finding's test, pass through a fresh implementer, judged only by the checker. Use only when the ticket router names it.
user-invocable: false
---

# implement

`implement` only checks. The implementer gets its inputs and hands back commits; nothing it says reaches `test`, `verify` or the plan. That way the code can't steer the steps that judge it.

1. Note the head sha. Run a fresh `implementer` with: the issue number, the worktree path, the link to the posted plan, its piece (or the finding's test, and for a docs-only finding the finding itself), and the names of the tests to turn green. Ignore its reply.
2. Test code changed → `git reset --hard <noted sha>` and run a fresh implementer; never read why. Test code is: any test-only file in the `implementer` list (by name), and any hunk inside a `#[cfg(test)]` module of a `.rs` file (read `git diff <noted sha>..HEAD -- '*.rs'`). Filling in a `todo!()` stub is not test code.
3. `checker` runs `.claude/skills/ticket/scripts/check.sh task`. Red, or no new commit → reset to the noted sha and run a fresh implementer with the checker's output.
4. The third failure (step 2 or 3) on the same piece → push the branch if no PR is open, set `state:needs-human` with the comment "Implement stopped on <piece or finding> after three tries.", and stop.
5. No PR yet → push the branch (no CI runs on a branch without a PR). A PR open → don't push; `land` pushes once after `verify`.

Next: `implement` for the next piece without an implement commit; when every piece and every finding test has one, `verify`.
