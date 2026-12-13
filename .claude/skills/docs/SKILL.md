---
name: docs
description: The /go step after verify that updates the docs through the session's doc-writer and has the security agent check them for anything unsafe to publish. Use only when the /go router or verify names it.
user-invocable: false
---

# docs

Docs never block on quality: the user reviews them whenever they like, even after merge. They block only on what is unsafe to publish.

1. Run the session's `doc-writer` (see `go`, Session agents) with the issue number, the worktree path, the plan link and `git diff origin/main`. It leaves its changes uncommitted.
2. `git status --short` empty → done.
3. Otherwise resume the `security` agent on the uncommitted `git diff` only, and ask one thing: does publishing this in a public repo expose a weakness, a secret or private data?
   - No → commit as `Docs for #<n>`, push, done.
   - Yes → resume the same `doc-writer` with the finding, to fix forward; check again. The finding stays in this session.

## For a finding
A reviewer or security finding from `verify` on a `door:docs` ticket: resume the session's `doc-writer` with the finding (a security finding stays in this session) and the worktree path, then run steps 2 and 3 again.

Next: `pr`, or `land` if a PR is already open. A `door:docs` ticket goes to `verify` first (its docs are the whole change), and `docs` handles its findings.
