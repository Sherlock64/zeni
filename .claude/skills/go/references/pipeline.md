# Pipeline

For changes in `.github/workflows/`, `scripts/check.sh`, `scripts/release-check*` or `.deb` packaging.

## How it works
- `ci.yml` (`CI`) runs on pull requests and pushes to `main`.
  - A `Scope` step runs `scripts/check.sh scope`. On a push it runs `scope <before>`, so a docs-only merge to `main` is `light` too.
  - `light` skips toolchain, integration and `.deb`.
  - Otherwise it runs apt deps, Rust, Node, pnpm, `pnpm build`, then `ZENI_DEPS_APPROVED=1 ZENI_SUPPRESSIONS_APPROVED=1 scripts/check.sh integration`, then `pnpm tauri build`.
  - `pnpm tauri build` also runs on pushes to `main`. So the cargo cache `main` saves holds release-profile dependencies. The cache key is rustc plus `Cargo.lock`.
  - Checkout uses `fetch-depth: 0`, because `check.sh` needs the merge base.
  - There is no `paths:` filter, so the required check always reports.
- `release.yml` runs on `v*.*.*` tags.
  - `scripts/release-check.sh` fails if the tag differs from `Cargo.toml` or `CHANGELOG.md` lacks the version.
  - `gh release create` runs last.
  - Only this job gets `contents: write`. It has no caches.
- `door.yml` requires exactly one `door:` label per PR.
- `intake.yml` labels new issues.
- `src-tauri/deb/postrm` never deletes user data.

## The /go route
- `door:docs` tickets skip `test` and `implement`: plan, docs, verify (reviewer and security), pr.
- The session keeps one agent per role and resumes it with `SendMessage` (`go`, Session agents).
- The old Retries limit is gone. After a failed attempt the reviewer judges progress. A stall sets `state:needs-human`.

## Hard limits (a change that breaks one is wrong)
- Nothing that costs money or needs a paid plan.
- GitHub-hosted `ubuntu-24.04` runners only.
- First-party `actions/*` only, pinned to a major version.
- No external services or build tools (Docker Hub, Codecov, Turborepo, release bots, hosted caches).
- `permissions: contents: read` at workflow level. Go wider only on the job that needs it. Give the reason in the PR description.
- `persist-credentials: false`.
- No secrets beyond `GITHUB_TOKEN`.
- No caches in a job with a write token.

## Fixing a failing run
1. `gh pr checks <pr>` → `gh run view <run-id> --log-failed`.
2. Reproduce locally with the same command before editing.
3. Fix the cause once. Never weaken a gate: no `continue-on-error`, no new skips or overrides.

## Checks
- Run `scripts/release-check.test.sh` after touching the release gate.
- Run `scripts/check.test.sh` after touching `check.sh`.
- Only a run on GitHub proves a workflow edit. Name the job and step to watch in the PR body.
