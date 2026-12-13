---
name: cleanup
description: Removes finished Zeni worktrees and local branches and archives their sessions, without losing unsaved work. Use when land finishes a merge, when the user says "/cleanup", or when the user confirms a shaping or discussion session is done.
argument-hint: "[ticket number or session]"
model: sonnet
effort: medium
---

# /cleanup $ARGUMENTS

Scope: worktrees, local branches, sessions. Nothing else. Never touch the main checkout, the worktree you are running in, or your own session. Never delete a session: archive it.

## Target
- **A ticket number or session:** only that one.
- **None (a sweep):** everything finished.

When `land` runs this (no user watching):
- Remove only *Finished, clean* items.
- Put every other item in the report and leave it.

A ticket's worktrees and branches carry `t<n>`.

## 1. Classify
```bash
git fetch origin --prune
git worktree list
git branch --list
```
and list sessions (the session tools: list, then archive). For each item:

| State | Test | Action |
|---|---|---|
| Active | open PR or open issue (a session still running after its PR merged is not active) | see below |
| Finished, clean | PR merged or issue closed, and nothing unsaved | remove, no question |
| Finished, unsaved | as above, with unsaved work | list it, remove only on the user's yes |
| Untraceable | no `t<n>`, no PR (detached worktree, discussion session) | list it, remove only on the user's yes |

**Unsaved work** is any of:
- `git -C <worktree> status --porcelain` prints something.
- `git -C <worktree> log origin/main..HEAD` prints something.

Ignore gitignored files and directories.

**Active:**
- You were pointed at it: stop the whole run and change nothing. Report that an agent used cleanup wrongly, naming the target and why it is active.
- Found during a sweep: skip it.

A session the user already confirmed as done needs no second question, unless it has unsaved work.

## 2. Remove
For each approved item, in this order:
1. Archive its session.
2. `git worktree remove <path>` (add `--force` only for unsaved work the user approved).
3. Delete the branch with `git branch -D <branch>`, but only when `git merge-base --is-ancestor <branch> origin/main` succeeds or the user approved its unsaved work. (`-d` refuses merged branches whose remote was deleted on merge.)

Then `git worktree prune`.

## 3. Report
One line each: removed, skipped (why), waiting on the user.
