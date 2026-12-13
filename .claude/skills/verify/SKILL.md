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
3. Every high or medium finding, every open `BLOCK` or `FIX-HERE` security entry for #<n> and every failed verifier criterion → `test`, one finding at a time.
   - First list all of them except the security ones in the plan comment's Progress list, as `test` does. Then a fresh session has them all.
   - Security findings go to the private findings file (`go`, Labels), not to GitHub. GitHub only ever says "a security finding".
   - Read only the file's `BLOCK` and `FIX-HERE` entries with `Source: #<n>` for this ticket and `Status: open`.
   - A reviewer row about secrets, crypto, IPC or data exposure counts as a security finding. Resume the `security` agent on that location. The agent writes the entry with its own severity and proof. Do not append it yourself. Never list it in the Progress list, the PR body or a comment.
4. Keep the low findings for `pr`. Don't fix them. The security agent's `INTAKE` entries stay open in the findings file.

Nothing high or medium and no such entry → `docs`.

`door:docs` ticket:
- Skip the `verifier`.
- Run `reviewer` and `security` on the diff. Security asks only whether publishing it exposes a weakness, a secret or private data.
- Send any finding to `docs` (the doc-writer) instead of `test`. `docs` has the reviewer and security check the fix before it commits.
- Nothing high or medium and no such entry → `pr`.
