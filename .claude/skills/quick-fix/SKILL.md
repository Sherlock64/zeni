---
name: quick-fix
description: Fixes a small Zeni bug with a known cause and opens a reviewed PR, without the planning and real-app phases of /ticket. Use when the user says "/quick-fix", or asks for a small fix that needs no migration, security code or new dependency.
argument-hint: "[issue number or bug]"
model: sonnet
effort: medium
---

# /quick-fix $ARGUMENTS

## Does it qualify?
All must be true: the cause is known; about 5 files or fewer; no migration, crypto, keyring, security or accounts code; no new dependency.

If not, or it stops being true: write what you found on the issue, tell the user to run `/shape <n>`, and wait. Afterwards continue with what was settled. If the work now needs a migration, security code or a dependency, hand it to `/ticket <n>` instead.

## Issue first
No PR without an issue. If there isn't one:
1. Write it: problem, cause, acceptance criteria.
2. Give the text to the `security` agent and ask only: does publishing this in a public repo expose a weakness or private data?
3. Safe: publish it, no approval needed. Sensitive: publish nothing, and tell the user.

## Workflow
```
- [ ] 1 Worktree
- [ ] 2 Failing test or measurement
- [ ] 3 Fix, checks green
- [ ] 4 Draft PR
- [ ] 5 Review passed
- [ ] 6 Landed
```

1. Branch `t<n>-<word>` from latest `origin/main`, in a new worktree.
2. Write a test that fails, or for a speed or layout bug record the measurement. Commit the test alone.
3. Fix. Then `scripts/check.sh task` with the test's filter.
4. Unless it's `door:docs`, write `changelog.d/<n>.md` (`<n>` = the issue number): one or more `- ` bullets that tell a person what changed for them in practice. Only the release PR edits `CHANGELOG.md`, when it gathers the fragments. Open a draft PR: `Closes #<n>`, cause, evidence. Add one `door:` label.
   - UI change: attach no image, but check a snapshot against `docs/design-guide.md` and say what it showed.
5. Run `reviewer`, plus `security` when a Tauri command changed. Post each result on the head sha:
   ```bash
   gh api repos/{owner}/{repo}/statuses/<sha> -f state=success -f context=Review
   gh api repos/{owner}/{repo}/statuses/<sha> -f state=success -f context=Security -f description="not needed"
   ```
   A blocking finding: fix and review again, at most 2 rounds, then `state:needs-human`.
6. Run `land` for the PR: it waits for CI, marks the PR ready and merges it; a one-way PR waits for the user. Report one line with the link.
