# Architecture

How Zeni's parts fit together. Security details: [security.md](security.md). Schema: [database.md](database.md).

## Code map

Where each part lives. Rules for working in an area: [backend-guide.md](backend-guide.md), [database-guide.md](database-guide.md), [ui-guide.md](ui-guide.md) and [ci-guide.md](ci-guide.md).

### Rust backend (`src-tauri/src/`)

- `commands.rs` (thin Tauri wrappers)
- `db.rs` (also the shared `app_meta` read/write helpers)
- `types/` (one file per domain, re-exported from `types/mod.rs`)
- `crypto.rs` (AES-256-GCM, Argon2id, recovery codes)
- `keyring.rs` (Secret Service via oo7)
  - The `Keyring` trait is faked in tests.
- `security.rs` (setup, unlock, recover, reset, session key)
- `accounts.rs` (validation, encrypted insert, list, reveal, delete with its pre-delete backup)
- `money.rs` (`parse_amount`, the one amount parser)
  - `Cents` is in `types/money.rs`.
  - Guide: [backend-guide.md](backend-guide.md).
- `ledger.rs` (every transaction read, one filter and account scope)
  - Guide: [backend-guide.md](backend-guide.md).
- `testkit.rs` (shared Rust test kit: database, keyring, raw rows)
- `clock.rs` (`Clock` port, the only system date and time read)
- `ofx.rs` (hand-written OFX 1.x SGML / 2.x XML parser)
- `csv_import.rs` (pure CSV header, mapping preview and parse, running-balance check)
- `csv_layouts.rs` (saved CSV layouts: mapping validation, CRUD)
- `imports.rs` (two-step import, all per account)
  - Preview holds the parsed file in `AppState.pending_import`, then the user commits or cancels.
  - It picks the account: an OFX/QFX file's number via `accounts::find_by_number`, else the chosen one, else `NeedsAccount`.
  - It also does dedupe, cross-format suspects, the balance check and revert.
- `transactions.rs` (paged list query)
- `backup.rs` (zip backups of a `VACUUM INTO` copy and the attachments folder, `.db` and `.zip` names, retention, daily, pre-revert and pre-delete backups, validated restore with a safety copy, undo restore)
- `nicknames.rs` (matching engine, rule CRUD, stale setting)
  - Import commit calls `match_import`.
- `categories.rs` (flat category list: CRUD, reorder, delete with replacement)
- `budget.rs` (budget months and bills: copy a month on first open, add, change and delete a bill, planned and real totals, spending with no bill)
  - It reads spending from `ledger.rs`.
  - `budget/plans.rs` holds planned savings and income per owner, their real amounts, the planned split and Unplanned.
  - `BudgetMonthRequest.owners` limits every number and row to those owners. Spending goes by the account's owner.
- `overlay.rs` (set a row's category and note, or many rows' category with `set_many`)
  - It reads the `effective_categories` view.
- `ollama.rs` (`OllamaClient` port, settings, status, download)
  - The client talks to Ollama on `127.0.0.1` only.
  - `read_image` sends one picture with a JSON schema. It also holds the receipt model list and `set_receipt_model`.
- `receipts.rs` (`read_receipt_page`: reads one receipt picture as a job and returns lines)
  - It parses amounts with `money::parse_printed` and checks that the lines add up.
  - It stores nothing. The UI keeps the lines as a draft.
- `jobs.rs` (the single job slot polled through `job_status`, shared by Ollama jobs, receipt reads and the transfer scan)
  - `start_when_free` queues one job as `waiting` until the slot frees.
  - A cancel signal stops the in-flight Ollama request at once.
  - Restore awaits the job and drops a waiting job.
- `categorize.rs` (`Categorizer` trait, categorize run, `after_import`)
  - Its model write is guarded.
- `review.rs` (unreviewed model groups)
- `builds.rs` (model builds, trimmed to the Ollama context window)
- `spending.rs` (shared spending query: transfers excluded, refunds reduce spending)
- `lines.rs` (split a transaction into lines)
  - `save` replaces a row's whole set in one transaction.
    - It validates names, amounts and categories.
    - It refuses a $0.00 row and a linked transfer.
    - It dismisses a suggested link.
  - `list` reads the lines back.
  - `ledger.rs` computes the Discrepancy. Nothing stores it.
- `attachments.rs` (attach, list, read, open and remove receipt files)
  - It checks each file's content type and the 20 MB limit before it copies the file into the `attachments/` folder.
  - Revert, account delete and erase call it to delete the files.
  - `backup.rs` uses its `folder`.
- `transfers.rs` (transfer links)
  - Pure `plan` matching.
  - `match_import`, the import step, runs inside the import transaction.
  - `link_pair` is shared with the Transfers page.
  - The `transfer_auto_link` setting.
  - The Transfers page's scan job (`start_transfer_scan`) runs in batches of 500 and sets `transfer_scan_done`.
  - The paged list and link/unlink.
  - `link_rows` links a pair picked by hand on the Search tab. It refuses same-account, same-sign, already-linked and missing rows.
- `import_acceptance_tests.rs` (V3 acceptance tests over the fixtures)
- `version.rs` (`APP_VERSION`, semver parse)
- `startup.rs` (runs before the UI and holds the continue-startup logic the commands call)
  - It compares the last run version with the app version, takes the `pre-update` backup, then migrates.
  - It blocks on a failed backup or newer data.
- `updates.rs` (`ReleaseSource` port)
  - It runs the daily update check.
  - The check is one `GET` to GitHub Releases, the only call outside the machine.
  - Ollama on `127.0.0.1` is the only other network call.
- `release_notes.rs` (parses the built-in `CHANGELOG.md`)

### React UI (`src/`)

- `components/app-shell.tsx` shows `pages/setup.tsx` or `pages/unlock.tsx` instead of the app until `security_status` is `unlocked` (`hooks/use-security-status.ts`)
  - Unlocked, it shows `components/nav-rail.tsx` (the rail, the navigation pane, Ctrl+B and opening on hover) beside the page, on the side from `hooks/use-sidebar-position.ts`.
  - For Top and Bottom it shows `components/nav-bar.tsx` instead. `components/nav-parts.tsx` holds what the rail and the bar share.
  - `components/nav-pane-resizer.tsx` is the grip on the pane's edge. It saves the width in rem through `hooks/use-nav-pane-width.ts` (localStorage `zeni.navPaneWidth`).
  - It also mounts `components/command-palette.tsx` (Ctrl K, the list of pages, Settings tabs and actions) while `hooks/use-command-palette.ts` is on (localStorage `zeni.commandPalette`).
  - A palette action opens its page, then `hooks/use-palette-action.ts` hands it to the component that owns the button.
- `components/transaction-filters.tsx` holds the Transactions filters and Sort by menu (with Clear filters)
  - `pages/transactions.tsx` shows it in a right sidebar at `xl` (Hide/Show filters) or in a Filters dialog below `xl`
- `components/import-controls.tsx` holds import, import history and revert on the Transactions page. It opens:
  - `import-dialog.tsx` (picks the account, and asks for one when a CSV or an unmatched OFX/QFX needs it)
  - `csv-mapping-dialog.tsx` (built on `csv-mapping-form.tsx`)
  - `duplicate-review-dialog.tsx`
  - `account-dialog.tsx` for an unmatched OFX/QFX file, prefilled with its account number
- `components/csv-layouts-card.tsx` lists, edits and deletes saved layouts in Settings
- `components/transfers-card.tsx` is the Transfers card in Settings (the automatic-linking switch)
- `pages/transfers.tsx` is the Transfers page: tabs for Suggested, Linked, Unlinked and Dismissed, Link and Unlink buttons, and the scan's progress or waiting state from `hooks/use-job-status.ts`
  - Suggested loads more as you scroll, the other tabs page
- `components/transfer-search.tsx` is the Search tab of the Transfers page: the Sent and Received selection card and the search table that links a hand-picked pair
- `components/transaction-attachments.tsx` is the Attachments section of an open Transactions row (Attach…, file list, remove)
  - `attachment-viewer-dialog.tsx` shows a file with zoom and PDF paging (`lib/pdf.ts`, `hooks/use-attachment-url.ts`)
- `components/backup-card.tsx` is the Backups card in Settings (folder, retention, back up now, restore)
- `pages/unlock.tsx` offers Undo restore after a restore
- `pages/nicknames.tsx` is the Nicknames page
- `pages/budget.tsx` is the Budget page
  - `components/owners-menu.tsx` is the Owners dropdown. The page sends the ticked names in `BudgetMonthRequest.owners`.
  - `components/budget-summary.tsx` is the top bar: Spent, Saved, Income, the planned split and Unplanned.
  - `components/plan-card.tsx` is the Savings or the Income card.
  - `components/amount-field.tsx` is an amount that saves in place, in those cards and in the table.
  - `components/budget-table.tsx` lists the bills by category and saves changes made in a row.
  - `components/bill-dialog.tsx` adds, changes and removes a bill.
  - `components/needs-budget-dialog.tsx` lists the spending with no bill, from `BudgetMonth.needsBudget`. Its Categorize link opens Transactions with filters in the address (`lib/transactions-search.ts`).
- `components/rename-dialog.tsx` (right-click Rename it on Transactions) and the Nicknames card in Settings use `components/nickname-rule-fields.tsx`
- Categories and Ollama:
  - `pages/categories.tsx` (list, drag reorder, with `category-form.tsx` and `category-delete-dialog.tsx`)
  - `pages/review.tsx` (with `components/review-group-section.tsx` and `review-row.tsx`)
  - `components/categorize-dialog.tsx` and `category-select.tsx` (set a category and note)
  - `components/category-pill.tsx` (the pill that shows a category name, with the Needs review mark)
  - `categorize-actions.tsx` and `categorize-banner.tsx` (Categorize now, Recategorize all, job banner on Transactions)
  - `ollama-card.tsx` (Settings, with `model-builds-section.tsx` and `auto-categorize-switch.tsx`)
  - `receipt-model-section.tsx` (receipt model picker and recommended list in the Ollama card)
  - `transaction-details.tsx` (the open row: lines, attachments, AI fill status and the replace confirm) with `hooks/use-receipt-fill.ts` (reads a file page by page, stop, retry upside down)
  - `lib/receipt-image.ts` and `lib/pdf.ts` (scale a picture, render PDF pages)
  - `hooks/use-job-status.ts` (polls `job_status`)
- `text-size-card.tsx` (Settings) with `hooks/use-text-size.ts` (root font size, localStorage `zeni.textSize`, Ctrl shortcuts)
- `components/primary-color-card.tsx` (Settings) with `hooks/use-primary-color.ts` (the presets, sets `--primary`, localStorage `zeni.primaryColor`)
  - `components/custom-color-dialog.tsx` picks a custom colour, with `react-colorful`, a hex field and a preview.
- `components/layout-card.tsx` (Settings, the Inset page, Expand on hover and Command palette switches and the Position choice) with `hooks/use-inset-page.ts` (localStorage `zeni.insetPage`), `hooks/use-hover-expand.ts` (localStorage `zeni.hoverExpand`) and `hooks/use-sidebar-position.ts` (localStorage `zeni.sidebarPosition`)
- `components/logo-card.tsx` (Settings > System, the Logo opens choice) with `hooks/use-logo-target.ts` (localStorage `zeni.logoTarget`)
  - `components/zeni-logo.tsx` draws the logo and its link, which opens the chosen page. The rail, the navigation pane and the bar use it.
- `lib/nav-items.ts` lists the pages with their names and icons, for the rail, the bar, the command palette and Logo opens
- `hooks/saved-setting.ts` keeps one choice in localStorage and tells every reader when it changes
  - The layout, command palette and logo hooks use it.
- `pages/startup-problem.tsx` (backup failed, newer data) with `hooks/use-startup-status.ts`
- `components/update-banner.tsx` with `hooks/use-update-status.ts`
- `components/about-card.tsx` (Settings > System: version, update check) and `release-notes-dialog.tsx`
- `lib/money.ts` formats integer cents

### Everything else

- `src-tauri/migrations/`: SQL migrations
- `src-tauri/deb/postrm`: `.deb` post-remove script. On purge it only prints where the data is.
- `src-tauri/icons/zeni-icon.svg`: the app icon source.
  - The `-alt-` SVGs are unused backups.
  - `components/nav-rail.tsx` draws the same two paths inline, in the primary colour. Change both together.
  - Regenerate PNGs with `pnpm tauri icon`.
- `.github/workflows/`: first-party `actions/*` only.
  - `ci.yml` (workflow `CI`) runs `scripts/check.sh integration` plus `pnpm tauri build`.
    - It also runs on pushes to `main`, so its cargo cache holds the release build.
    - A `light` pull request, per `scripts/check.sh scope`, runs only the release-check and script self-tests.
  - `door.yml` (workflow `Door`) requires exactly one `door:` label per PR.
  - `release.yml` runs on a `v*.*.*` tag: `scripts/release-check.sh`, build the `.deb`, `gh release create`.
- `CHANGELOG.md`: one `## <version>` heading per version, newest first.
  - Each PR adds a fragment `changelog.d/<n>.md` instead.
  - The release gathers the fragments under the new version and deletes them.
  - The release notes and the in-app What's new dialog read it and skip any `## Unreleased`.
- `src-tauri/tests/fixtures/`: fake OFX/QFX/CSV files. Their README lists the expected import results.
- `samples/`: three consecutive fake months (OFX, QFX, CSV) for manual testing in a dev build. Never use real exports.
- `src/types/`: UI types (`command.ts`, `ui.ts`, `router.ts`). ts-rs generates `src/types/bindings/` and it is committed.
- `src/components/ui/`: shadcn components. They import `cn` from the `cn` package.
- `scripts/`: dev scripts
  - `seed-dev.sh` (fake 1,200-row OFX)
  - `verify/` (`run.ts` driver, `preflight.sh`, used by the `verify-zeni` skill)
  - `release-check.sh` (release gate), with self-test `release-check.test.sh`
    - The tag matches the app version.
    - `CHANGELOG.md` has its section.
    - No fragment is left in `changelog.d/`.
  - `check.sh` is the verification gate. `check.test.sh` self-tests it. What it enforces: `CONSTRAINTS.md`.
  - `snapshot.html` and `src/snapshot.ts` are the dev-only mocked-IPC entry for snapshots. The release build excludes them.
- `plans/`: `ROADMAP.md` plans major new features. It holds ideas, not strict rules.
- `docs/`:
  - User guides: `verify.md` (drive the real app with tauri-driver), `install.md` (install, update, uninstall and required checks), `categories.md` (Ollama, review and builds), `budget.md` (months and bills), `text-size.md`.
  - `architecture.md` (component and flow diagrams), `glossary.md` (domain terms), `database.md` (schema detail).
  - `backend-guide.md`, `database-guide.md`, `ui-guide.md`, `ci-guide.md` (rules for working in each area).
  - `docs-guide.md` (how docs and skill files are written).
  - `adr/` (architecture decisions). When to write one: `adr/README.md`.

## Components and data

```mermaid
flowchart LR
  subgraph Shell["Tauri 2 shell (one desktop window)"]
    direction LR
    subgraph UI["React UI (src/)"]
      Pages["Pages: setup, unlock, accounts,<br/>transactions, review, nicknames,<br/>categories, budget, settings"]
      Router["TanStack Router"]
      Query["TanStack Query"]
      Cmds["Typed command layer<br/>src/lib/commands.ts<br/>+ ts-rs bindings (src/types/bindings/)"]
      Router --> Pages
      Pages --> Query --> Cmds
    end
    subgraph Rust["Rust backend (src-tauri/src/)"]
      Wrappers["commands.rs<br/>thin Tauri wrappers"]
      Security["security.rs<br/>setup, unlock, recover, reset"]
      Crypto["crypto.rs"]
      Keyring["keyring.rs"]
      Accounts["accounts.rs"]
      Import["Import pipeline<br/>ofx.rs, csv_import.rs, csv_layouts.rs,<br/>imports.rs, nicknames.rs"]
      Tx["transactions.rs"]
      Ledger["ledger.rs<br/>transaction reads, account scope"]
      Backup["backup.rs"]
      Cat["Categories<br/>categories.rs, overlay.rs, review.rs,<br/>spending.rs"]
      Budget["budget.rs"]
      Jobs["jobs.rs<br/>one job slot (AppState.jobs)"]
      Run["categorize.rs, builds.rs"]
      Start["startup.rs, version.rs<br/>pre-update backup"]
      Updates["updates.rs, release_notes.rs<br/>update check, CHANGELOG.md notes"]
      Oll["ollama.rs<br/>client, 127.0.0.1 only"]
      Wrappers --> Security & Accounts & Import & Tx & Backup & Cat & Budget & Run & Jobs
      Run --> Jobs & Oll
      Oll --> Jobs
      Backup -- "stop_and_wait" --> Jobs
      Security --> Crypto & Keyring
      Accounts --> Crypto
      Tx & Cat & Budget & Run & Import --> Ledger
    end
    Cmds -- "invoke (IPC)" --> Wrappers
  end
  subgraph Data["Where data lives"]
    DB[("SQLite zeni.db<br/>raw imports: imports, raw_transactions (never updated)<br/>derived: accounts, CSV layouts, nicknames, categories, budgets, model builds, settings")]
    OSK[("OS keyring<br/>Secret Service: data key")]
    BK[("Backup folder<br/>timestamped zip archives")]
    OL[("Ollama on this computer<br/>127.0.0.1:port")]
    GH[("GitHub Releases<br/>daily update check, the only call outside this computer")]
  end
  Oll --> OL
  Updates --> GH
  Accounts & Import & Tx & Security & Cat & Run & Ledger --> DB
  Keyring --> OSK
  Backup --> BK
  Start --> Backup
  Backup --> DB
```

## Main flows

### Setup and unlock

```mermaid
sequenceDiagram
  actor User
  participant UI as React UI
  participant BE as Rust backend
  participant KR as OS keyring
  participant DB as SQLite
  UI->>BE: security_status
  alt first run
    User->>UI: master password, checking account
    UI->>BE: complete_setup
    BE->>DB: password-locked data key, account
    BE->>KR: save data key
    BE-->>UI: recovery codes
  else keyring holds the key
    BE->>KR: read data key
    BE-->>UI: unlocked
  else keyring locked or missing
    User->>UI: master password or recovery code
    UI->>BE: unlock (or recover)
    BE->>DB: open the password-locked data key
    BE-->>UI: unlocked
  end
```

### Import: preview, then commit

```mermaid
sequenceDiagram
  actor User
  participant UI as Transactions page
  participant BE as imports.rs
  participant DB as SQLite
  User->>UI: pick an account (or none), then an OFX, QFX or CSV file
  UI->>BE: import_file(accountId)
  alt OFX or QFX
    BE->>BE: account number matches an account: that account (picked one ignored)
  end
  alt no account yet (CSV, or OFX/QFX matching none)
    BE-->>UI: needsAccount (OFX/QFX: number to prefill the new-account form)
    Note over BE: file held in AppState.pending_import
    User->>UI: pick or create the account
    UI->>BE: choose_import_account(accountId)
  end
  BE->>BE: parse (CSV: saved layout or mapping dialog)
  BE->>DB: read earlier rows of that account (duplicates, balance)
  BE->>BE: import plan (pure): suspects
  BE-->>UI: summary, suspected duplicates, balance check
  Note over BE: parsed file held in AppState.pending_import
  alt commit
    User->>UI: confirm (after duplicate review)
    UI->>BE: commit_import
    BE->>DB: one transaction: read earlier rows again
    BE->>BE: import plan (pure): new rows, duplicates, balance check
    BE->>DB: insert import + new raw transactions, match nicknames
  else cancel
    UI->>BE: cancel_import (pending import dropped)
  end
```

### Startup and update check

```mermaid
sequenceDiagram
  participant UI as React UI
  participant ST as startup.rs
  participant DB as SQLite
  participant BK as Backup folder
  participant UP as updates.rs
  participant GH as GitHub Releases
  ST->>DB: read last run version
  alt data from a newer Zeni
    ST-->>UI: newerData, nothing opened or changed
  else older data
    ST->>BK: pre-update backup
    alt backup failed
      ST-->>UI: backupFailed, Retry or Continue without backup
    else backed up
      ST->>DB: migrate, store the app version
    end
  else same version
    ST->>DB: migrate (no-op)
  end
  ST->>UP: ready, launch check (once a day, if on)
  UP->>GH: GET latest release
  UP-->>UI: update banner when newer
```

### Backup and restore

```mermaid
sequenceDiagram
  actor User
  participant UI as Settings, Backups card
  participant BE as backup.rs
  participant DB as SQLite
  participant BK as Backup folder
  User->>UI: Back up now (also daily, before a revert and before an account delete)
  UI->>BE: back_up_now
  BE->>BK: zip a VACUUM INTO copy with the attachments, apply retention
  User->>UI: Restore a backup
  UI->>BE: pick_restore_file, restore_backup
  BE->>BE: validate the file (zip or old .db)
  BE->>BK: safety copy of the current database
  BE->>DB: swap in the restored attachments and database, then lock
  BE-->>UI: unlock screen if the keyring lacks its key, with Undo restore
```

### Categorize

The UI polls `job_status`. There are no Tauri events. One job runs at a time. Why: [ADR 0001](adr/0001-derived-effective-category-and-polled-job-slot.md). Guide: [categories.md](categories.md).

```mermaid
sequenceDiagram
  actor User
  participant UI as Transactions page
  participant BE as categorize.rs
  participant J as jobs.rs
  participant OL as Ollama (127.0.0.1)
  participant DB as SQLite
  User->>UI: Categorize now (or an import commits)
  UI->>BE: start_categorize
  BE->>J: start (Busy if a job runs)
  J-->>UI: JobStatus (running)
  loop each row, until done or cancelled
    BE->>OL: /api/chat with the category list as a schema enum
    OL-->>BE: category name
    BE->>DB: guarded write (skipped if user- or nickname-set)
    BE->>J: progress
  end
  BE->>J: outcome (summary) into last
  loop about every 500 ms while running
    UI->>J: job_status
    J-->>UI: JobStatus
  end
  User->>UI: Dismiss
  UI->>J: clear_job_outcome
```

The `effective_categories` view gives every reader the same answer: user, else nickname default, else model.
