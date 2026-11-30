# Pipeline

For changes in `.github/workflows/`, `scripts/check.sh`, `scripts/release-check*` or `.deb` packaging.

## How it works
- `ci.yml` (`CI`): pull requests and pushes to `main`. A `Scope` step runs `scripts/check.sh scope`; `light` skips toolchain, integration and `.deb`. Otherwise: apt deps, Rust, Node, pnpm, `pnpm build`, then `ZENI_DEPS_APPROVED=1 ZENI_SUPPRESSIONS_APPROVED=1 scripts/check.sh integration`; PRs also run `pnpm tauri build`. Checkout uses `fetch-depth: 0` (check.sh needs the merge base). No `paths:` filter, so the required check always reports.
- `release.yml`: on `v*.*.*` tags. `scripts/release-check.sh` fails if the tag differs from `Cargo.toml` or `CHANGELOG.md` lacks the version. `gh release create` runs last. Only this job gets `contents: write`; no caches.
- `door.yml`: exactly one `door:` label per PR. `intake.yml`: labels new issues.
- `src-tauri/deb/postrm` never deletes user data.

## Hard limits (a change that breaks one is wrong)
- Nothing that costs money or needs a paid plan.
- GitHub-hosted `ubuntu-24.04` runners only.
- First-party `actions/*` only, pinned to a major version.
- No external services or build tools (Docker Hub, Codecov, Turborepo, release bots, hosted caches).
- `permissions: contents: read` at workflow level; wider only on the job that needs it, with a why comment. `persist-credentials: false`.
- No secrets beyond `GITHUB_TOKEN`; no caches in a job with a write token.

## Fixing a failing run
1. `gh pr checks <pr>` → `gh run view <run-id> --log-failed`.
2. Reproduce locally with the same command before editing.
3. Fix the cause once. Never weaken a gate: no `continue-on-error`, no new skips or overrides.

## Checks
- `scripts/release-check.test.sh` after touching the release gate; `scripts/check.test.sh` after touching `check.sh`.
- A workflow edit is proven only by a run on GitHub; name the job and step to watch in the PR body.
