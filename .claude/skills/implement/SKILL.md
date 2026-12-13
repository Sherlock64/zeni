---
name: implement
description: The /go step that makes the whole plan, or one finding's test, pass through the session's implementer, judged only by check.sh. Use only when the /go router names it.
user-invocable: false
---

# implement

`implement` only checks. The implementer gets its inputs and hands back commits. Nothing it says reaches `test`, `verify` or the plan. So the code can't steer the steps that judge it.

1. Note the head sha. Run the session's `implementer` (see `go`, Session agents) with:
   - the issue number
   - the worktree path
   - the link to the posted plan
   - the names of the tests to turn green: the whole plan, or the finding's test. For a docs-only finding, give the finding itself.

   One run works until every test passes and the check is green. Ignore its reply.
2. Test code changed → message the same implementer. Name the files and tell it to restore them with `git checkout <noted sha> -- <files>` and fix forward. Never read why. Test code is:
   - any test-only file in the `implementer` list (by name)
   - any hunk inside a `#[cfg(test)]` module of a `.rs` file (read `git diff <noted sha>..HEAD -- '*.rs'`)

   Filling in a `todo!()` stub is not test code.
3. Run `.claude/skills/go/scripts/check.sh task` in the background. Red, or no new commit → resume the same implementer with the output. It fixes forward. See `go`, Failed attempts.
4. Push. Tick the finding in the plan comment's Progress list. A security finding has no tick: mark its entry in the private findings file `Status: fixed <sha>` instead (`go`, Labels).

Next: `implement` for the next unticked finding. When all are ticked, `verify`.
