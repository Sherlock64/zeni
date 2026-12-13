---
name: docs
description: The /go step after verify that updates the docs through the session's doc-writer and has the reviewer and security agent check the uncommitted result. Use only when the /go router or verify names it.
user-invocable: false
---

# docs

Nothing is committed until both the reviewer and the security agent pass the doc-writer's uncommitted change.

1. Run the session's `doc-writer` (see `go`, Session agents) with the issue number, the worktree path, the plan link and `git diff origin/main`. It leaves its changes uncommitted.
2. `git status --short` empty → done.
3. Otherwise resume both agents on the uncommitted `git diff` only (see `go`, Session agents):
   - `reviewer`: checks every doc-writer edit, whatever the path. It checks the items of `docs/docs-guide.md` that apply, the meaning, and consistency with the other skills.
   - `security`: asks one thing. Does publishing this in a public repo expose a weakness, a secret or private data?
4. A high or medium reviewer row, or an open `BLOCK` or `FIX-HERE` security entry → resume the same `doc-writer` with it to fix forward. Then run step 3 again. Low reviewer rows stay for `pr`.
   - A reviewer row about secrets, crypto, IPC or data exposure → resume `security` on that location, as in `verify`. The agent writes the entry.
   - A security finding goes to the private findings file (`go`, Labels) and never to GitHub.
   - Read only its entries with `Source: #<n>` for this ticket and `Status: open`.
5. Both pass → commit as `Docs for #<n>`, push, done. Mark each security entry this fixed `Status: fixed <sha>` in the private findings file (`go`, Labels).

## For a finding
A reviewer or security finding from `verify` on a `door:docs` ticket → resume the session's `doc-writer` with the finding and the worktree path. Read a security finding from the private findings file (`Source: #<n>` for this ticket and `Status: open` entries only). Then run steps 2 to 5 again.

Next: `pr`, or `land` if a PR is already open.

A `door:docs` ticket goes to `verify` first, because its docs are the whole change. `docs` handles its findings.
