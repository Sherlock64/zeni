---
name: release
description: Cuts a Zeni release from the merged work since the last tag, picking the version from the door labels, merging the version-bump PR, and pushing the tag on the user's yes. The user starts it by typing "/release"; `land` follows it when a finished epic asks for a release.
disable-model-invocation: true
model: sonnet
effort: medium
---

# /release

Use `gh api` for every PR call, never `gh pr`. `gh pr` breaks on this repo's Projects (classic) (#304).

Only the tag push needs the user's yes. Everything before it may run unattended.

## 1. Is one due?
1. An open epic whose `## Release` says to hold releases → stop and say which epic.
2. Last tag: `git describe --tags --abbrev=0 origin/main`. List the PRs merged since.
   - `git log <tag>..origin/main --merges --format=%s` gives `Merge pull request #<n> …`.
   - Read each PR's labels.
3. Version from the largest door among them: `door:one-way` major, `door:two-way` minor, `door:none` patch. Only `door:docs` → nothing to release, stop.
4. No `changelog.d/*.md` fragments → stop and say which PRs left none.

## 2. Bump
1. New worktree, branch `release-<version>` from the latest `origin/main`.
2. Set `version` to `<version>` in `src-tauri/Cargo.toml` and `package.json`. Then refresh the lock entry with `cargo update --workspace` in `src-tauri/`.
   - Only the `zeni` entry may change in `Cargo.lock`.
   - Any other change → stop.
3. Add `## <version>` at the top of `CHANGELOG.md` with every fragment's bullets, oldest fragment first, then `git rm` the fragments.
4. `scripts/release-check.sh v<version> <scratch file>` passes.
5. Commit `Release v<version>`, push, open a PR titled `Release v<version>` with label `door:docs` and a body naming the PRs it cuts.

## 3. Merge
Wait for CI with `.claude/skills/land/scripts/wait-ci.sh <sha>`.
- Green → merge with a merge commit, pinned to that sha. Keep the merge commit's sha from the reply.
- Red → stop and tell the user. `state:needs-human` is not available on a PR without an issue.

## 4. Tag, on the user's yes
Ask: "Push tag v<version>?" On yes:
```bash
git fetch origin
git tag v<version> <merge commit sha>
git push origin v<version>
```
Then watch the `Release` workflow with `.claude/skills/land/scripts/wait-ci.sh <merge commit sha> 45 Release`.
- Green → set `state:released` on the issues of the PRs it cuts.
- Red → tell the user. Never delete or move a pushed tag.
