---
name: implement
description: The /go step that makes one plan piece, or one finding's test, pass through a fresh implementer, judged only by check.sh. Use only when the /go router names it.
user-invocable: false
---

# implement

`implement` only checks. The implementer gets its inputs and hands back commits; nothing it says reaches `test`, `verify` or the plan. That way the code can't steer the steps that judge it.

1. Note the head sha. Run a fresh `implementer` with: the issue number, the worktree path, the link to the posted plan, its piece (or the finding's test, and for a docs-only finding the finding itself), and the names of the tests to turn green. Ignore its reply.
2. Test code changed → `git reset --hard <noted sha>` and run a fresh implementer; never read why. Test code is: any test-only file in the `implementer` list (by name), and any hunk inside a `#[cfg(test)]` module of a `.rs` file (read `git diff <noted sha>..HEAD -- '*.rs'`). Filling in a `todo!()` stub is not test code.
3. Run `.claude/skills/go/scripts/check.sh task` in the background. Red, or no new commit → reset to the noted sha and run a fresh implementer with its output, up to the limit in `go` (Retries).
4. Push. Tick the piece or finding in the plan comment's Progress list.

Next: `implement` for the next unticked piece, then the next unticked finding; when all are ticked, `verify`.
