# Personal Finance App — Roadmap

Each item below is an epic: named, not numbered. An epic becomes an epic issue (its body is the spec) and tickets, and it may ship across several releases. Release versions follow the `door:` labels of the PRs merged since the last tag, not the epics, unless an epic declares `Release: v<x.y.z>`. Order within a section is the intended order.

An epic issue has a `## Release` section with two lines, which the `release` skill and the owner follow:
- Hold releases until this epic completes: yes or no.
- Cut a release when it completes: yes or no.

## Product preferences

Base product recommendations on these. Add one when a discussion shows a new preference.

- Richer UX is preferred over minimal UI (for example drag reorder over up/down buttons, in-app download over a hint).
- A mature dependency is fine when it buys real UX.
- American spelling.
- Minimal but not plain: color over monochrome (for example a green-on-dark app icon, not white on black).
- The design explains itself: no onboarding flows or tours.
- Backups are the export: no separate export formats.
- Bank data is the truth: nothing the user enters creates or changes a transaction.
- The core app works fully offline before any optional external connection is added.
- Planning tools are calculators that show their assumptions, never personalized financial, investing or tax advice.

## Foundations

These change what the data is, so they come before anything that reports on it.

### Line items and attachments

- Split a transaction into lines (name, amount, category) through a receipt form.
- Lines are an overlay; the imported row is never changed.
- Lines must add up exactly to the bank amount, or the save is refused.
- Spending uses the lines' categories when a transaction has lines.
- Link one or more picture or PDF files to a transaction, and view them. The files themselves are never changed.
- Fill from receipt: the receipt form offers Picture and PDF; a local Ollama vision model reads the chosen file and prefills the lines as a draft the user corrects and saves. Nothing is stored until the save.
- Backups become one archive holding the database and the attachment files; restore replaces both.
- The safety copy and Undo restore cover the files; database-only backups from earlier versions still restore.
- `docs/security.md`: attachments are plain files by design and may show card last-4 digits and addresses.
- One-way door: it changes the backup format.

## Planning

### Monthly budget

- A Budget page: what the user planned for the month next to what happened, per category and per owner.
- Bills: named monthly amounts in a category, each with an owner and a type (need or want). Planned and real are compared per category, never by matching a transaction to a bill.
- Savings and Income per owner. Savings is saved, not spent.
- A 50/30/20 split from planned income and planned amounts, plus an Unplanned amount.
- Needs budget: a list of spending that has no bill yet.
- Each month is its own copy. A new month starts as a copy of the last one.

### Bills and recurring charges

- Detection: 3 or more occurrences at a regular interval, amounts within 10%; confirm or dismiss.
- Bills calendar: due, paid, late; next expected date.
- Due-soon desktop notification.
- Price-increase flag when a confirmed charge's amount goes up.

### Savings goals

- Goal: name, target amount, target date.
- Monthly amount needed to reach it.
- Progress from a chosen account's balance.

### Cash-flow forecast

- Projected balance per account 30, 60 and 90 days out, from recurring charges, income and the budget.
- Low-balance warning with the date it happens.

### What-if planner

- Extra monthly income (for example a second job) needed to reach a goal by a date.
- Debt payoff: avalanche vs snowball, with a debt-free date per plan.
- Investing-readiness checklist of common milestones (emergency fund covered, high-interest debt paid), each showing where the user stands.
- Every result shows its inputs and assumptions.

## Insight

### Month close

- Guided monthly routine: accounts not imported this month, unreviewed or uncategorized rows, budget vs actual.
- Close the month once every step is done.

### Spending insights

- Cut candidates: non-essential items or categories bought often and not budgeted, from line items and categories.
- Unusual and duplicate charges.
- Yearly tax summary: spending in user-tagged tax-relevant categories, organized for a tax preparer (no tax advice).

### Dashboard

- Built once, after the data above exists.
- One chart library.
- Main page: headline numbers, spending by category, month-over-month trend, upcoming bills, goal progress, forecast warning.
- Date range picker driving every view (today only Transactions has a date range filter).
- Secondary pages only when a feature needs one.
- Design variants through the snapshot harness (`snapshot.html`), not a separate prototype setup. Checkpoint: the user picks one variant before the build continues.

## Future items (after the core app works; each one optional)

- Financial guide: an opt-in background crawler builds a local RAG library of articles (tags, description, URL) matched to the user's milestones. Needs a Settings switch, since it breaks "the update check is the only outside call"; a trusted-source allowlist; local Ollama embeddings; vector search would need a dependency such as `sqlite-vec`.
- Credit card and loan accounts: card statement import, balances owed and total debt (left out of Accounts, #291).
- No-accounts mode: a state Zeni enters on first use and after the last account is deleted, where no account exists yet. Today setup creates the first account and the last account can't be deleted (#294).
- Teller bank connections.
- Claude API advisor.
- Jev categorizer, Unsloth fine-tuning.
- GPUI or Dioxus UI rewrite.
- Structured `AppError`: typed reasons inside variants (database kind, I/O apart from database, validation field), turned into the user's string only at the command boundary; same binding shape, same no-secrets rule.
- `cargo-mutants` as an occasional run on money, ledger, imports and crypto (dev tool; needs approval, and a decision on CI).

## Decided against

- Onboarding: a well-designed app needs none.
- Data export: backups are the export.
- Demo mode.
- Manual transactions: they would undermine the accuracy of the data.

## Appendix: Budget details (Monthly budget)

**Source:** the app replaces the Household Budget Google Sheet. Nothing is imported: the user types each bill in once, and edits budgets in the app. The Monthly Tracker tab is the reference for what the page must cover (other tabs are outdated).

**Monthly Tracker inventory:**

- Income list: name, amount, owner.
- Expense lines (about 37): name, monthly amount, type, 50/30/20 bucket, owner.
- Type list (10): Home, Extra, Idemnity (typo for Indemnity), Utility, Loan, Credit Card, Food, Pet, Medical, Savings.
- Summary: total income, total expenses.
- Goals: 50/30/20 targets vs actual, plus an Unplanned amount.
- Rollups: spending by type; income and monthly unplanned per person.

**Bills:** name, monthly amount, category, owner, type (need or want). Income is planned per owner. The Sheet's Loan Estimator and Savings Calculator are replaced by the What-if planner and Savings goals.
