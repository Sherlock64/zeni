# Constraints

Every rule a change to Zeni works under, paired with what enforces it. A rule a check can enforce becomes a check; a new rule tries a check first, and a rule whose mistake can no longer happen is deleted. `scripts/check.sh` runs the policy rows (base is `git merge-base HEAD origin/main`; uncommitted and untracked files count). Self-test: `scripts/check.test.sh`.

## Product rules (`CLAUDE.md`)

| Rule | Enforced by | Override |
|---|---|---|
| Applied migrations are never edited | policy: any file under `src-tauri/migrations/` at base that is modified, deleted or renamed | none |
| Migration numbers are unique | policy: two files under `src-tauri/migrations/` with the same number prefix | none |
| No dependency added or removed without asking | policy: an added or removed dependency line in `src-tauri/Cargo.toml` or `package.json` (noted in `task`, failed in `fast` and `integration`) | `ZENI_DEPS_APPROVED=1` |
| No new lint or test suppressions | policy: an added `#[allow(`, `#![allow(`, `#[ignore` in Rust, or `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `.skip(`, `.only(`, `it.todo(` in `src/` (`src/components/ui/`, `src/types/bindings/` exempt) | `ZENI_SUPPRESSIONS_APPROVED=1` |
| Money is integer cents, never floats | policy: no `f32`/`f64` in `src-tauri/src/` (a non-money float marks its line `// float-ok: <why>`); judgment (code review) for UI arithmetic and `formatCents` | the marker |
| No code comments | policy: a `//` or `/*` in `src-tauri/src/*.rs`, `src/**/*.{ts,tsx,css}`, or a `#` comment line in `*.sh`, `*.yml`, `*.toml`, fails as `comment <file>:<line>`. Exempt: `src/types/bindings/`, `src/components/ui/`, `src/hooks/use-mobile.ts`, `src-tauri/migrations/`, shebangs, `# shellcheck`, `@ts-expect-error`, `@ts-ignore`, `eslint-disable`, `biome-ignore`, `prettier-ignore`, `/// <reference`, `@vitest-environment`, `float-ok`, and `///` docs on ts-rs exported items. A trailing `#` in shell is not detected | none |
| Amounts are parsed only by `money::parse_amount` | policy: no `checked_mul(100)` in `src-tauri/src/` outside `money.rs` | none |
| The UI calls the backend only through `src/lib/commands.ts` | policy: no `@tauri-apps/api/core` import elsewhere in `src/` | none |
| Colours come from theme tokens | policy: no Tailwind palette colour or `#rrggbb` in `src/**/*.tsx` outside `src/components/ui/` | none |
| No stray debug output in the UI | policy: no `console.log` in `src/` | none |
| UI tests answer commands from the one fake backend (`src/lib/fake-backend.ts`) and assert what the user sees | policy: no `vi.mock("@/lib/commands"` in `src/` | none |
| UI tests poll inside act(...) | policy: no `vi.waitFor(` in `src/` (use RTL `waitFor`) | none |
| UI queries go stale only through `invalidate(change)` in `src/lib/query-keys.ts` | policy: no `invalidateQueries(` in `src/` outside `src/lib/` | none |
| `query!` SQL matches the schema the migrations build; the build needs no database | `cargo sqlx prepare --check` (`fast`, before clippy and tests) against a throwaway database built from `src-tauri/migrations/`; the committed `src-tauri/.sqlx/` cache builds offline | none |
| Formatted, lint-clean, type-checks | `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `pnpm exec tsc` | none |
| Tests pass | `cargo test`, `pnpm test` (filtered in `task`, full in `integration`); `integration` also runs CI's script self-tests, `scripts/check.test.sh` and `scripts/release-check.test.sh` | none |
| ts-rs bindings are committed and fresh | `integration`: `cargo test` must not change `src/types/bindings/` | none |
| Raw imported data is never modified | database triggers abort every `UPDATE` on `raw_transactions` and the file-read columns of `imports` (tested in `db.rs`, `imports.rs`); judgment (security review) for `DELETE` beyond revert | none |
| Types live in type modules, apart from logic | policy: no top-level `type X =`, `interface X` or inline `}: {` parameter type in `src/` outside `src/types/` (`src/components/ui/`, `src/hooks/use-mobile.ts` and tests exempt), and no top-level `pub struct`, `pub enum` or `pub type` in `src-tauri/src/` outside `types/` (`keyring.rs` and the test-only `testkit.rs` allowlisted) | none |
| Encrypt only account and routing numbers, only through `crypto.rs` | judgment (security review) | — |
| Never log or expose a key, password, recovery code or account number; such types don't derive `Debug` | judgment (security review) | — |
| Prefer mature, well-documented libraries | judgment (code review, on any approved dependency) | — |
| Tests build raw rows with the test kit, so a new column is one edit | policy: no `INSERT INTO raw_transactions` in test code (a file's `#[cfg(test)]` block onward, or `import_acceptance_tests.rs`) outside `testkit.rs`, `db.rs` and `imports::imports_schema_protects_raw_rows` | none |
| Transactions are read through the ledger, whose one function decides the account scope | policy: no `MIN(id) FROM accounts` in `src-tauri/src/` outside `ledger.rs` | none |
| The network is reached only through the two ports (GitHub release check, Ollama on 127.0.0.1) | policy: no `reqwest::` in `src-tauri/src/` outside `ollama.rs` and `updates.rs` | none |
| "Today" and "now" are read only through the clock port (`clock.rs`), so tests can fix them | policy: no `'now'` string literal in `src-tauri/src/` | none |
| Database folder 0700, files 0600 | tests in `db.rs` | none |
| Verification never touches real data: debug build only, throwaway data folder, never the real database or the non-dev keyring item | `scripts/verify/preflight.sh` refuses a real data folder, a non-debug binary or a missing tool; `run.ts` fails if the real database's hash changed; self-test `scripts/verify/preflight.test.sh` (run by `integration`) | none |

Only the user approves an override, and only for the exact dependency or suppression they approved. A green `scripts/check.sh` never replaces security review.
