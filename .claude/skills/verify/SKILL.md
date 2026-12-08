---
name: verify
description: The /ticket step that runs the full local checks, then the reviewer, security and real-app checks in parallel, and routes each blocking finding. Use only when the ticket router names it.
user-invocable: false
---

# verify

Judge the branch against the issue, never against what `implement` says it did.

1. `checker` runs `.claude/skills/ticket/scripts/check.sh integration` until it's green (with `ZENI_DEPS_APPROVED=1` when the plan comment records the user's approval of a dependency); a failure goes to `implement` with the checker's output as the finding. When `scripts/check.sh scope` prints `light`, skip this step: CI skips the build too.
2. Set `state:verifying`. In parallel, each fresh, each given the issue number, the plan link and `git diff origin/main`:
   - `reviewer`: always.
   - `security`: when the diff touches crypto.rs, keyring.rs, security.rs, accounts.rs or migrations/, or adds or changes a Tauri command.
   - `verifier`: when `src/` changed, with the criteria only the real app can show.
3. Each blocking finding (one with proof: a failing test, a broken rule or a user-visible bug):
   - A test can catch it → `test`, for that finding. After the last one, `implement` runs again from the router table.
   - Docs-only (`scripts/check.sh scope` prints `light`) and a command or re-read can check it → `implement`, with the finding.
   - Nothing can catch it → `state:needs-human`, stop.
   Security findings stay in this session; GitHub only ever says "a security finding".
4. Keep the reviewer's nits and each check's verdict for `pr`; don't fix nits. The security agent's nits stay in this session.

No blocking findings: next is `pr`, or `land` if a PR is already open.
