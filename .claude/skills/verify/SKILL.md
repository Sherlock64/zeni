---
name: verify
description: The /go step that runs the full local checks, then the reviewer, security and real-app checks in parallel, and sends every high or medium finding back to test. Use only when the /go router names it.
user-invocable: false
---

# verify

Judge the branch against the issue. Never judge it against what `implement` says it did.

1. Run `.claude/skills/go/scripts/check.sh integration` in the background. Set `ZENI_DEPS_APPROVED=1` when the plan comment records the user's approval of a dependency.
   - It prints only the last 40 lines and the log path.
   - Red → `test`, with its output as the finding.
   - `scripts/check.sh scope` prints `light` → skip this step. CI skips the build too.
2. Run these in parallel. Use the session's agent for each role (see `go`, Session agents). A later round resumes it. Give each the issue number, the plan link and `git diff origin/main`.
   - `reviewer`: always, on the full `git diff origin/main` every round.
   - `security`: when the diff touches `crypto.rs`, `keyring.rs`, `security.rs`, `accounts.rs` or `migrations/`, or adds or changes a Tauri command.
   - `verifier`: when `src/` changed, with the criteria only the real app can show.
3. Every high or medium finding, every blocking security finding and every failed verifier criterion → `test`, one finding at a time.
   - First list all of them except the security ones in the plan comment's Progress list, as `test` does. Then a fresh session has them all.
   - Security findings stay in this session. GitHub only ever says "a security finding".
4. Keep the low findings for `pr`. Don't fix them. The security agent's nits stay in this session.

Nothing high or medium → `docs`.

`door:docs` ticket:
- Skip the `verifier`.
- Run `reviewer` and `security` on the diff. Security asks only whether publishing it exposes a weakness, a secret or private data.
- Send any finding to `docs` (the doc-writer) instead of `test`.
- Nothing high or medium → `pr`.
