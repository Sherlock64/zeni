# Transactions

**Transactions** lists every payment in and out of your accounts, newest first. Each row shows its date, description, account, category and amount, and the balance when the bank gave one. Your imported data never changes; filters and sorting only change what you see.

## Filters

The filters narrow the list. They are:

- **From** and **To**: show rows posted on or between two dates. A **To** date before **From** is an error.
- **Search**: matches the nickname, description, memo or note of a row, up to 200 characters.
- **Category**: show one category, **Uncategorized**, or **All categories**. See [categories.md](categories.md).
- **Account name**: show one account, or **All accounts**.
- **Account type**: show one account type, **Checking** or **Savings**, or **All types**.
- **Owner**: show the accounts of one owner, **No owner** for accounts without one, or **All owners**.

Account name, type and owner each pick one value. Set several at once to narrow further: a checking account with type Checking and owner "Sam" shows only its rows.

The page shows "No transactions match" when the filters leave no rows. **Clear filters** resets it.

## Sort by

**Sort by** orders the list by **Date**, **Amount**, **Account name**, **Account type** or **Owner**. The list starts newest first by date. Sorting by **Description** comes from its column header only, so the menu shows "Description" as its label when that is the sort.

Account name and Owner sort A to Z, ignoring case. Ties are ordered by date, newest first.

You can also click a column header to sort by it. The **Date**, **Description** and **Amount** headers toggle between ascending and descending, and the header shows which way the list is sorted. **Account** and **Category** have no header sort; use **Sort by** for the account fields.

## Where the filters are

How the filters appear depends on the width of the Zeni window.

- **Wide windows (1280 pixels and wider)**: the filters sit in a sidebar on the right of the list. **Hide filters** closes the sidebar to give the list the full width, and **Show filters** opens it again. The sidebar's open or closed state is not kept when you leave the page or restart Zeni.
- **Narrower windows**: the sidebar is hidden and a **Filters** button sits above the list. It opens the same filters in a dialog. Close the dialog to see the list with your filters applied.

Both places hold the same filters and the same **Sort by** menu, and changing one changes the other.

**Clear filters** is in both places. It resets every filter (dates, search, category, account, account type and owner) and the sort, back to date, newest first.

## Account column

On **Transactions**, the **Account** column shows each row's account name. It appears from 1024 pixels wide up. A long account or category name is cut short; hover it to read it in full. The bank's **Type** column appears from 1536 pixels wide up; on narrower windows the type is in the row's tooltip.

On narrower windows the column is hidden to give the description room. The account name then appears in the row's tooltip: hover the description, or focus the row, to see it with the description, memo, category, balance and type.

On **Review**, the account name also shows in each row. From 1024 pixels up it is a column beside the description. Below that, it sits under the description.

## Keyboard and screen readers

Each filter has a label, and **Sort by** is a menu you can open with the keyboard. Column headers that sort are buttons, and the active header says whether the sort is ascending or descending.
