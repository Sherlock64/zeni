---
name: docs
description: The /ticket step after verify that updates the docs through a fresh doc-writer and has the security agent check them for anything unsafe to publish. Use only when the ticket router or verify names it.
user-invocable: false
---

# docs

Docs never block on quality: the user reviews them whenever they like, even after merge. They block only on what is unsafe to publish.

1. Note the head sha. Run a fresh `doc-writer` with the issue number, the worktree path, the plan link and `git diff origin/main`.
2. No new commit → done.
3. Otherwise run a fresh `security` agent on `git diff <noted sha>..HEAD` only, and ask one thing: does publishing this in a public repo expose a weakness, a secret or private data?
   - No → done.
   - Yes → `git reset --hard <noted sha>` and run a fresh `doc-writer` with the finding. The finding stays in this session. A third time → `state:needs-human` with the comment "Docs need a look before publishing.", stop.

Next: `pr`, or `land` if a PR is already open.
