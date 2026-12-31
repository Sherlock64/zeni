# Changelog

## 12.2.0

- Updated a development tool's dependency (`minimatch`). Nothing changes in the app.
- Updated a library the app window is built on (`cookie`). Nothing changes in how the app works.
- Updated the libraries Zeni is built on, including Tauri 2.13. Your data, settings and backups carry over.
- The category form no longer has an empty gap under "Kind".
- After you restore a backup, the Backups card shows your backup folder and the list with the new safety copy, instead of two "Unlock Zeni first" errors.
- Updated a development tool's dependency (`glob`). Nothing changes in the app.
- Updated three libraries Zeni is built with (`vite`, `@tanstack/react-router` and `lucide-react`). Nothing changes in how the app works.
- Updated two libraries Zeni is built with (`radix-ui` and `@tanstack/react-query`). Right-clicking a transaction now keeps the text you had selected.
- Updated four libraries Zeni is built with (`radix-ui`, `@tanstack/react-query`, `tokio` and `thiserror`). An open list now closes when you release the mouse button outside it, not when you press it.
- Updated a library Zeni is built with (`reqwest`). Nothing changes in how the app works.
- Updated a library used by Zeni's development tools (`minimatch`). Nothing changes in the app.
- Updated two libraries Zeni is built with (`serde_json` and `thiserror`). Nothing changes in how the app works.
- Every account now needs an owner. An account that has none keeps working, and asks for one the next time you edit it.
- Account names are now unique, ignoring upper and lower case. If two of your accounts share a name, the update keeps the older one as it is and numbers the others, such as "Checking (2)". The update does not catch names or owners that differ only in the case of a letter outside A to Z, such as "Élan" and "élan". If two names differ that way, rename one of them the next time you edit either.
- Owner suggests the owners you already have while you type, and keeps one spelling per owner. If you typed an owner in different cases before, the update uses the spelling of the oldest account.

## 12.1.0

- In a window 1200 wide or less, or 720 high or less, text size is capped at 100%. Your saved size returns when the window grows.
- Settings > Appearance has a primary colour choice: Emerald (default), Teal, Sky, Blue, Violet, Pink or Lime. It changes buttons, the active page in the rail, focus rings, the background glow and the logo in the app. The window and taskbar icon stay emerald.
- Primary buttons now lighten on hover, so their text stays readable in every colour.
- Settings > Appearance > Layout has a Position choice: Left (default) or Right. It moves the rail and the navigation pane to that side.
- Settings > Appearance > Layout has an Expand on hover switch, off by default. When on, resting the pointer on the rail opens the navigation pane, and moving the pointer off the pane closes it.
- Press Ctrl K, or the `>_` button below Settings, to open a command palette. Type to reach any page or Settings tab, or to import a file, categorize, back up, or add a category or nickname. The navigation pane has the same button.
- Settings > Appearance > Layout has a Command palette switch, on by default. Off, the buttons are hidden and Ctrl K does nothing.
- Settings > System has a Logo opens choice. It picks the page that the Zeni logo opens: Transactions (default), Review, Transfers, Nicknames, Categories, Accounts or Settings.
- The Zeni logo in the navigation pane is now a link too. It opens the same page and closes the pane.
- Drag the edge of the navigation pane to make it narrower or wider, or focus the grip on the edge and press the arrow keys. It goes from the width of its longest name up to the width it had before, and Zeni keeps your choice after a restart.
- Settings > Appearance > Primary colour has a Custom choice. It opens a colour picker with a hex field and a preview. "Use this colour" applies any colour you pick, and Zeni keeps it after a restart.
- Settings > Appearance > Position has two new choices, Top and Bottom. They replace the rail with one bar that shows every page by name, with Settings and the `>_` button at the right end.
- When the names don't fit the window, the bar shows only the icons, and pointing at one shows its name.
- With a bar, Expand on hover is greyed out and Ctrl B does nothing, because there is no navigation pane to open.

## 12.0.0

- The sidebar is now a narrow rail of icons. **Expand navigation** or Ctrl+B opens the page names in a pane over the page, and the Zeni logo opens Transactions.
- Added the **Inset page** switch in Settings, under Appearance. It is on by default and shows each page as a rounded pane.

## 11.1.0

- Added AI fill: next to a receipt attachment, **AI fill** reads the receipt and puts its items, tax, tip and discounts in the split editor as a draft. Nothing is stored until you save.
- Added a receipt model picker and three recommended receipt models, with downloads, to the Ollama card in Settings.

## 11.0.0

- Zeni now has its own dark look: near-black background, emerald buttons and focus ring, and thin borders.
- Page titles are bigger and bolder.
- Category names now show as small pills on Transactions, Review and Categories.
- A category the model set and you have not reviewed has a dashed orange border and a "Needs review" tooltip. The old dot is gone.
- Transactions rows are shorter and fit on one line. The nickname is bold, with the raw description after it. The memo shows only in the row tooltip.
- Rows highlight on hover, and selected Review rows stay highlighted.
- Each line of a split transaction now has a visible Category label.
- A faint, still emerald glow now sits at the top of every page and screen.
- Backups are now one zip file holding the database and the attachments folder, so attachments are backed up from the start. Older `.db` backups still list and restore. **Restore from file…** accepts both, and a restore replaces both the data and the attachments.
- Transactions can now carry attached pictures (PNG, JPEG) and PDFs, such as receipts. Open a row and use **Attach…**; click a file to view it, or open it in the system viewer. A paperclip marks rows with attachments. Backups include them, and reverting an import, deleting an account or erasing Zeni deletes the files too.

## 10.3.0

- Discount is a new built-in Spending category for coupons and discounts taken off a purchase. It is locked like Sales tax and Tip, can be picked for transactions and nickname defaults, and marks your model build out of date.
- An existing category named Discount is renamed to "Discount (id)" and keeps its transactions and nicknames.
- You can split a transaction into lines, each with a name, an amount and a category: right-click a row and pick Split…, or click the row to open it.
- A split row shows an items badge and a warning when its lines don't add up to the bank amount; the difference counts in the row's own category.
- Spending counts each line in its own category. Discounts can be negative lines.
- A category used only by a line now counts as used when you delete it.

## 10.2.0

- Two new built-in spending categories, Sales tax and Tip, appear at the end of the category list. They are locked (no edit or delete) but you can pick them anywhere, and the model can use them.
- A category you already named Sales tax or Tip is renamed to "Sales tax (<id>)" or "Tip (<id>)", with its rows and nicknames kept.
- Existing model builds are marked out of date and stay active.

## 10.1.0

- Hints: explanations under fields and card titles (Backups, Text size, Transfers, CSV layouts, Nicknames, Model builds, Ollama port, category description, nickname default category) moved into an info icon next to the label that shows them on hover or keyboard focus. Hints you need to fill a field stay visible.
- Tooltips: every tooltip is now dark, in the same colours as menus, instead of a white box.
- Window: Zeni now opens at 1200x720 (was 1100x720), the smallest window size the app is designed for.

## 10.0.1

- Internal: the verification gate and docs no longer name the removed factory board or `.claude/factory/`, so a change under `tools/factory-board/` runs the full checks.

## 10.0.0

- Settings: the cards are grouped into Appearance, Data, AI, Security and System tabs, links to Ollama and Model builds open that setting, and the About card is now System (#326).
- Transfers: after an import, a new row whose opposite sits in another of your accounts (same amount, same day or one day apart) is linked as a transfer and counted as one in spending; a built-in Account transfer category and a Link transfers automatically on import setting come with it (#298).
- Sidebar: the header shows the Zeni app icon in place of the "Z" tile (#325).
- Transfers: a Transfers page lists suggested, linked, unlinked and dismissed pairs with Link and Unlink, and scans older rows once for suggestions; a linked row's categorize dialog links to it (#301).
- Transfers: a Search tab on the Transfers page links any sent row to any received row in another account, whatever their amounts and dates, with filters by account, description, amount and date range (#300).
- Transfers: the one-time scan on first opening the page, and matching during large imports, are much faster.

## 9.2.0

- Import: a CSV whose saved layout was used with exactly one account pre-selects that account in the import dialog, which also offers Create account when accounts exist; Settings shows each layout's account (#297).

## 9.1.0

- Transactions: import and categorize buttons share one left-aligned row with Filters, closing the gap above the table (#318).

## 9.0.1

- Internal: code comments are removed and new ones are not allowed; nothing changes in the app.

## 9.0.0

- Zeni now handles more than one account. Add checking and savings accounts from the Accounts page, edit an account's name, type, owner (now optional) and bank, and delete an account after a pre-delete backup; its imports and transactions go with it, and the only account can't be deleted (#292, #294).
- Imports go into the account they belong to: an OFX or QFX file goes into the account whose number it carries (or asks you to add it with that number), a CSV file asks which account it is for, duplicates and the balance check are per account, and the import history shows each import's account. An OFX or QFX file with no account number is now rejected (#295).
- Transactions can be filtered by account name, type and owner, and sorted by them from a Sort by menu in a filters sidebar (or a Filters button on narrower windows); Transactions and Review show each row's account, and Review, categorizing and model builds read every account (#308).
- Internal: the verification gate fails when two migrations share a number.

## 8.0.0

- A stopped categorize run now lists Ollama's error in its summary, after the counts, instead of a separate alert; "Settings" in the larger-than-window hint is a link (#196).
- Internal: the Foundations refactor rebuilds the code's structure (one money type, one ledger for reading transactions, pure import, nickname and categorize decisions, a clock and network ports, compile-time checked SQL, one fake backend for UI tests) with no other change in the app (#147-#154, #217-#222).
- Internal: the test suites keep one owning test per behaviour, add property tests, and a final audit (`docs/test-audit.md`) compares them and their mutation scores with the Foundations baseline (#154, #220, #222).
- Internal: the factory's verifier drives the real app on its own virtual display and a throwaway database seeded with 1,200 fake transactions (#132, #243).
- Internal: CI caches release dependencies from pushes to `main`, the door label check accepts a pull request opened with its label, the factory digest reports cost per model, role and ticket, and UI tests no longer print React act(...) warnings (#202, #213, #230, #249, #284).

## 7.2.1

- Internal: the backend's shared types are split into one file per domain; nothing changes in the app.
- Deleting a category now also refreshes the Review page and its count.
- Settings now marks each model build's issues (larger than Ollama's window, out of date) with a warning pill that opens the details, and suggests a rebuild.
- When Ollama doesn't answer within 2 minutes, categorizing stops at once with a hint to restart Ollama, and says when the active build is larger than Ollama's window.

## 7.2.0

- Ollama job messages are clearer, with a link to Settings and Try again on Transactions.
- Model builds now hold only as many examples as fit Ollama's context window, so categorizing no longer stalls on a large build; a new checkbox in Settings lets builds go past the window for larger Ollama setups.
- Release notes offer Try again when they fail to load.
- Progress bars and the note field now follow the app theme.
- Screen readers hear when a link opens your browser, and the update button now reads "Download Zeni <version>".
- "Select all like this" on Review shows on hover or focus.
- General hardening and test fixes.

## 7.1.0

- Screen readers now hear when an update is available and when release notes load.
- Settings > About offers Try again when the update status fails to load.
- On narrow windows the Transactions description tooltip shows category, balance and type.
- Settings no longer shows the Error handling test card.
- General hardening and test fixes.

## 7.0.0

- Zeni is now a `.deb` package you install from GitHub Releases, with a new green Z icon.
- Zeni tells you when an update is out, with Download and Dismiss on a banner. Settings > About checks on demand and turns the daily check off.
- Zeni backs up your data before a newer version changes it. Those "Before update" backups are never deleted.
- If that backup fails, Zeni stops and lets you retry or continue without it.
- Zeni refuses data from a newer Zeni, changes nothing and says which version to install.
- A "What's new" dialog shows these notes once after an update, and again from Settings > About.
- Removing the package never deletes your data, and purging tells you where it is.
