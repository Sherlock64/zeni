# Glossary

Zeni's domain terms as the code uses them. One line each. The linked docs have the details.

## Data

- **Account**: a bank account the user adds. Zeni encrypts its account and routing numbers (`accounts.rs`).
- **Account type**: checking or savings (`AccountKind`, column `accounts.kind`). The Accounts page groups accounts by it.
- **Owner**: the label on an account that says whose it is. It groups accounts and says who pays a bill. One owner can have any number of accounts. It is required. An older account can have no owner until its next edit.
- **Delete account**: hard-deletes an account with its imports and raw transactions, after a pre-delete backup. The user can't delete the last account ([backup.md](backup.md#automatic-backups)).
- **Import**: one imported OFX, QFX or CSV file, stored as one `imports` row. Zeni keeps it even when every row was a duplicate (`imports.rs`).
- **Raw transaction**: one imported row in `raw_transactions`. Zeni never modifies it and deletes it only when the user reverts its import.
- **Revert**: hard-deletes an import and its raw transactions, after a pre-revert backup.
- **FITID**: the bank's transaction ID from an OFX/QFX `STMTTRN`. A mapped CSV transaction ID goes in the same `fitid` column. Both drive dedupe.
- **Duplicate**: a row Zeni skips because it already has it, by FITID or, without one, by date, amount and description ([importing.md](importing.md#duplicates)).
- **Suspected duplicate** (cross-format suspect): a new row that matches an earlier row from the other format by exact amount and dates at most 2 days apart. The user confirms or rejects it before commit (`SuspectedDuplicate`).
- **Pending import**: a parsed file held in `AppState.pending_import` between preview and commit or cancel.
- **Balance check**: the file's ledger balance compared with the expected balance from earlier imports. Results: `passed`, `mismatch`, `baseline` (first balance recorded) or `notChecked` (`BalanceCheck`).
- **File balance check**: the CSV running-balance check within one file. Results: `passed`, `mismatch` or `notChecked`. It is always `notChecked` for OFX/QFX (`FileBalanceCheck`).
- **CSV layout**: a saved CSV column mapping, reused for files with the same header fingerprint (`csv_layouts.rs`).
- **Header fingerprint**: a CSV header's names, each whitespace-collapsed and lowercased, joined with `\n` (`csv_import::fingerprint`).
- **Attachment**: a JPEG, PNG or PDF file, such as a receipt, that the user attaches to a transaction. Zeni keeps a copy as a plain file, with one row in `attachments` (`attachments.rs`, [transactions.md](transactions.md#attachments)).

## Transfers

- **Transfer link**: a pair of raw rows, one negative (outflow) and one positive (inflow), in two different accounts, that are the same money moving between them. It is one row in `transfer_links`, with a status of suggested, linked, unlinked or dismissed ([importing.md](importing.md#transfers-between-your-accounts)).
- **Suggested pair**: a candidate transfer link Zeni found but didn't link. Either the row had more than one possible other side, or auto-link is off.
- **Linked transfer**: a transfer link with status `linked`. Both rows show Account transfer and count as transfers in spending (`transfers.rs`).
- **Line**: one part of a split transaction, with a name, an amount in the transaction's direction (negative is a discount) and a category. It is a row in `transaction_lines` (`lines.rs`, [transactions.md](transactions.md#split-a-transaction-into-lines)).
- **Split row**: a transaction with at least one line. It shows an items badge. Its lines count in their own categories in spending.
- **Discrepancy**: the bank amount's size minus the sum of a split row's lines. Zeni computes it on read and shows it as a warning. It counts in the row's own category, so the row still totals its bank amount.

## Nicknames

- **Nickname**: a short name shown in place of a transaction's bank text. It is one row in `nicknames`, with one or more rules ([nicknames.md](nicknames.md)).
- **Rule**: a mode, a field and a pattern that decide which transactions get a nickname (`nickname_rules`).
- **Match mode**: `exact`, `contains` or `regex` (`MatchMode`).
- **Precedence**: which rule wins when several match: exact, then contains, then regex, then the longer pattern, then the older rule ([nicknames.md](nicknames.md#when-several-rules-match)).
- **Stale**: a nickname that never matched, or whose last match is more than `nickname_stale_days` before the newest transaction. Stale-exempt nicknames are never stale.

## Categories

- **Category**: one entry of the user's flat category list, with a kind ([categories.md](categories.md)).
- **Kind**: `spending`, `income` or `transfer`. It decides how the spending query counts a category (`CategoryKind`).
- **Effective category**: the category a row shows: Account transfer for a linked transfer, else set by user, else the enabled nickname's default, else the model's, else uncategorized (`effective_categories` view).
- **Set by**: who set a row's category: `transfer`, `model`, `nickname` or `user` (`SetBy`).
- **Built in**: a category the user can't edit or delete (`categories.built_in`). Account transfer is hidden from pickers and the model. Sales tax, Tip and Discount are spending categories and pickable.
- **Account transfer**: the built-in transfer category, kind `transfer`, that every row in a transfer link shows. The user can't rename, edit, delete or pick it (`categories.built_in`, [categories.md](categories.md#account-transfer)).
- **Reviewed**: a model answer the user confirmed. Rows set by the user or a nickname count as reviewed.
- **Categorizer**: the backend that picks a category for a row. The Ollama one is `OllamaCategorizer` (`categorize.rs`).
- **Base model**: the installed Ollama model chosen in Settings.
- **Model build**: an Ollama model `zeni-<number>` made from the base model, the category list and reviewed examples (`model_builds`).
- **Receipt model**: the installed Ollama model chosen in Settings to read receipt pictures (`app_meta` `ollama_receipt_model`). It is separate from the base model.
- **AI fill**: reads a receipt attachment with the receipt model and puts the lines in the split editor as a draft. Nothing is stored until the user saves ([transactions.md](transactions.md#ai-fill)).
- **Active build**: the model build used for categorizing. With none, Zeni uses the base model.
- **Categorize run**: one background "Categorize now", "Recategorize all" or post-import pass.
- **Categorize step**: the decision after each Ollama reply in a categorize run (`CategorizeStep`: save, retry, couldn't categorize or stop), from the pure `categorize::step`. It is a step, not a plan, because each depends on the last reply (#152).
- **Job slot**: the one place (`AppState.jobs`) that holds the running Ollama job (run, download or build) and the last outcome. The UI polls `job_status` ([ADR 0001](adr/0001-derived-effective-category-and-polled-job-slot.md)).

## Budget

- **Budget month**: one month's own set of bills and planned amounts, a row in `budget_months`. It starts as a copy of the latest earlier month that has bills or a planned amount above zero (`budget.rs`, [budget.md](budget.md#months)).
- **Bill**: a named amount the user plans to pay in one month, with a category, an owner and a bill type. It is a row in `budget_bills`. Zeni never matches a transaction to it.
- **Bill type**: `need` or `want` (`BillType`).
- **Planned**: the sum of the bills in a category or a month.
- **Real**: what was spent in a category in a month, by the [spending rules](categories.md#spending-rules).
- **Planned savings**, **planned income**: what an owner plans to save or earn in a month, a row in `budget_plans` (`PlanKind`).
- **Saved**: money in minus money out of an owner's savings accounts in a month, linked transfers included.
- **Received**: the money in income categories on an owner's accounts in a month.
- **Planned split**: planned needs, wants and savings as percentages of planned income, beside 50/30/20 (`PlannedSplit`).
- **Unplanned**: planned income minus planned bills and planned savings.
- **Needs budget**: the spending in a month that no bill covers, per category, with uncategorized money out last (`NeedsBudget`).
- **Card payment category**: a transfer category that counts as spending on the Budget page (`categories.card_payment`).

## Security

- **Master password**: the user's password. An Argon2id key derived from it wraps the data key.
- **Data key**: the random AES-256-GCM key that encrypts account and routing numbers. The database holds it only as key wraps. Zeni caches it in the keyring item named by `app_meta.data_key_id`, so launches can skip the master password.
- **Key wrap**: a `key_wraps` row holding the data key encrypted under the master password (`password`) or one recovery code (`recovery`).
- **Recovery code**: a one-time code of 20 Crockford base32 characters that lets the user set a new master password. Zeni deletes its key wrap once used (`crypto.rs`).
- **Keyring**: the desktop Secret Service, where Zeni caches the data key. Dev builds tag items `zeni-dev` (`keyring.rs`).

## Backups

- **Backup**: a zip archive (`.zip`) of a `VACUUM INTO` copy of the database plus the attachments folder (older backups are database-only `.db` files), kind `manual`, `daily`, `pre-revert`, `pre-delete`, `pre-update` or `safety` ([backup.md](backup.md#file-names-and-kinds)).
- **Automatic backup**: a `daily`, `pre-revert` or `pre-delete` backup. Zeni prunes only these ([backup.md](backup.md#how-many-backups-zeni-keeps)).
- **Safety copy**: the backup written just before a restore ([backup.md](backup.md#file-names-and-kinds)).
- **Restore**: replaces the database with a backup file ([backup.md](backup.md)).

## Releases

- **App version**: the semver version Zeni is built as (`version.rs`). It equals the release tag without the `v`.
- **Last run version**: the app version that last opened the database (`app_meta.last_run_version`).
- **Pre-update backup**: a backup of kind `pre-update` ("Before update"), taken before a newer version migrates the data. Zeni never prunes it ([install.md](install.md#update)).
- **Update check**: the daily request to GitHub Releases for the latest Zeni version (`updates.rs`).
- **Release notes**: a version's section of `CHANGELOG.md`, shown on its GitHub Release and in the app (`release_notes.rs`).

## Code structure

- **Cents**: the money type (`types/money.rs`): integer cents with checked arithmetic only, so an overflow is an error and never wraps.
- **Amount style**: which file format's rules `money::parse_amount` applies to amount text: `Ofx` (`+`, `.` or `,` decimal mark, up to 2 fraction digits) or `Csv` (`$`, `.` with up to 5 fraction digits that must be whole cents).
- **Test kit**: `testkit.rs`, the test-only module every Rust test builds its data with: `TestDb` (a temp database, its `AppState` and a fake keyring), the raw-row builder and the fixture import (#148).
- **Ledger**: `ledger.rs`, the one module that reads `raw_transactions` with `effective_categories`: rows, totals and count under one `LedgerFilter` (types in `types/ledger.rs`). Its functions take a connection, so a caller's transaction can use them (#149).
- **Account scope**: which accounts a ledger read covers (`AccountScope`): all accounts (the default) or one (#293).
- **Plan**: a pure decision result computed from loaded data with no I/O. A **shell** applies it. Tests use tables and no database (#150).
- **Import plan**: `imports::plan_suspects` (cross-format suspects, at preview) and `imports::plan_rows` (new rows, duplicates, review skips and the balance check, inside the commit transaction), from the statement and the account's stored rows (`ExistingRows`) (#150).
- **Shell**: the thin I/O code around a plan. It loads the plan's inputs, applies the result and keeps the transaction, error texts and order. For imports it is `import_or_review` and `import_statement` (#150).
- **Port**: a trait in front of something outside the app, with a fake for tests: `Keyring`, `Categorizer`, `OllamaClient` (`ollama.rs`), `ReleaseSource` (`updates.rs`) (#218) and `Clock` (`clock.rs`: the local date and time; `testkit::FixedClock` in tests) (#217).
- **Fake backend**: `src/lib/fake-backend.ts`, the one in-memory stand-in for the Rust commands that UI tests and snapshots share. It starts from the snapshot fixtures and keeps state, so a write shows up in the next read. `src/test-setup.ts` installs a fresh one for every UI test (#220).


## Screen layout

- **Rail**: the narrow column of icons at the side of the window that opens each page (`components/nav-rail.tsx`).
- **Bar**: the row of pages across the top or bottom of the window that replaces the rail when Sidebar position is Top or Bottom (`components/nav-bar.tsx`).
- **Navigation pane**: the panel with page names that opens over the page from the rail.
- **Command palette**: the searchable list of pages and actions that opens with Ctrl K or the `>_` button ([text-size.md](text-size.md#command-palette)).
- **Primary colour**: the colour of primary buttons, the active nav item, focus rings, the aurora and the in-app logo. The user picks a preset or a custom colour ([text-size.md](text-size.md#primary-colour)).
- **Sidebar position**: the setting that puts the navigation on the left (default) or right as a rail, or at the top or bottom as a bar ([text-size.md](text-size.md#sidebar-position)).
- **Logo opens**: the setting that picks the page the Zeni logo opens, Transactions by default ([text-size.md](text-size.md#navigation)).
- **Inset page**: the setting, on by default, that shows the page as a rounded pane beside the rail or the bar ([text-size.md](text-size.md#inset-page)).
- **Expand on hover**: the setting, off by default, that opens the navigation pane when the pointer rests on the rail ([text-size.md](text-size.md#navigation)).
