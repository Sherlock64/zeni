# Importing bank files

Zeni imports OFX, QFX and CSV files. Each file goes into one account: a checking or savings account you add on the Accounts page. Zeni works out which account from the file, or asks you.

## Import a file

1. Download an OFX, QFX or CSV file from your bank's website.
2. Open **Transactions** and click **Import file**.
3. In the **Import a file** dialog, pick the account the file belongs to, then click **Choose file** and pick the file.
   - Zeni selects the account when you have only one.
   - For an OFX or QFX file, the file decides the account (see [Which account a file goes into](#which-account-a-file-goes-into)).
4. For a CSV file Zeni hasn't seen before, map its columns (see [CSV files](#csv-files)).
5. If Zeni finds possible duplicates, answer each one (see [Possible duplicates from another format](#possible-duplicates-from-another-format)).

Zeni shows a summary with:

- how many transactions it added and how many duplicates it skipped
- the result of the balance check
- when they apply, how many rows were not posted, how many you skipped in review, and the result of the running-balance check
- the account the file belongs to, when it differs from the one you picked

Zeni rejects a file, and stores nothing, when:

- it does not end in `.ofx`, `.qfx` or `.csv`,
- it is larger than 10 MiB,
- an OFX or QFX file holds no bank statement, or more than one,
- an OFX or QFX file has no account number (`ACCTID`), so Zeni can't tell which account it is for,
- an OFX or QFX file's currency is not US dollars,
- a CSV file has no header row, or a row has a different number of columns than the header,
- a required value, such as a date or amount, is missing or not valid.

For a CSV file the error names the line, for example "Line 7: Amount 0.00500 isn't a whole number of cents." When the file was read with a saved layout, the error adds "If the saved layout is wrong, edit it in Settings > CSV layouts."

## Which account a file goes into

- **OFX or QFX:** the file's account number decides. Spaces in the number don't matter. If an account on the Accounts page has that number, the file goes into it, even if you picked a different account in the dialog.
- **OFX or QFX with no match:** Zeni opens the new-account form with the file's account number filled in, and imports the file into the account you save there. The account you picked is not used. Closing the form cancels the import and stores nothing.
- **CSV:** the account you picked. If you have more than one account and pick none, Zeni asks for one before it looks at the columns. A CSV file has no account number, so Zeni never matches it.
  - When the file's header matches a saved layout that all earlier imports used for one account, the dialog preselects that account. Change it if this file belongs elsewhere.
  - With several accounts or none yet, nothing is preselected.

The import dialog also has a **Create account** button, even when you already have accounts. It opens the new-account form and selects the account you save.

Matching uses the account number only. When you add an account, Zeni checks whether it already has the account and routing numbers. If it does, Zeni returns that account and adds nothing. A name that another account has is refused first, even with the same numbers.

Each account keeps its own transactions. Duplicate checks, possible duplicates and the balance check look only at earlier imports into the same account, so the same file imported into two accounts is not a duplicate. The import history shows the account each import went into.

## CSV files

A CSV file must start with a header row and use commas between columns. Values may be in double quotes.

### Map the columns

The first time you import a CSV file with a given header, Zeni asks which column holds what. It picks likely columns from the header names. Check them and change any that are wrong.

Required:

- **Posted date** and its **Date format**.
- **Description**.
- **Amount**: either **One signed column** (negative for money out) or **Debit and credit columns**.

Optional: **Transaction ID**, **Memo**, **Transaction type**, **Running balance**, **Posting status** and **Bank category**. Each column can hold only one role.

The preview shows the first rows as Zeni reads them with your mapping, and the first problem on each row. Enter a **Layout name**, for example your bank's name, and click **Save and import**. Zeni saves the mapping as a layout and imports the file.

- If Zeni rejects the file, it saves nothing. Fix the mapping or click **Cancel**.
- Clicking outside the dialog doesn't close it.

The next file with the same header imports straight away with the saved layout. Header names match regardless of case and extra spaces.

### Dates

| Format | Example | Notes |
|---|---|---|
| `MM/DD/YYYY` | `10/03/2026` | Month and day need two digits. |
| `M/D/YYYY` | `10/3/2026` | One or two digits for month and day. |
| `YYYY-MM-DD` | `2026-10-03` | |
| `DD/MM/YYYY` | `03/10/2026` | Day and month need two digits. |

The date must exist: `02/29/2027` rejects the file.

### Amounts

- An amount may start with `-`, `$`, `-$` or `$-`, and may have up to 5 decimal places.
- It must be a whole number of cents. `-18.40000` and `$12.5` are fine. `12.345` and `0.00500` reject the file.
- Thousands separators are not allowed: `1,200.00` rejects the file.
- With debit and credit columns, Zeni ignores the sign. The debit is money out and the credit is money in.
  - An empty cell counts as zero.
  - A row with both empty rejects the file.

### Posting status

When you map a **Posting status** column, Zeni imports only rows whose status is `Posted` (any case). It skips every other row, including pending ones and rows with an empty status, and counts them as "not posted" in the summary. Zeni doesn't check skipped rows' dates or amounts.

### Saved layouts

Open **Settings** to see your saved layouts under **CSV layouts**.

- Each layout shows the account its imports went into: the account name, **Several accounts**, or **No account yet**.
- Click **Edit** to rename a layout or change its mapping. Changes apply to the next file you import with that header.
- Click **Delete** and confirm to forget a layout. The next file with that header asks you to map its columns again.

Editing or deleting a layout never changes transactions you already imported.

If the same header means something different in another file, the saved layout is still used. Edit it in Settings first.

## Duplicates

You can import overlapping date ranges. Zeni skips transactions it already has:

- A transaction with a bank ID is a duplicate if an earlier import into the same account, or an earlier row in the same file, has the same ID. For OFX and QFX the ID is the `FITID`. For CSV it is the column mapped as **Transaction ID**.
- A transaction without a bank ID is a duplicate if an earlier import into the same account has one with the same date, amount and description. Zeni keeps two identical rows in the same file, because they are usually two real purchases.

A file whose transactions are all duplicates is still recorded in the import history.

If your bank changes its transaction IDs between downloads, Zeni does not recognise re-imported rows. Revert the import, edit the layout in Settings so **Transaction ID** is **Not mapped**, and import again.

## Possible duplicates from another format

The same transaction in a CSV file and in an OFX or QFX file can have different IDs and descriptions. Before it stores anything, Zeni compares each new row with rows from earlier imports into the same account in the other format (CSV against OFX or QFX, or the reverse). A row is a possible duplicate when the amount is exactly the same and the dates are at most 2 days apart.

When Zeni finds any, it opens **Check possible duplicates** with each pair: the row from this file and the row already imported. For each pair choose:

- **Yes, duplicate (skip it)**: Zeni doesn't import the row. The summary counts it as skipped in review.
- **No (import it)**: Zeni imports the row.

Answer every pair, then click **Confirm and import** to store the file.

- Click **Cancel** to store nothing.
- Clicking outside the dialog doesn't close it.

When there are no possible duplicates, the file imports straight away.

When you cancel the mapping or the review, Zeni shows "Nothing was stored."

## Transfers between your accounts

Money you move from one account to another shows up twice: as money out of one account and money in to the other. After each import, Zeni looks at the new rows and links a pair when it is clearly one transfer.

A new row and another row are a candidate pair when:

- they are in two different accounts,
- their amounts are exactly opposite (one out, one in, the same cents, never zero),
- they are posted on the same day or one day apart, and
- neither row is already in a linked transfer.

A pair is **linked** only when each row is the other's only candidate. Linked rows show the **Account transfer** category and don't count as spending. A **Linked to <account>** badge replaces who set the category.

A row with two or more possible other sides links nothing. Zeni saves each possible pair as **suggested** instead.

Zeni checks only the rows of the import you just made, once. An import never rescans older rows and never changes a pair that already exists. So an unlinked pair stays unlinked when a later import brings a matching row. When Zeni links a pair, it dismisses any suggested pair that shares one of its rows.

Automatic linking is the **Link transfers automatically on import** switch in the **Transfers** card in **Settings**, on by default. When it is off, every candidate pair is saved as suggested and nothing links.

Reverting an import or deleting an account removes the links it had. Linking only adds the link. It never changes raw imported rows.

### The Transfers page

The **Transfers** page (in the rail, after Review) lists every pair with its amount and both sides (account, date and description). Its tabs are **Suggested**, **Linked**, **Unlinked** and **Dismissed**, each with a count, and **Search**, which has no count.

- **Suggested** pairs have a **Link** button (the pair becomes linked) and an **Unlink** button (it becomes unlinked). Suggested pairs load as you scroll.
- **Linked** pairs have an **Unlink** button.
- **Unlinked** pairs have a **Link** button. If either row is already in another linked pair, Zeni refuses and shows an error.
- **Dismissed** pairs are suggestions that lost to a linked pair, so they have no button.
- Other tabs page through their rows, 25, 50 or 100 at a time.

#### Search tab

The **Search** tab links a pair you pick yourself, including pairs the automatic rule never suggests: rows days apart, or amounts that differ, such as a wire that arrives minus a fee.

- A card at the top has two equal halves, **Sent** and **Received**. Each shows the row you picked (description, amount, account and date) or "Nothing picked". Click a half to make it the one being searched.
- Below the card, the table lists only the active half's rows. **Search sent** shows money out and **Search received** shows money in.
  - Filter it by account (All accounts or one).
  - Filter it by description (contains, any case).
  - Filter it by amount (part of the amount, sign ignored: `99` finds $995.00 and $99.50).
  - Filter it by a date range (first and last day both included).
  - It loads 25 rows at a time, newest first.
- Click a row to pick it. Picking a row moves the search to the other half if that half is still empty.
  - Click the picked row again to clear it.
- Rows already in a linked pair stay in the table, greyed out with a **Linked** label, and can't be picked.
- **Link as transfer** is enabled once both halves are picked. It shows how far apart the two rows are, such as "3 days apart · amounts differ by $5.00" or "same amount". **Clear** empties the card.
- A pair linked here may have different amounts and dates.
  - Other Suggested pairs that share one of its rows become Dismissed.
  - If the pair already has a saved record (Suggested or Unlinked), that record becomes Linked. Otherwise Zeni saves a new linked record.
  - The pair shows on the **Linked** tab, and both rows show **Account transfer**.

Zeni refuses a pair, with an error, when:

- the two rows are in the same account
- both rows are sent or both are received (zero-amount rows count as neither)
- either row is already linked
- either row no longer exists, for example after a revert or an account delete

When you open the page, Zeni scans every saved row once. It suggests pairs that were imported before this version or were missed.

- The scan runs as a background job. The page shows **Scanning** with a count until it finishes.
- A scan that is already running or was already done starts nothing.
- If another job is running, the scan waits its turn and the page says **Waiting its turn**.
- Other jobs can't start while the scan runs.
- The scan only suggests pairs. It never links one.
- A stopped scan starts again from the beginning next time, without duplicating pairs.

Linking or unlinking changes the categories and spending shown elsewhere. It never changes the raw rows.

## Balance check

Most bank files include the account balance on a given date. For a CSV file with a **Running balance** column, that is the balance on the newest posted row. Zeni compares it with the balance it expects. That is the balance from the most recent earlier import into the same account dated on or before this file's balance date, plus every transaction posted between the two dates. So importing the same file again passes, and a different file with the same date but a different balance doesn't match.

| Result | Meaning |
|---|---|
| **Balance check passed** | The bank's balance matches what Zeni expected. |
| **Balance doesn't match** | The bank's balance differs from what Zeni expected. Transactions are probably missing, for example from a gap between two downloads. Zeni still imports the file. |
| **First balance recorded** | No earlier import has a balance to compare with. Later imports are checked against this one. |
| **Balance not checked** | The file has no balance. |

## Running-balance check

For a CSV file with a **Running balance** column, Zeni also checks the file itself: each posted row's balance must equal the previous posted row's balance plus its amount. Zeni works out from the dates whether the file lists the newest or the oldest row first. It runs this check before it skips duplicates.

| Result | Meaning |
|---|---|
| **Running balance check passed** | Every posted row's balance adds up. |
| **Running balances don't add up** | A row's balance doesn't equal the previous balance plus its amount, or a posted row has no balance. Rows may be missing or changed. Zeni still imports the file and flags it in the import history. |

The summary shows no running-balance result when no balance column is mapped or no row is posted.

## Import history and reverting

Click **Import history** on the Transactions page to see every import, newest first, with its row count and balance check results.

To undo an import, click **Revert** next to it and confirm. Zeni permanently deletes that import and every transaction it added.

- Zeni backs up your data first. If that backup fails, it reverts nothing.
- To get the import back, import the same file again or restore the before-revert backup: [docs/backup.md](backup.md).
- Other imports keep the balance check result they had when you imported them.
