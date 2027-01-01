# Database

Schema detail for backend work. The rules (location, permissions, migrations, immutability) are in `CLAUDE.md` under Database. The schema is in `src-tauri/migrations/`.

## Security

- `key_wraps` holds the data key wrapped by the master password (one `password` row, enforced by a unique index) and by each unused recovery code (`recovery` rows). Each row stores its own salt and Argon2id parameters.
- `app_meta.data_key_id` names the matching keyring item.
- `accounts.account_number` and `routing_number` are `nonce || ciphertext` BLOBs. They are required and can't be edited.

## Accounts

- `accounts.kind` is `checking` or `savings` (a `CHECK`). Accounts made before 0007 are `checking`.
- `accounts.name` is unique ignoring ASCII case (index `accounts_name`, 0014). `accounts.rs` also ignores the case of other letters.
- `accounts.owner` is `NOT NULL`. `accounts.rs` requires it on every add and edit. An older account with no owner holds `''`.
  - An owner that another account has, ignoring case, is saved in that account's spelling.
- Deleting an account (`accounts::delete`) is a hard delete in one transaction.
  - It deletes `raw_transactions` and `imports` for the account first (`raw_transactions.account_id` has no cascade), then the `accounts` row.
  - `transaction_categories` and `nickname_matches` cascade from the raw rows.
  - `categories` and nicknames stay.
  - The last account can't be deleted.

## Imports

- `imports` has one row per imported file (`format` `ofx`, `qfx` or `csv`), also when every row was a duplicate.
- `imports.csv_layout_id` stays updatable so deleting a layout can set it NULL (`ON DELETE SET NULL`).
  - `expected_balance_cents` and `balance_check` are also not guarded by `imports_raw_no_update`.
  - Every other column is guarded.
- `file_balance_check` is the CSV running-balance check. It is always `notChecked` for OFX/QFX.
- A mapped CSV transaction ID is stored as `fitid`, the bank's category as `bank_category`, the CSV line as `original_row` (for OFX/QFX, the full `STMTTRN` block). `(account_id, fitid)` is unique where `fitid` is not null.
- Dedupe and cross-format rules: [importing.md](importing.md).

## CSV layouts

`csv_layouts` holds one saved mapping per `header_fingerprint` (unique): each header name with whitespace collapsed and lowercased, joined with `\n` (`csv_import::fingerprint`). Columns are zero-based indexes. A `CHECK` allows one `amount_column` or a `debit_column`/`credit_column` pair, not both.

## Backup settings

`app_meta` holds these keys. Behaviour: [backup.md](backup.md).
- `backup_folder`: the chosen folder. Absent means `<data dir>/backups`.
- `backup_keep`: automatic backups kept, 1-365, default 14.
- `last_daily_backup`: local date, `YYYY-MM-DD`, of the last successful daily backup.

## Release and update settings

All in `app_meta`, plain text:

- `last_run_version`: the app version that last opened the database, set after migrations succeed.
- `release_notes_since`: the version to show notes after. It is `0.0.0` for a database from before V7. Zeni deletes it when the user closes the What's new dialog.
- `update_checks`: `on` or `off`. Absent means on.
- `update_last`: JSON `{"date":"YYYY-MM-DD","result":...}` of the last check.
- `update_dismissed`: the version whose banner the user dismissed.

## Nicknames

- `nicknames`: one row per nickname.
  - `name` is unique ignoring case.
  - `enabled` and `stale_exempt` are 0/1.
- `nickname_rules`: `mode` (`exact`, `contains`, `regex`), `field` (`description`, `memo`) and `pattern`, trimmed. `ON DELETE CASCADE` from `nicknames`.
- `nickname_matches`: derived, one row per raw transaction with the winning rule.
  - `ON DELETE CASCADE` from both `raw_transactions` and `nickname_rules`, so reverting an import or deleting a rule removes its rows.
  - Raw rows are never changed.
- `nicknames::rebuild` rebuilds `nickname_matches` in full, in one SQL transaction, after any nickname or rule create, update or delete.
- `commit_import` fills `nickname_matches` for the new rows only (`nicknames::match_import`).
- A restore brings it back with the database.
- `app_meta.nickname_stale_days`: days before a nickname is stale. Absent means 90.
- Matching and precedence: [nicknames.md](nicknames.md#when-several-rules-match).

## Categories

Added in `0006_categories.sql`. Guide: [categories.md](categories.md). Design: [ADR 0001](adr/0001-derived-effective-category-and-polled-job-slot.md).

- `categories`: `name` (unique ignoring case, 1-40 characters), `description` (0-200), `kind` (`spending`, `income` or `transfer`), `sort_order` and `built_in`.
  - `built_in` is 0/1. `built_in = 1` marks a locked row.
  - At most one built-in row is a transfer. The partial unique index `categories_one_built_in` enforces it, on `built_in WHERE built_in = 1 AND kind = 'transfer'`.
  - The migration seeds 22 starter rows.
  - `card_payment` (0/1, added in `0015_budget.sql`) marks a transfer category that counts as spending on the Budget page. `categories.rs` clears it for any other kind.
    - The migration marks the user's transfer category named Credit card payment (any case). If none has that name, it marks the starter row, id 22, when it is still a transfer.
    - It recreates `categories_out_of_date_update` around that update, so model builds stay up to date.
- Built-in category: `0008_transfer_links.sql` adds **Account transfer** (kind `transfer`, `built_in = 1`).
  - If a category was already named Account transfer (any case), the migration first renames it to `Account transfer (<id>)`. It keeps the kind, description and rows.
  - The backend refuses to rename, re-describe, change the kind of or delete a built-in row.
  - Every picker, the model's category list and the build examples hide it.
- `nicknames.default_category_id`: optional. `ON DELETE SET NULL`.
- `transaction_categories`: at most one row per raw transaction (`ON DELETE CASCADE`, so a revert removes it).
  - It holds `user_category_id`, `model_category_id`, `model_build_id`, `model_reviewed`, `note` (1-500 characters or NULL) and `updated_at`.
  - A category delete sets its columns to NULL.
  - It never holds a nickname default.
- `model_builds`: one row per build.
  - `name` is `zeni-<id>`.
  - `sent` is the JSON body sent to Ollama's `/api/create`.
  - A partial unique index allows at most one `active` row.
- Built-in spending categories: `0010_tax_tip_categories.sql` adds **Sales tax** and **Tip**, and `0011_discount_category.sql` adds **Discount** (`kind = spending`, `built_in = 1`, at the end of `sort_order`).
  - Existing categories with those names (any case) are renamed to `<name> (<id>)` first.
  - The backend refuses to edit or delete them. They stay in pickers and the model's list. Only the built-in transfer is hidden.
  - Adding one marks existing model builds out of date.
- `effective_categories` (view): per raw transaction, with these columns:
  - `category_id`: the built-in Account transfer when the row is in a linked pair, else user, else the enabled winning nickname's default, else model.
  - `set_by`: `transfer`, `user`, `nickname`, `model` or NULL.
  - `reviewed`: always 1 for transfer, user and nickname.
  - `model_build_id`, `note` and `nickname`.
  - `linked_with`: the other row's `raw_transaction_id` in a linked pair, else NULL.
  - Migrations `0008` and `0010` rebuilt it. It finds the transfer category by `built_in = 1 AND kind = 'transfer'`.
  - Every reader uses it.
- Triggers `categories_out_of_date_insert`, `_update` and `_delete` set `out_of_date = 1` on every build after any category change.
- `nicknames::rebuild` clears the model columns of rows whose enabled winning nickname has a default.
- `app_meta` keys:
  - `ollama_port` (absent means 11434)
  - `ollama_base_model` (absent means none)
  - `ollama_receipt_model` (the model that reads receipts for AI fill; absent means none)
  - `auto_categorize` (absent means on, `0` off)
  - `build_examples` (examples per category, 1-20). Absent means 5.
  - `build_over_window` (`1` builds use every example past Ollama's window, `0` trims to it). Absent means off.

## Budget

Added in `0015_budget.sql` and `0016_budget_plans.sql`. Guide: [budget.md](budget.md).

- `budget_months`: one row per month that has its own budget. `month` is `YYYY-MM`.
  - `budget::month` adds the row and copies the bills and planned amounts the first time a month is opened.
  - It adds nothing when no earlier month has bills or a planned amount above zero, or while an account has no owner.
- `budget_bills`: one row per bill. Columns:
  - `month`: `ON DELETE CASCADE`.
  - `name`: 1 to 100 characters.
  - `bill_type`: `need` or `want`.
  - `owner`: the owner's name as text. `accounts::update` renames it when no other account has the old name.
  - `amount_cents`: 0 or more.
  - `category_id`: `ON DELETE SET NULL`. `categories::delete` moves the bills first when the user picks a replacement.
- `budget_plans`: what an owner plans to save or earn in a month. One row per `month`, `owner` and `kind` (the primary key). Columns:
  - `month`: `ON DELETE CASCADE`.
  - `owner`: the owner's name as text. `accounts::update` renames it with the bills, and adds the amounts when the new name already has one.
  - `kind`: `savings` or `income`.
  - `amount_cents`: 0 or more. No row means nothing planned. A 0 isn't copied to a new month.
- Real amounts, the planned split and Unplanned are computed on read, never stored.

## Transfer links

Added in `0008_transfer_links.sql`. Behaviour: [importing.md](importing.md#transfers-between-your-accounts).

- `transfer_links`: `outflow_id` (the negative row), `inflow_id`, `status`, `created_at` and `updated_at`.
  - `outflow_id` and `inflow_id` both reference `raw_transactions` with `ON DELETE CASCADE`, so a revert or an account delete removes its links. They can't be equal.
  - `status` is `suggested`, `linked`, `unlinked` or `dismissed` (a `CHECK`).
  - `UNIQUE (outflow_id, inflow_id)`: one row per pair, whatever its status.
- `raw_transactions_amount` on `raw_transactions (amount_cents, posted_date)` (`0009_transfer_amount_index.sql`) serves the matching lookup (`ledger::transfer_pool`), used by the import and the one-time scan.
- A raw row is in at most one `linked` pair: partial unique indexes on `outflow_id` and on `inflow_id` where `status = 'linked'`.
- Statuses: **suggested** (found, not acted on), **linked** (a transfer, from import or by you), **unlinked** (you said it isn't one), **dismissed** (a suggestion whose row is linked to another row).
- The import writes only `linked`, `suggested` and `dismissed`, and never changes a pair that already exists. Only the user writes `unlinked`.
- The matching plan is the pure `transfers::plan`.
- `transfers::link_pair` is the one place that links a pair. It dismisses every suggested pair sharing one of its rows.
- `app_meta.transfer_auto_link`: `0` off, `1` on. Absent means on. When off, the import saves every candidate as suggested and links nothing.
- `app_meta.transfer_scan_done`: `1` once the Transfers page scan has checked every row. Absent means not yet. Zeni writes it after the last batch only, so a cancelled scan runs again.
- Raw rows are never changed. A restore brings the links back with the database.

## Attachments

Added in `0013_attachments.sql`.

- `attachments`: one row per attached file. Columns:
  - `raw_transaction_id`: `ON DELETE CASCADE`, indexed. A revert or an account delete removes the rows.
  - `name`: the file's name when attached.
  - `kind`: `image` or `pdf`.
  - `extension`: the stored file's extension.
  - `size_bytes`: the file size.
- The file is `attachments/<id>.<extension>` next to `zeni.db`. The database holds no file content.
- Zeni deletes the files when it removes the rows, and all of them on erase.
- Raw rows are never changed. Backups hold the folder with the database.

## Transaction lines

Added in `0012_transaction_lines.sql`.

- `transaction_lines`: a row with no lines is unsplit. Columns:
  - `raw_transaction_id`: `ON DELETE CASCADE`, so a revert or an account delete removes the lines.
  - `position`: the order shown. `UNIQUE (raw_transaction_id, position)`.
  - `name`: 1 to 100 characters.
  - `amount_cents`: in the transaction's direction, so 499 for 4.99 on a purchase. Negative is a discount.
  - `category_id`: `ON DELETE SET NULL`, indexed.
- Saving replaces the whole set of a row's lines. The raw row and its category overlay are never changed.
- The Discrepancy (bank amount's size minus the lines' sum) is computed on read, never stored.
