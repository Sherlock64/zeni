---
name: pr
description: The /go step that rebases a verified branch, opens its draft PR and posts the Review and Security statuses, which starts CI for the first time. Use only when the /go router or verify names it.
user-invocable: false
---

# pr

Everything before this ran locally. Opening the PR starts the first CI run.

Use `gh api` for every PR call, never `gh pr`. `gh pr` breaks on this repo's Projects (classic) (#304).

1. Rebase on `origin/main`.
   - A conflict → resolve it. Stop with `state:needs-human` and the files only when resolving means choosing which behaviour the app keeps.
   - The rebase moved the branch → run `.claude/skills/go/scripts/check.sh integration` again in the background. Skip it when scope is `light`.
   - Red → `test`, with its output as the finding. The loop comes back here through `docs`.
2. Unless the issue is `door:docs`, write `changelog.d/<n>.md` (`<n>` = the issue number).
   - Write one or more `- ` bullets that tell a person what changed for them in practice.
   - Never describe a security finding or its fix in it. Write a neutral bullet or none.
   - Only the release PR edits `CHANGELOG.md`, when it gathers the fragments.
   - Commit it and push with `--force-with-lease`.
3. Unless a PR is already open for the branch, open a draft PR against `main` with `gh api repos/{owner}/{repo}/pulls -f draft=true`:
   - Title: the issue title.
   - Body, in this order:
     - `Closes #<n>`
     - one line per criterion with its test or evidence
     - the door label with a one-line reason
     - the reviewer's low findings from `verify`, except any row about secrets, crypto, IPC or data exposure (a security finding)
     - the decisions from the plan
     - the plan's "Changes stored data" line, when it isn't `no`
4. Add the issue's one `door:` label to the PR.
5. Post both statuses on the head sha. Keep the description generic: `security: reviewed`. Never put a finding in it.
   ```bash
   gh api repos/{owner}/{repo}/statuses/<sha> -f state=success -f context=Review
   gh api repos/{owner}/{repo}/statuses/<sha> -f state=success -f context=Security -f description="<security: reviewed | not needed>"
   ```
6. Next: `land`.
