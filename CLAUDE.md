@AGENTS.md

# Zeni

Personal finance desktop app: Tauri 2, Rust + sqlx/SQLite backend, TypeScript + React frontend, pnpm.

## Rules

- Keep types in dedicated type modules, separate from logic: Rust in `src-tauri/src/types*`, UI in `src/types/`. Exception: the shadcn CLI owns and regenerates `src/components/ui/` and `src/hooks/use-mobile.ts`.
- Do not add a dependency (Cargo or npm) without asking first.
- Store and compute money as integer cents. Never use floats for money.
- Never modify raw imported data.
- Encrypt only account and routing numbers; everything else is plain text by design (scope: `docs/security.md`). Encrypt and decrypt only through `crypto.rs`.
- Never log, `Debug`-print or put in an error message a key, password, recovery code or account/routing number. Types holding them do not derive `Debug`.
- Prefer mature, well-documented libraries.
- Stop and ask at marked checkpoints.
- One branch per ticket, `t<issue>-<one or two words>`, from the latest `origin/main`, in its own worktree (the one exception: the never-merged `evidence` branch of UI snapshots). PRs target `main`, close their ticket (`Closes #<n>`), and carry exactly one `door:` label. Versions are cut at release from the largest door merged since the last tag: `door:one-way` (irreversible, or a major UX shift: dropping data, removing or changing a feature or a setting users have) = major, `door:two-way` (can be backed out by another change) = minor, `door:none` (small, low-weight) = patch, `door:docs` never releases. Details: `.claude/factory/spine.md`.

## Workflow

Work moves through the factory: every run reads `.claude/factory/spine.md`, then its station guide in `.claude/factory/stations/`. Rules and what enforces each: `CONSTRAINTS.md`. Models per role: `.claude/factory/models.md`.

| Request | Playbook |
|---|---|
| Question or investigation, no code change | `investigate` skill |
| An idea, bug, issue (`#<issue>`), epic, or "release" | `factory` skill (runs Intake, then dispatches) |
| Switch the factory on or off | `factory-start`, `factory-shutdown` (now or drain) |
| How the factory run went | `factory-digest` skill |
| New or changed Tauri command | `add-command` skill (loaded by the Build owner) |
| Novel or high-risk technical decision | design check in `.claude/factory/stations/shape-slice.md` |

## Layout

- `src-tauri/src/`: Rust backend: `commands.rs` (thin Tauri wrappers), `db.rs` (also the shared `app_meta` read/write helpers), `types/` (one file per domain, re-exported from `types/mod.rs`), `crypto.rs` (AES-256-GCM, Argon2id, recovery codes), `keyring.rs` (Secret Service via oo7; `Keyring` trait, faked in tests), `security.rs` (setup, unlock, recover, reset, session key), `accounts.rs` (validation, encrypted insert, list, reveal), `money.rs` (`parse_amount`, the one amount parser for OFX and CSV text; the `Cents` type is in `types/money.rs`), `ofx.rs` (hand-written OFX 1.x SGML / 2.x XML parser), `csv_import.rs` (pure CSV header, mapping preview and parse, running-balance check), `csv_layouts.rs` (saved CSV layouts: mapping validation, CRUD), `imports.rs` (two-step import: preview holds the parsed file in `AppState.pending_import`, then commit or cancel; dedupe, cross-format suspects, balance check, revert), `transactions.rs` (paged list query), `backup.rs` (`VACUUM INTO` backups, retention, daily and pre-revert backups, validated restore with a safety copy, undo restore), `nicknames.rs` (matching engine, rule CRUD, stale setting; `match_import` is called by import commit), `categories.rs` (flat category list: CRUD, reorder, delete with replacement), `overlay.rs` (set a row's category and note, or many rows' category with `set_many`; reads the `effective_categories` view), `ollama.rs` (client for Ollama on `127.0.0.1` only; settings, status, download), `jobs.rs` (the single Ollama job slot polled through `job_status`; a cancel signal stops the in-flight Ollama request at once; restore awaits it), `categorize.rs` (`Categorizer` trait, categorize run, `after_import`; guarded model write), `review.rs` (unreviewed model groups), `builds.rs` (model builds, trimmed to the Ollama context window), `spending.rs` (shared spending query: transfers excluded, refunds reduce spending), `import_acceptance_tests.rs` (V3 acceptance tests over the fixtures), `version.rs` (`APP_VERSION`, semver parse), `startup.rs` (runs before the UI, holds the continue-startup logic the commands call: compares last run version with the app version, takes the `pre-update` backup, then migrates; blocks on a failed backup or newer data), `updates.rs` (daily update check: one `GET` to GitHub Releases, the only call outside the machine; Ollama on `127.0.0.1` is the only other network call), `release_notes.rs` (parses the built-in `CHANGELOG.md`)
- `src-tauri/migrations/`: SQL migrations
- `src-tauri/deb/postrm`: `.deb` post-remove script; on purge it only prints where the data is. `src-tauri/icons/zeni-icon.svg`: the app icon source (the `-alt-` SVGs are unused backups); regenerate PNGs with `pnpm tauri icon`
- `.github/workflows/`: `ci.yml` (workflow `CI`: `scripts/check.sh integration` plus `pnpm tauri build` on pull requests; a `light` pull request, per `scripts/check.sh scope`, runs only the script, board, worktree, run log and tally self-tests), `intake.yml` (workflow `Intake`: adds `state:intake` to a newly opened issue with no `state:` label), `door.yml` (workflow `Door`: exactly one `door:` label per PR) and `release.yml` (on a `v*.*.*` tag: `scripts/release-check.sh`, build the `.deb`, `gh release create`); first-party `actions/*` only
- `CHANGELOG.md`: `## Unreleased` on top (each PR adds its `- ` bullet there), then one `## <version>` heading per version, newest first; the Release station renames `## Unreleased` to the version. The release notes and the in-app What's new dialog read it and skip `## Unreleased`
- `src-tauri/tests/fixtures/`: fake OFX/QFX/CSV files; their README lists the expected import results
- `samples/`: three consecutive fake months (OFX, QFX, CSV) for manual testing in a dev build; never use real exports
- `src/`: React UI (`pages/`, `components/`, `lib/`, `hooks/`). `components/app-shell.tsx` shows `pages/setup.tsx` or `pages/unlock.tsx` instead of the app until `security_status` is `unlocked` (`hooks/use-security-status.ts`). `components/import-controls.tsx` holds import, import history and revert on the Transactions page and opens `csv-mapping-dialog.tsx` (built on `csv-mapping-form.tsx`) or `duplicate-review-dialog.tsx`; `components/csv-layouts-card.tsx` lists, edits and deletes saved layouts in Settings; `components/backup-card.tsx` is the Backups card in Settings (folder, retention, back up now, restore); `pages/unlock.tsx` offers Undo restore after a restore; `pages/nicknames.tsx` is the Nicknames page; `components/rename-dialog.tsx` (right-click Rename it on Transactions) and the Nicknames card in Settings use `components/nickname-rule-fields.tsx`; `pages/categories.tsx` (list, drag reorder with `category-form.tsx`, `category-delete-dialog.tsx`), `pages/review.tsx` (with `components/review-group-section.tsx` and `review-row.tsx`), `components/categorize-dialog.tsx` and `category-select.tsx` (set a category and note), `categorize-actions.tsx` and `categorize-banner.tsx` (Categorize now, Recategorize all, job banner on Transactions), `ollama-card.tsx` (Settings; with `model-builds-section.tsx` and `auto-categorize-switch.tsx`), `hooks/use-job-status.ts` (polls `job_status`), `text-size-card.tsx` (Settings) with `hooks/use-text-size.ts` (root font size, localStorage `zeni.textSize`, Ctrl shortcuts); `pages/startup-problem.tsx` (backup failed, newer data; `hooks/use-startup-status.ts`), `components/update-banner.tsx` (`hooks/use-update-status.ts`), `components/about-card.tsx` (Settings > About: version, update check) and `release-notes-dialog.tsx`; `lib/money.ts` formats integer cents
- `src/types/`: UI types (`command.ts`, `ui.ts`, `router.ts`); `src/types/bindings/` is generated by ts-rs and committed
- `src/components/ui/`: shadcn components; they import `cn` from the `cn` package
- `scripts/`: dev scripts; `seed-dev.sh` (fake 1,200-row OFX) and `verify/` (`run.ts` driver, `preflight.sh`, used by the `verify-zeni` skill); `release-check.sh` (release gate: tag matches the app version and `CHANGELOG.md` has its section; self-test `release-check.test.sh`); `check.sh` is the verification gate (`check.test.sh` self-tests it; what it enforces: `CONSTRAINTS.md`); `snapshot.html` + `src/snapshot.ts` are the dev-only mocked-IPC entry for snapshots (not in the release build)
- `tools/factory-board/`: the factory board, a local live page of the factory on `127.0.0.1` (Node built-ins only, never shipped); its `*.check.js` self-checks run in `scripts/check.sh fast`
- `plans/`: `ROADMAP.md` (epics by name, product preferences) and the PRDs of versions released before the factory spine (history; new specs live in epic issue bodies)
- `docs/`: user guides (`verify.md` covers driving the real app with tauri-driver; `install.md` covers install, update, uninstall and required checks; `categories.md` covers Ollama, review and builds; `text-size.md`); `architecture.md` (component and flow diagrams), `workflow.md` (agent workflow diagrams), `glossary.md` (domain terms), `database.md` (schema detail), `adr/` (architecture decisions, `0001` is the effective-category and job-slot design; when to write one: `adr/README.md`)
- `.claude/`: `factory/` (`spine.md` read first by every run; `stations/` one guide per station; `guides/` backend, UI, pipeline and docs guides the Build owner loads, and `verify.md` for the verifier subagent it spawns; `models.md` the model sheet; `watchdog.md` the watchdog session's brief; `tools/tally.py` session cost tally, per model from the Prices table in `models.md`, self-test `tally.test.sh`; `tools/runlog.py` the only writer of `runs.tsv`, self-test `runlog.test.sh`; `tools/worktree-check.sh` the run-start worktree check, self-test `worktree-check.test.sh`), `agents/` (the five `review-*` seats), `skills/` (`factory`, `factory-start`, `factory-shutdown`, `factory-digest`, `investigate`, `add-command`). Local factory state, shared by every worktree and never committed: `$(git rev-parse --git-common-dir)/factory/` (`light.json`, `runs.tsv`, `run.json`, `private.md`, `retros/`, `digests/`)

## Commands

Run Rust commands in `src-tauri/`.

- Dev: `pnpm tauri dev`
- Test: `pnpm test` and `cargo test`
- Lint: `cargo fmt --check && cargo clippy --all-targets -- -D warnings`
- Checks (repo root, `scripts/check.sh`): `fast` (policy, `pnpm exec tsc`, fmt, clippy); `task [--rust <filter>]... [--ts <path>]...` (fast plus those tests); `integration [--evidence snapshots/t<issue>/evidence.yaml]` (fast, full tests, bindings freshness, the script self-tests, optional evidence manifest); `fresh <evidence.yaml>` (`FRESH` only if the manifest is the branch's ticket's, the tree is unchanged since it and every result passed; lists `OPEN` runtime criteria); `scope` (`light` or `full`, which checks CI runs). Self-test: `scripts/check.test.sh`
- Release build: `pnpm tauri build`
- App version: `version` in `src-tauri/Cargo.toml` and `package.json` must be equal; the release tag `v<version>` must match it. A new version adds its `CHANGELOG.md` section.
- CI: the `CI` workflow (`.github/workflows/ci.yml`) runs on pull requests to `main` and pushes to `main`, with `ZENI_DEPS_APPROVED=1 ZENI_SUPPRESSIONS_APPROVED=1 scripts/check.sh integration`. `scripts/check.sh scope` prints `light` when every changed file is under `docs/`, `plans/`, `.claude/`, `tools/factory-board/`, `LICENSE` or a root `*.md` other than `CHANGELOG.md`, else `full`; a `light` pull request skips the toolchain, integration and `.deb` steps and runs only the script, board, worktree, run log and tally self-tests; pushes to `main` are always `full`
- UI snapshot (with `pnpm dev` running; `ZENI_VITE_PORT` for a port other than 1420): `scripts/snapshot.sh '<page>' <out.png>`, for example `scripts/snapshot.sh 'snapshot.html#/settings' snapshots/settings.png`; it mocks IPC with `src/lib/snapshot-fixtures.ts`
- Regenerate bindings: `cargo test export_bindings`; commit the changes in `src/types/bindings/`

## Database

- Lives at `~/.local/share/com.sherlock64.zeni/zeni.db`. The folder is 0700 and the file 0600; keep it that way.
- Debug builds (`pnpm tauri dev`) use `~/.local/share/com.sherlock64.zeni/dev/zeni.db` and tag keyring items `zeni-dev`, so dev runs never touch the user's real data. Test erase, restore and migrations only there or in temp-dir tests; never point a dev build at the real database.
- Migrations live in `src-tauri/migrations/` and run on startup. A migration that rebuilds a table other tables reference starts with `-- no-transaction` and runs `PRAGMA foreign_keys = OFF` before its own `BEGIN` (see `0004_csv_import.sql`); dropping the table with foreign keys on cascade-deletes the child rows.
- Never edit an applied migration; add a new one.
- Imported data is never updated: triggers abort every `UPDATE` on `raw_transactions` and on the file-read columns of `imports`. Reverting an import hard-deletes it and its rows.
- `AppState.db` is a `RwLock` that a restore swaps; `security::pool` returns a clone of the pool, so never hold the lock across an `await`.
- Tables, columns, triggers and `app_meta` keys: `docs/database.md`.

<!-- gortex:communities:start -->
## Codebase Overview (generated by Gortex)

- **Languages:** rust (primary), , bash, contract, css, gitignore, go, html, image, javascript, js, json, markdown, sql, toml, ts, tsx, typescript, yaml
- **Entry points:** `src-tauri/build.rs`, `src-tauri/src/main.rs`
- **Most-referenced symbols:** `click` (548 usages), `AppError` (475 usages), `getAttribute` (223 usages), `TS` (211 usages), `Debug` (210 usages), `Default` (167 usages), `query` (129 usages), `Serialize` (119 usages), `Button` (114 usages), `run` (114 usages)
- **Graph size:** 8015 nodes, 56567 edges
- **Breakdown:** 92 builtins, 97 columns, 75 constants, 29 contracts, 343 docs, 429 fields, 371 files, 1763 functions, 30 generic_params, 11 images, 997 imports, 5 interfaces, 780 locals, 5 macros, 162 methods, 6 migrations, 29 modules, 77 packages, 1256 params, 2 strings, 13 tables, 393 types, 1050 variables

## MANDATORY: Use Gortex MCP tools instead of Read/Grep/Glob

Gortex is running as an MCP server. You **MUST** prefer graph queries over file reads on every task in this repo — `search_symbols`, `find_usages`, `get_symbol_source`, `get_editing_context`, `smart_context`, `edit_symbol` / `edit_file` / `rename_symbol` / `batch_edit`. Hook posture is configurable; follow every Gortex hook instruction even when `Read` / `Grep` / `Glob` remain callable. The full per-tool catalog loads via `tools/list` — not restated here.

### Calibration: the graph narrows scope, source confirms behavior

The mandate above stands — but graph queries *narrow scope*, they do not *replace reading the implementation*. The graph tells you **where** the logic lives and **what** connects to it; the source tells you **how** it behaves. For the symbol you are about to change or depend on, read its full body with `get_symbol_source` — do not act on a one-line summary alone.

Be especially deliberate with **behavior-critical code** — database migrations, retry / fallback / error-recovery paths, compatibility shims, concurrency-sensitive sections, and the tests that pin them. For these, call `get_symbol_source` and read the real implementation; never pass `compress_bodies:true`, which elides exactly the branches that carry the risk. Reserve compressed bodies and graph summaries for breadth (surveying many symbols); use full source for the few you are about to commit to.

## Required workflow (every task on this repo)

These are not suggestions — run each step at the trigger.

1. Confirm the daemon is up with `index_health` (cheap liveness + scope). Call `graph_stats` only when you actually need node/edge counts or `per_repo` orientation — it returns a large payload and can block during warmup.
2. If `total_nodes` is 0, **call** `index_repository` with `"."` before anything else.
3. In multi-repo mode, **call** `get_active_project` to check scope; use `set_active_project` to switch.
4. Open a non-trivial task with `smart_context` for orientation. For a single known symbol or file, go straight to `search_symbols` / `get_symbol_source` — don't front-load `smart_context` before every read.
5. Before editing a file, **call** `get_editing_context` on it first.
6. Before changing any function signature, **call** `verify_change` to catch broken callers and interface implementors (cross-repo).
7. For any refactor, **call** `get_edit_plan` then `batch_edit` to apply atomically.
8. Verify with the project's real build/test. Reserve `check_guards` for guard-relevant changes and `get_test_targets` to find the tests covering a substantive change — not mechanically after every edit.

<!-- gortex:communities:end -->
