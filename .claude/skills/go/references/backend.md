# Backend

For changes in `src-tauri/`: commands, shared types, bindings, build config.

## Shape
- `lib.rs` `setup` puts `db::connect` in `AppState` (`types/state.rs`): `db` (a `RwLock` a restore swaps), `session` (data key once unlocked), `pending_import`, `backup`, `jobs`, `clock`. Startup never panics over the database; the UI shows the error.
- Commands are registered in `generate_handler!`. `commands.rs` holds thin `#[tauri::command]` wrappers over plain functions; queries live in `db.rs` or the domain module.
- `pub` only if another module calls it.
- Read transactions with their effective categories only through the ledger (`ledger.rs`: `rows`, `totals`, `count` under one `LedgerFilter`); a read covers the accounts its `AccountScope` names (all by default). The account an import goes into is never guessed: an OFX/QFX file's own number (`accounts::find_by_number`) beats the one picked in the dialog, and a file with neither waits as `ImportStep::NeedsAccount` until `choose_import_account`. Single-row category lookups stay in their modules.
- Keep decisions pure: a plan function takes loaded rows and returns what to do, with no database; a thin shell loads the rows, applies the plan and owns the transaction and errors (`imports::plan_rows`, `plan_suspects`). Table-test the plan; the shell keeps a smoke test.
- Reach the network only through the ports `OllamaClient` (`ollama.rs`) and `ReleaseSource` (`updates.rs`); behaviour tests use their fakes, only adapter tests open a socket.
- Read time only through the clock (`AppState.clock`, the port in `clock.rs`), never SQL `'now'` or `chrono` elsewhere; tests set `testkit::FixedClock`.
- Domain types go in `types/<domain>.rs`, re-exported from `types/mod.rs`.
- App version lives only in `src-tauri/Cargo.toml` (and `package.json`); `tauri.conf.json` has none.
- New or changed command, request, response or `AppError` → `/add-command`.

## Money
- `Cents` (`types/money.rs`) with checked ops. Parse amount text only with `money::parse_amount`. No floats.

## Security
- `crypto.rs` is the only place that encrypts, decrypts or runs Argon2id. Encrypt only account and routing numbers.
- Secrets in `Zeroizing` buffers, like `DataKey`. Types holding them don't derive `Debug`.
- New SQL uses `sqlx::query!`/`query_as!`/`query_scalar!` (checked at compile time against `src-tauri/.sqlx`), unless it truly can't be fixed text; optional filters are nullable binds (`?n IS NULL OR ...`), a chosen sort is `CASE` terms (`ledger.rs`). Changed or new `query!` → `cargo sqlx prepare` in `src-tauri/` (with `DATABASE_URL` pointing at a migrated scratch database) and commit `.sqlx/`. Other modules move to `query!` when touched.
- Bind every SQL value (`query!` arguments, `.bind()`, `QueryBuilder::push_bind`). No `format!` SQL.
- `capabilities/default.json` permissions stay `[]`; the file picker runs Rust-side (`app.dialog()`). Keep the CSP minimal.
- New data dirs via `db::create_private_dir` (0700); user-data files 0600.
- `keyring.rs` holds the `Keyring` trait; tests use `FakeKeyring` in `security.rs`.

## Tests
- One test per behaviour at the module's `pub fn`. Assert returned values and rows, not which calls were made.
- Build test data with the test kit (`testkit.rs`): `TestDb` for the database and fake keyring, `.row()` for raw rows, `.import(file)` for a fixture import. No hand-written `INSERT INTO raw_transactions` in tests (policy; schema tests in `db.rs` and `imports::imports_schema_protects_raw_rows` are exempt).
- Money parsing and totals need a `proptest` property test as well as examples (`testkit::proptest_config`: failure persistence off). A property failure becomes an example test with its smallest input.
- Parser and import tests read `src-tauri/tests/fixtures/`; keep its `README.md` in sync when a fixture changes.
- Changed types → `cargo test export_bindings`, commit `src/types/bindings/`.
