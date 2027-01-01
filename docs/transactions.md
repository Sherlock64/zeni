# Transactions

**Transactions** lists every payment in and out of your accounts, newest first. Each row shows its date, description, account, category and amount, and the balance when the bank gave one. Your imported data never changes. Filters and sorting only change what you see.

## Filters

The filters narrow the list:

- **From** and **To**: show rows posted on or between two dates. A **To** date before **From** is an error.
- **Search**: matches the nickname, description, memo or note of a row, up to 200 characters.
- **Category**: show one category, **Uncategorized**, or **All categories**. See [categories.md](categories.md).
- **Account name**: show one account, or **All accounts**.
- **Account type**: show one account type, **Checking** or **Savings**, or **All types**.
- **Owner**: show the accounts of one owner, or **All owners**. **No owner** shows only while an account has no owner.

Account name, type and owner each pick one value. Set several at once to narrow further: a checking account with type Checking and owner "Sam" shows only its rows.

When the filters leave no rows, the page shows "No transactions match". **Clear filters** resets the filters.

## Sort by

**Sort by** orders the list by **Date**, **Amount**, **Account name**, **Account type** or **Owner**. The list starts newest first by date. You sort by **Description** only from its column header. The menu then shows "Description" as its label.

Account name and Owner sort A to Z, ignoring case. Ties are ordered by date, newest first.

You can also click a column header to sort by it. The **Date**, **Description** and **Amount** headers toggle between ascending and descending, and the header shows which way the list is sorted. **Account** and **Category** have no header sort. Use **Sort by** for the account fields.

## Where the filters are

How the filters appear depends on the width of the Zeni window.

- **Wide windows (1280 pixels and wider)**: the filters sit in a sidebar on the right of the list. **Hide filters** closes the sidebar to give the list the full width, and **Show filters** opens it again. Zeni does not keep the sidebar's open or closed state when you leave the page or restart.
- **Narrower windows**: the sidebar is hidden and a **Filters** button sits above the list. It opens the same filters in a dialog. Close the dialog to see the list with your filters applied.

When filters are set but out of sight, the button says how many, such as **Filters (3)** or **Show filters (3)**. The sort does not count.

Both places hold the same filters and the same **Sort by** menu, and changing one changes the other.

**Clear filters** is in both places. It resets every filter (dates, search, category, account, account type and owner) and the sort, back to date, newest first.

## Account column

On **Transactions**, the **Account** column shows each row's account name. It appears from 1024 pixels wide up. A long account or category name is cut short. Hover it to read it in full. The bank's **Type** column appears from 1536 pixels wide up. On narrower windows the type is in the row's tooltip.

On narrower windows Zeni hides the column to give the description room. The account name then appears in the row's tooltip. Hover the description, or focus the row, to see it with the description, memo, category, balance and type.

On **Review**, the account name also shows in each row. From 1024 pixels up it is a column beside the description. Below that, it sits under the description.

## Split a transaction into lines

A purchase can cover several things, such as groceries and a household item. To split one, right-click the row and pick **Split…**, or click the row to open it and pick **Split into lines**. Each line has a **Name** (1 to 100 characters), an **Amount** and a **Category**. **Add line** adds one, the cross removes one, and **Save** stores the lines. **Cancel** drops your edits. A line with no category is uncategorized. A negative amount is a discount.

Enter amounts as positive numbers in the direction of the transaction: 4.99 on a purchase. Amounts must be whole cents.

A split row shows an items badge, such as "3 items". Click the row to show or hide its lines. The right-click menu says **Show lines** or **Hide lines**. To remove the split, save it with every line removed.

If the lines don't add up to the bank amount, the row shows a warning with the **Discrepancy**: the bank amount minus the lines. You can still save. The Discrepancy counts in the row's own category, so the row always totals its bank amount in [spending](categories.md#spending-rules).

- You can't split a transaction of $0.00 or a row in a linked transfer. Unlink the transfer first.
- Splitting a row dismisses a suggested transfer match for it.
- The imported row and its category never change.
- A category used only by a line counts as used when you delete it.
- Deleting a category moves its lines to the replacement, or leaves them uncategorized.
- Reverting an import or deleting an account removes the lines.

## Attachments

Attach receipts, such as a photo or a PDF, to a transaction. Zeni keeps its own copy of each file.

- Open a row and pick **Attach…** under **Attachments**. Choose one or more files.
- Zeni accepts JPEG, PNG and PDF files up to 20 MB each.
  - Zeni checks the file's content, not only its name. A renamed text file is refused.
  - Zeni attaches the files it accepts and lists each refused file with the reason.
- A paperclip marks a row that has attachments.
- Click a file to view it. Use the zoom buttons to zoom. A PDF opens page by page, with **Previous page** and **Next page**.
- **Open in system viewer** opens the file in your default app.
- To remove a file, use its remove button and confirm. Zeni deletes its copy. The original stays where it is.
- Reverting an import, deleting an account or erasing Zeni deletes the attached files.
- Backups include the files. Restoring a backup brings back the files it holds. Security notes: [security.md](security.md).

## AI fill

AI fill reads a receipt attachment and fills the lines of a split. It needs Ollama running and a [receipt model](categories.md#connect-ollama).

- Open a row and pick **AI fill** next to an attachment.
  - Without a receipt model, the button is disabled and says to pick one in Settings, Ollama.
- The status shows "Reading <file>…" with **Stop**. Stop ends the read at once.
- The lines appear in the split editor as a draft. Check them, then pick **Save**. Nothing is stored before that.
  - Each item takes the row's category.
  - Sales tax, Tip and Discount lines take their own categories.
- If the row already has lines in the editor, Zeni asks "Replace the lines?" first.
- A PDF is read page by page. Each page after the first adds its lines to the draft.
- If a photo's amounts don't add up, Zeni reads it again upside down and keeps the better result.
- Zeni copies the amounts as printed. It never calculates them. Check each line against the receipt.
- A failed read shows "Couldn't read the receipt" with the reason. Only one Ollama job runs at a time.

## Keyboard and screen readers

Each filter has a label, and **Sort by** is a menu you can open with the keyboard. Column headers that sort are buttons, and the active header says whether the sort is ascending or descending.
