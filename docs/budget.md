# Budget

The Budget page shows what you plan to pay, save and earn each month next to what really happened. Open **Budget** in the rail, or search for it in the command palette. Your imported data never changes.

## Before you start

Every bill has an owner, and the owners come from your accounts. While an account has no owner, the page lists that account and shows no budget. Click **Go to Accounts** and add the owner there.

## Months

The page opens on the current month. The arrows beside the month's name move one month at a time. You can plan up to one month ahead.

- Each month has its own bills and its own planned savings and income. A change in one month never changes another.
- The first time you open a month, it starts as a copy of the latest earlier month that has bills or a planned amount above zero.
- You can change past months.
- A month before your first budget has no bills. The page says "No bills planned yet" and offers **Add bill**. With spending to show, it also offers **See what you spent**, which opens the [list of spending with no bill](#spending-with-no-bill).

## Owners

The **Owners** dropdown, before **Needs budget**, picks whose budget the page shows. It starts on **All owners**. Tick one or more names to see only theirs. Untick the last one, or tick **All owners**, to see everyone again.

- Everything on the page follows the ticked owners: the totals, the planned split, both cards, the bills and the spending with no bill.
- Spending belongs to the owner of the account it left. If one person pays another person's bill, the bill and the spending show under different owners. A shared account can have its own owner, such as "Family".
- The list holds everyone with an account, and anyone with a bill or a planned amount in that month.
- The choice stays while you move between months. It goes back to **All owners** when you leave the page.

## Bills

A bill is something you expect to pay every month, such as rent.

1. Click **Add bill**.
2. Fill in the name, the monthly amount, the category, the owner and the type.
3. Click **Save bill**.

| Field | What to enter |
|---|---|
| **Bill** | A name of 1 to 100 characters |
| **Monthly amount** | An amount such as `49.99`, up to $1,000,000,000 |
| **Category** | A spending category, or a transfer category marked **Card payments** |
| **Owner** | One of the owners on your accounts |
| **Type** | **Need** or **Want** |

You can change the type, the owner and the amount in the table. An amount saves when you press Enter or leave the field. Press Escape before that to undo what you typed. Zeni doesn't save an amount it can't read, and says why below the field.

To change any field or remove the bill, click its pencil.

## Planned and real

The table groups bills by category. Each category shows two totals:

- **Total planned**: the sum of its bills.
- **Real**: what you spent in that category that month. It follows the [spending rules](categories.md#spending-rules).

When Real is higher than planned, it is red and says **Over**. Zeni compares categories. It never matches a transaction to a bill.

**Spent**, above the table, is all your spending for the month. It includes categories with no bill, and money out with no category.

### Spending with no bill

**Needs budget**, beside **Add bill**, lists the month's spending that no bill covers. The button shows only when there is something to list.

- Each category with spending but no bill has a row, largest first. Click **Add bill** on a row to plan it. The form opens with the category filled in.
- A category leaves the list when it has a bill. It comes back if you remove that bill.
- A category whose refunds cancel its spending is not listed.
- **Uncategorized** is always last. It counts the transactions with money out and no category. A bill under "Uncategorized" doesn't remove it.
- **Categorize** opens **Transactions** with the filters set to that month and **Uncategorized**. That list can hold more transactions than the row counts:
  - It also shows money in.
  - It shows every owner's transactions, whoever is ticked.
  - It also shows a split transaction with no category of its own, even when all its lines have one.

### Credit card payments

Payments to a credit card count as spending on this page, and you can plan a bill for them. Other transfers never count.

Zeni knows a card payment by its category. The starter category **Credit card payment** is already marked. To mark another one, edit it on the **Categories** page, choose the kind **Transfer** and tick **Credit card payments**.

## Savings and income

The **Savings** and **Income** cards have one row per owner. Type what that owner plans to save or earn in the month. A planned amount saves, and is checked, like a bill's amount. To clear one, enter `0`.

| Real amount | What it counts |
|---|---|
| **Saved** | Money in minus money out of the owner's savings accounts that month. Every transaction counts, whatever its category, and so do linked transfers. It can be below zero. |
| **Received** | The money in **Income** categories on all the owner's accounts. It follows the [spending rules](categories.md#spending-rules). |

Interest with an Income category on a savings account counts in both.

The top of the page adds up **Saved** and **Income** for the ticked owners, each next to its planned total.

## The 50/30/20 split

**Planned split** compares your plan with a common rule of thumb: 50% of income for needs, 30% for wants and 20% for savings.

- **Needs** and **Wants** are the month's bills of that type. **Savings** is the planned savings.
- Each is a percentage of planned income, rounded to a whole percent. They don't have to add up to 100%.
- Only planned amounts count. With no planned income, all three show 0%.

**Unplanned** is planned income minus planned bills and planned savings. Below zero means that you planned more than you expect to earn.

## When names change

- **Category renamed**: its bills show the new name.
- **Category deleted**: its bills in every month move to the category you choose. If you choose none, they stay under **Uncategorized** with the same amounts, and Real shows a dash. Use the pencil to give them a category.
- **Owner renamed**: when no other account has the old name, bills and planned amounts in every month get the new name. Otherwise they keep the old one. If the new name already has a planned amount in a month, Zeni adds the two together.
- **Account deleted**: its owner's bills and planned amounts stay. An owner with no account left keeps a row in the months where they have a planned amount. Enter `0` to take it out of the totals.

Backups hold your budgets, and a restore brings them back.
