# Backend guide

For changes in `src-tauri/`: commands, shared types, bindings, build config.

## Shape
- `lib.rs` `setup` puts `db::connect` in `AppState` (`types/state.rs`). Its fields are `db` (a `RwLock` a restore swaps), `session` (data key once unlocked), `pending_import`, `backup`, `jobs` and `clock`.
  - Startup never panics over the database. The UI shows the error.
- Register commands in `generate_handler!`.
  - `commands.rs` holds thin `#[tauri::command]` wrappers over plain functions.
  - Queries live in `db.rs` or the domain module.
- `pub` only if another module calls it.
- Read transactions with their effective categories only through the ledger (`ledger.rs`: `rows`, `totals`, `count` under one `LedgerFilter`).
  - A read covers the accounts its `AccountScope` names (all by default).
  - Never guess the account an import goes into. An OFX/QFX file's own number (`accounts::find_by_number`) beats the one picked in the dialog. A file with neither waits as `ImportStep::NeedsAccount` until `choose_import_account`.
  - Single-row category lookups stay in their modules.
- Keep decisions pure (`imports::plan_rows`, `plan_suspects`).
  - A plan function takes loaded rows and returns what to do, with no database.
  - A thin shell loads the rows, applies the plan and owns the transaction and errors.
  - Table-test the plan. The shell keeps a smoke test.
- Reach the network only through the ports `OllamaClient` (`ollama.rs`) and `ReleaseSource` (`updates.rs`).
  - Behaviour tests use their fakes.
  - Only adapter tests open a socket.
- Read time only through the clock (`AppState.clock`, the port in `clock.rs`). Never use SQL `'now'` or `chrono` elsewhere. Tests set `testkit::FixedClock`.
- Domain types go in `types/<domain>.rs`, re-exported from `types/mod.rs`.
- The app version lives only in `src-tauri/Cargo.toml` and `package.json`. `tauri.conf.json` has none.
- New or changed command, request, response or `AppError` → the `add-command` skill.

## Money
- `Cents` (`types/money.rs`) with checked ops. Parse amount text only with `money::parse_amount`. No floats.

## Security
- `crypto.rs` is the only place that encrypts, decrypts or runs Argon2id. Encrypt only account and routing numbers.
- Secrets in `Zeroizing` buffers, like `DataKey`. Types holding them don't derive `Debug`.
- New SQL uses `sqlx::query!`, `query_as!` or `query_scalar!`, which the compiler checks against `src-tauri/.sqlx`. The exception is SQL that truly can't be fixed text.
  - Optional filters are nullable binds (`?n IS NULL OR ...`).
  - A chosen sort is `CASE` terms (`ledger.rs`).
  - Changed or new `query!` → run `cargo sqlx prepare` in `src-tauri/` (with `DATABASE_URL` pointing at a migrated scratch database) and commit `.sqlx/`.
  - Other modules move to `query!` when touched.
- Bind every SQL value (`query!` arguments, `.bind()`, `QueryBuilder::push_bind`). No `format!` SQL.
- `capabilities/default.json` permissions stay `[]`. The file picker runs Rust-side (`app.dialog()`). Keep the CSP minimal.
- New data dirs use `db::create_private_dir` (0700). User-data files are 0600.
- Every command validates its request and rejects bad input with `AppError::Validation`. Check every path that comes from the UI.
- Parsers reject oversized or malformed input without panicking.
- The network is only the GitHub update check and Ollama on `127.0.0.1`.
- Encryption is AES-256-GCM with a fresh random nonce per value. Argon2id uses a random salt, at least 19 MiB and 2 iterations. Lighter parameters only under `cfg(test)`.
- `keyring.rs` holds the `Keyring` trait. Tests use `FakeKeyring` in `security.rs`.

### Security review
Review a change for security when it does one of these:
- It touches `crypto.rs`, `keyring.rs`, `security.rs`, `accounts.rs` or `migrations/`.
- It adds or changes a Tauri command.

Check it against this section, the `CLAUDE.md` rules and [security.md](security.md). Where findings go: [docs-guide.md](docs-guide.md#public-safety).

## Tests
- One test per behaviour at the module's `pub fn`. Assert returned values and rows, not which calls were made.
- Build test data with the test kit (`testkit.rs`): `TestDb` for the database and fake keyring, `.row()` for raw rows, `.import(file)` for a fixture import. No hand-written `INSERT INTO raw_transactions` in tests. This is policy. Schema tests in `db.rs` and `imports::imports_schema_protects_raw_rows` are exempt.
- Money parsing and totals need a `proptest` property test as well as examples.
  - Use `testkit::proptest_config`, which turns failure persistence off.
  - A property failure becomes an example test with its smallest input.
- Parser and import tests read `src-tauri/tests/fixtures/`. Keep its `README.md` in sync when a fixture changes.
- Changed types → `cargo test export_bindings`, commit `src/types/bindings/`.
