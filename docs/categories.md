# Categories

Zeni groups transactions by category, such as "Groceries" or "Paycheck". You can set a category yourself, give a nickname a default category, or let a model on your own computer pick one. Your imported data never changes.

## Categories and kinds

Open **Categories** in the rail. A new database starts with 22 categories, plus four built-in ones: **Account transfer**, **Sales tax**, **Tip** and **Discount**. Each has a name, a description and a kind.

- **Name**: 1 to 40 characters, unique ignoring case.
- **Description**: 0 to 200 characters. A good description helps the model choose.
- **Kind**: **Spending**, **Income** or **Transfer**. The kind decides how a category counts in [spending totals](#spending-rules).

- **Credit card payments**: a checkbox for transfer categories. A ticked one counts as spending on the [Budget page](budget.md#credit-card-payments) and has a **Card payments** badge.

To add a category, fill the form and save. To edit one, change it and save. To reorder, drag a handle, or focus it and press Space, then use the arrow keys. A kind change applies at once.

### Sales tax, Tip and Discount

**Sales tax**, **Tip** and **Discount** (coupons and discounts taken off a purchase) are built-in **Spending** categories, added at the end of the list.
- Like Account transfer, they are marked **Built in** with a lock and have no edit or delete buttons. You can still drag them to reorder.
- Unlike Account transfer, you can pick them anywhere: on a transaction, as a nickname's default, or as a replacement when you delete a category. The model can use them too.

If you already had a category named **Sales tax**, **Tip** or **Discount** (any case), the update renames yours to **Sales tax (<id>)**, **Tip (<id>)** or **Discount (<id>)**. It keeps the kind, description, rows and nicknames. Rename it or delete it as you like.

### Account transfer

**Account transfer** is built in. It is marked **Built in** with a lock and has no edit or delete buttons. You can still drag it to reorder. Rows in a [linked transfer](importing.md#transfers-between-your-accounts) show it. No category picker, Review or the model's category list offers it, so you never pick it yourself.

If you already had a category named **Account transfer**, the update renames yours to **Account transfer (<id>)**. It keeps the kind, description and rows. Rename it or delete it as you like. It no longer collides with the built-in one.

To delete a category, use its delete button. If transactions or nicknames use it, Zeni shows how many and asks where to move them. Choose **Leave uncategorized** to clear them instead. Moved rows keep who set them. With no replacement:
- A row you set yourself to the deleted category falls back to its nickname's default category, if it has one.
- Otherwise it becomes uncategorized.

Bills in your budget move the same way. See [budget.md](budget.md#when-names-change).

While a categorize run is going, every edit control on the page is disabled with "Wait for categorizing to finish".

## Set a category or note yourself

1. Open **Transactions** and right-click a row, or click its **Category** cell. With the keyboard, focus the row and press Shift+F10 or the menu key.
2. Choose **Categorize…**.
3. Pick a category, add a note of up to 500 characters, and click **Save**.

The row shows the category with a marker for who set it: **You**, **Nickname** or **Model**. An unreviewed model pick has a dashed category pill with a "Needs review" tooltip. A note icon shows the note on hover. Search also matches notes.

A row in a linked transfer shows **Account transfer** with a **Linked to <account>** badge instead of the marker. You can't change its category. The dialog says so and doesn't save, notes included. Changing many rows at once skips linked rows. Remove the link before you categorize the row again.

Pick **Uncategorized** to clear your category. The note stays, and the row is open to the model again.

Use the **Category** filter on Transactions to show one category or **Uncategorized**. It sits in the filters sidebar on wide windows, or behind the **Filters** button on narrower ones. The filter still lists **Account transfer**, so you can show linked transfers. See [transactions.md](transactions.md#filters).

## Connect Ollama

Zeni uses [Ollama](https://ollama.com) to categorize. Install it and start it with `ollama serve`. Zeni talks only to Ollama on this computer (`127.0.0.1`). It has no host setting and ignores any system HTTP proxy setting. It makes no other network call.

Open **Settings** and find the **Ollama** card.

- **Port**: the port Ollama listens on. The default is 11434. Enter 1 to 65535.
- **Status**: shows whether Ollama is running and its version. When it is not reachable, the card says so and every other part of Zeni keeps working.
- **Base model**: the installed model that categorizes. Pick one from the list. If none is installed, the card shows an `ollama pull <model>` command you can copy.
- **Receipt model**: the installed model that reads receipts for [AI fill](transactions.md#ai-fill). Pick a vision model from the list. It is separate from the base model, and picking one keeps the active build.
- **Recommended models**: pick one that is not installed and confirm "Download <model> (<size>)?". A progress bar with **Cancel** shows the download, and Cancel stops it at once. The bar comes back if you leave and reopen Settings. A finished download becomes your base model.
- **Recommended receipt models**: the same download flow for `qwen3.5:4b` (about 3.3 GB, the default pick), `qwen3-vl:4b-instruct` (about 3.3 GB) and `ministral-3:3b` (about 3 GB, the smallest). A finished download becomes your receipt model.

| Model | Download | What to expect on the sample files |
|---|---|---|
| `phi4-mini` | about 2.5 GB | Best pick: 51 of 52 rows right, about 0.4 s a row. |
| `qwen2.5:3b` | about 1.9 GB | Smallest download: 46 of 52 right, about 0.4 s a row. |
| `gemma3:4b` | about 3.4 GB | Slower alternative: 44 of 52 right, about 1.8 s a row. |

Picking a base model switches off the active [model build](#model-builds).

Only one Ollama job runs at a time: a categorize run, a download, a build or a receipt read. Starting another says which one is running.

## Categorize now and Recategorize all

Both buttons are on **Transactions**.

- **Categorize now**: categorizes rows that have no category.
- **Recategorize all**: asks to confirm, then categorizes every row you did not set yourself and no nickname sets. Rows set by you or by a nickname stay as they are.

The buttons are disabled, with the reason, when Ollama is not running, no model is picked, or a job is running.

A banner shows "Categorizing <done> of <total>" with **Cancel**. It stays when you change pages. Cancel stops at once, even in the middle of a row. It keeps the finished rows and leaves the rest alone. When the run ends the banner shows "Categorized <a>. Couldn't categorize <b>. Not reached <c>." Click **Dismiss** to clear it.

Zeni sends the model one row at a time, with the nickname, description, memo, amount and the CSV bank category when there is one, plus your category list. Zeni never sends rows in a linked transfer.
- Zeni retries an answer not on the list once. If it is still wrong, the row stays uncategorized and counts as "couldn't categorize".
- If Ollama stops answering, the run stops and the summary says after how many rows.
- Zeni does not retry a request Ollama doesn't answer within 2 minutes. The run stops at once and says to restart Ollama.
- If the active build is larger than Ollama's window, the summary also says "<build> is larger than Ollama's window: Rebuild it in Settings."
- Rows already categorized stay. The rest stay uncategorized for the next run.

Model answers are marked **Model** and unreviewed.

## Auto-categorize after import

In the **Ollama** card, **Categorize new rows after each import** is on by default. After an import adds rows, Zeni categorizes the new uncategorized ones in the background.

If it cannot start, the import still commits and the import summary adds a line such as "Imported. Categorizing didn't start: Ollama isn't running."

## Review

Open **Review** in the rail. A badge shows how many model answers you have not reviewed. Rows are grouped by category in category order, and each group collapses.

Each group shows 25 rows. Click **Show 25 more** to see the next 25.

- Change a row's category: it becomes set by you and reviewed, and leaves the group.
- **Looks good**: marks the rest of the group reviewed.
- Change many rows at once: tick the boxes beside rows, then use the bar that shows "<n> selected". Pick a category in **Change selected to…**. The rows keep their notes. **Clear** unticks everything.
- **Select all** in a group header ticks every row of the group, including rows not shown yet.
- **Select all like this** shows when you hover or focus a row. It ticks every row, in all groups, with the same nickname or description.

To always categorize a merchant the same way, give its nickname a default category (see below).

## Nickname default categories

A [nickname](nicknames.md) can have a default category. Set it on the **Nicknames** page or in the Rename dialog.

Rows the nickname matches show that category, marked **Nickname**, count as reviewed, and are never sent to the model. They follow changes: a new default, new matches or a changed rule apply at once. Removing the default, disabling the nickname or deleting it leaves those rows uncategorized, ready for the model. A category you set yourself always wins.

Deleting a category without a replacement clears the defaults that used it.

## Model builds

A build teaches the model from your rows. In the **Ollama** card, under **Model builds**:

- **Build**: makes an Ollama model named `zeni-<number>` from the base model, your category list and examples.
  - Examples come from rows set by you, set by a nickname, or set by the model and reviewed.
  - Account transfer is left out of the list and the examples.
  - A build takes up to N examples per category, newest first, using distinct nicknames or descriptions before repeats.
  - Set N in **Examples per category** (1 to 20, default 5).
  - A build needs at least one example.
- **Context window**: a build holds only as many examples as fit Ollama's context window, with room for 5 more examples.
  - The window is the base model's `num_ctx` in Ollama, else 4096 tokens.
  - Zeni trims examples evenly: the first of each category, then the second of each, and so on.
  - Once you pick a base model, a line under **Model builds** says "All <total> examples fit Ollama's <window>-token window." or "The next build uses <fit> of <total> examples to fit Ollama's <window>-token window."
  - If Ollama can't be reached, the line says "Couldn't check Ollama's context window" with **Try again**.
  - With no reviewed rows, the line says "Review some rows first: a build needs at least one example." with no **Try again**.
- **Use every example, even past Ollama's window**: a checkbox.
  - When on, a build holds every example and the line says so.
  - Categorizing may stall unless Ollama's context is larger.
  - Raising the context (for example `OLLAMA_CONTEXT_LENGTH` or a model `num_ctx`) needs more VRAM.
- **Old builds**: a build made before this limit may be too large for the window. Rebuild it.
- **Built model contents**: a built model holds the example rows it was trained on. Deleting a build in Zeni also removes its model from Ollama.
- **Make active**: categorizing uses the active build. With none, it uses the base model.
- **Delete**: asks to confirm, then removes the build from Ollama and the list. Deleting the active build falls back to the base model.
- **Out of date**: any change to the category list marks every build out of date. It stays active, and the button reads **Rebuild**.

## Spending rules

The [Budget page](budget.md) uses these rules. They work on each row's effective category: Account transfer for a linked transfer, else yours, else the nickname's default, else the model's.

- Spending is minus the sum of amounts in **Spending** categories. A refund reduces it: -$50.00 and +$10.00 in Groceries is $40.00 spent.
- Income is the sum of amounts in **Income** categories.
- Rows in **Transfer** categories count in neither. The Budget page makes one exception, for [credit card payments](budget.md#credit-card-payments). Both rows of a linked transfer count here, whatever category they had before the link.
- A [split](transactions.md#split-a-transaction-into-lines) row counts by its lines, each in its own category, plus any Discrepancy in the row's category. A line with no category counts as uncategorized.
- Uncategorized rows are kept apart from both. The Budget page adds only the ones with money out to **Spent**.
