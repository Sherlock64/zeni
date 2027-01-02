use std::cmp::Reverse;
use std::collections::HashMap;

use chrono::{Datelike, Months, NaiveDate};
use sqlx::SqliteConnection;

use crate::money::parse_typed;
use crate::types::{
    AmountError, AppError, AppState, Bill, BillType, BudgetCategory, BudgetMonth,
    BudgetMonthRequest, BudgetPlan, Cents, DeleteBillRequest, LedgerFilter, LedgerGroup,
    LedgerTotal, NeedsBudget, NewBill, PlannedSplit, TransactionFlow, UnbilledCategory,
    UncategorizedSpending, UpdateBillRequest,
};
use crate::{accounts, ledger, security};

mod plans;

pub use plans::set_planned_amount;

const MAX_NAME_CHARS: usize = 100;
const MAX_BILL_CENTS: i64 = 100_000_000_000;

fn too_large() -> AppError {
    AppError::Database("The budget totals are too large.".into())
}

fn no_bill() -> AppError {
    AppError::NotFound("That bill no longer exists.".into())
}

fn month_text(day: NaiveDate) -> String {
    format!("{:04}-{:02}", day.year(), day.month())
}

fn last_month(state: &AppState) -> String {
    let next = state.clock.now().date().checked_add_months(Months::new(1));
    month_text(next.unwrap_or(NaiveDate::MAX))
}

fn check_month(state: &AppState, month: &str) -> Result<(), AppError> {
    let real = NaiveDate::parse_from_str(&format!("{month}-01"), "%Y-%m-%d")
        .is_ok_and(|day| month_text(day) == month);
    if !real {
        return Err(AppError::Validation("month must be YYYY-MM".into()));
    }
    if month > last_month(state).as_str() {
        return Err(AppError::Validation(
            "You can plan up to one month ahead.".into(),
        ));
    }
    Ok(())
}

fn amount(text: &str) -> Result<Cents, AppError> {
    let problem = match parse_typed(text) {
        Ok(cents) if cents.get() < 0 => "The amount can't be below zero.",
        Ok(cents) if cents.get() > MAX_BILL_CENTS => "Use at most $1,000,000,000.",
        Ok(cents) => return Ok(cents),
        Err(AmountError::NotAnAmount) => "Enter an amount like 49.99.",
        Err(AmountError::NotWholeCents) => "Use whole cents, like 49.99.",
    };
    Err(AppError::Validation(problem.into()))
}

fn name(text: &str) -> Result<String, AppError> {
    let name = text.trim();
    if name.is_empty() {
        return Err(AppError::Validation("Enter a bill name.".into()));
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(AppError::Validation(format!(
            "Use at most {MAX_NAME_CHARS} characters."
        )));
    }
    Ok(name.to_owned())
}

async fn check_category(conn: &mut SqliteConnection, id: i64) -> Result<(), AppError> {
    let counts = sqlx::query_scalar!(
        r#"SELECT kind = 'spending' OR card_payment = 1 AS "counts!: bool"
           FROM categories WHERE id = ?"#,
        id,
    )
    .fetch_optional(conn)
    .await?
    .ok_or_else(|| AppError::NotFound("That category no longer exists.".into()))?;
    if counts {
        Ok(())
    } else {
        Err(AppError::Validation("Pick a spending category.".into()))
    }
}

async fn owners(conn: &mut SqliteConnection) -> Result<Vec<String>, AppError> {
    let stored = sqlx::query_scalar!("SELECT owner FROM accounts ORDER BY id")
        .fetch_all(conn)
        .await?;
    let mut owners: Vec<String> = Vec::new();
    for owner in stored {
        if !owner.trim().is_empty() && !owners.iter().any(|seen| accounts::same(seen, &owner)) {
            owners.push(owner);
        }
    }
    owners.sort_by_key(|owner| owner.to_lowercase());
    Ok(owners)
}

fn known_owner(owners: &[String], given: &str) -> Option<String> {
    owners
        .iter()
        .find(|owner| accounts::same(owner, given))
        .cloned()
}

fn asked_for(asked: &[String], owner: &str) -> bool {
    asked.is_empty() || known_owner(asked, owner).is_some()
}

fn offer(offered: &mut Vec<String>, owner: &str) {
    if known_owner(offered, owner).is_none() {
        offered.push(owner.to_owned());
        offered.sort_by_key(|name| name.to_lowercase());
    }
}

fn unknown_owner() -> AppError {
    AppError::Validation("Pick an owner from your accounts.".into())
}

async fn opened(conn: &mut SqliteConnection, month: &str) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM budget_months WHERE month = ?) AS "opened!: bool""#,
        month,
    )
    .fetch_one(conn)
    .await?)
}

async fn latest_before(
    conn: &mut SqliteConnection,
    month: &str,
) -> Result<Option<String>, AppError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT MAX(month) AS "month: String" FROM (
             SELECT month FROM budget_bills
             UNION ALL SELECT month FROM budget_plans WHERE amount_cents > 0
           ) WHERE month < ?"#,
        month,
    )
    .fetch_one(conn)
    .await?)
}

async fn create_month(conn: &mut SqliteConnection, month: &str) -> Result<(), AppError> {
    if opened(conn, month).await? {
        return Ok(());
    }
    let source = latest_before(conn, month).await?;
    sqlx::query!("INSERT INTO budget_months (month) VALUES (?)", month)
        .execute(&mut *conn)
        .await?;
    sqlx::query!(
        "INSERT INTO budget_bills (month, name, bill_type, owner, amount_cents, category_id) \
         SELECT ?1, name, bill_type, owner, amount_cents, category_id \
         FROM budget_bills WHERE month = ?2 ORDER BY id",
        month,
        source,
    )
    .execute(&mut *conn)
    .await?;
    plans::copy(conn, source.as_deref(), month).await
}

async fn bills(conn: &mut SqliteConnection, month: &str) -> Result<Vec<Bill>, AppError> {
    Ok(sqlx::query_as!(
        Bill,
        r#"SELECT b.id AS "id!", b.name, b.bill_type AS "bill_type: BillType", b.owner,
             b.amount_cents AS "amount_cents: Cents", b.category_id
           FROM budget_bills b LEFT JOIN categories c ON c.id = b.category_id
           WHERE b.month = ? ORDER BY c.id IS NULL, c.sort_order, c.id, b.id"#,
        month,
    )
    .fetch_all(conn)
    .await?)
}

async fn bill(conn: &mut SqliteConnection, id: i64) -> Result<Bill, AppError> {
    sqlx::query_as!(
        Bill,
        r#"SELECT id AS "id!", name, bill_type AS "bill_type: BillType", owner,
             amount_cents AS "amount_cents: Cents", category_id
           FROM budget_bills WHERE id = ?"#,
        id,
    )
    .fetch_optional(conn)
    .await?
    .ok_or_else(no_bill)
}

fn month_filter(month: &str) -> LedgerFilter {
    LedgerFilter {
        from: Some(format!("{month}-01")),
        to: Some(format!("{month}-31")),
        ..LedgerFilter::default()
    }
}

async fn totals_of(
    conn: &mut SqliteConnection,
    filter: &LedgerFilter,
    asked: &[String],
) -> Result<Vec<LedgerTotal>, AppError> {
    let accounts: HashMap<i64, String> = sqlx::query!("SELECT id, owner FROM accounts")
        .fetch_all(&mut *conn)
        .await?
        .into_iter()
        .map(|account| (account.id, account.owner))
        .collect();
    let mut totals = ledger::totals(conn, filter, LedgerGroup::AccountAndCategory).await?;
    totals.retain(|row| {
        row.account_id
            .and_then(|id| accounts.get(&id))
            .is_some_and(|owner| asked_for(asked, owner))
    });
    Ok(totals)
}

fn spent_in(totals: &[LedgerTotal], category_id: Option<i64>) -> Result<Cents, AppError> {
    let rows = totals.iter().filter(|row| row.category_id == category_id);
    Cents::checked_sum(rows.map(|row| row.total))
        .and_then(Cents::checked_neg)
        .ok_or_else(too_large)
}

async fn spending(
    conn: &mut SqliteConnection,
    month: &str,
    asked: &[String],
) -> Result<(Vec<UnbilledCategory>, Option<UncategorizedSpending>), AppError> {
    let filter = month_filter(month);
    let totals = totals_of(conn, &filter, asked).await?;
    let categories = sqlx::query!(
        "SELECT id, name FROM categories WHERE kind = 'spending' OR card_payment = 1 \
         ORDER BY sort_order, id"
    )
    .fetch_all(&mut *conn)
    .await?
    .into_iter()
    .map(|category| {
        Ok(UnbilledCategory {
            category_id: category.id,
            name: category.name,
            spent_cents: spent_in(&totals, Some(category.id))?,
        })
    })
    .collect::<Result<Vec<_>, AppError>>()?;
    let money_out = LedgerFilter {
        flow: Some(TransactionFlow::Out),
        ..filter
    };
    let totals = totals_of(conn, &money_out, asked).await?;
    let loose = totals.iter().filter(|row| row.category_id.is_none());
    let count = loose.map(|row| row.count).sum();
    let uncategorized = if count > 0 {
        Some(UncategorizedSpending {
            count,
            spent_cents: spent_in(&totals, None)?,
        })
    } else {
        None
    };
    Ok((categories, uncategorized))
}

fn total(
    categories: &[UnbilledCategory],
    uncategorized: Option<&UncategorizedSpending>,
) -> Result<Cents, AppError> {
    let parts = categories.iter().map(|row| row.spent_cents);
    Cents::checked_sum(parts.chain(uncategorized.map(|row| row.spent_cents))).ok_or_else(too_large)
}

fn needs_budget(
    mut spent: Vec<UnbilledCategory>,
    uncategorized: Option<UncategorizedSpending>,
    billed: &[BudgetCategory],
) -> Result<NeedsBudget, AppError> {
    spent.retain(|row| {
        row.spent_cents > Cents::default()
            && !billed
                .iter()
                .any(|category| category.category_id == Some(row.category_id))
    });
    spent.sort_by_key(|row| Reverse(row.spent_cents));
    Ok(NeedsBudget {
        total_cents: total(&spent, uncategorized.as_ref())?,
        categories: spent,
        uncategorized,
    })
}

pub async fn month(state: &AppState, request: BudgetMonthRequest) -> Result<BudgetMonth, AppError> {
    let pool = security::pool(state)?;
    let month = request
        .month
        .unwrap_or_else(|| month_text(state.clock.now().date()));
    let asked = request.owners.unwrap_or_default();
    check_month(state, &month)?;
    let mut conn = pool.acquire().await?;
    let owners = owners(&mut conn).await?;
    let accounts_without_owner =
        sqlx::query_scalar!("SELECT name FROM accounts WHERE trim(owner) = '' ORDER BY id")
            .fetch_all(&mut *conn)
            .await?;
    let mut budget = BudgetMonth {
        month,
        last_month: last_month(state),
        accounts_without_owner,
        owners,
        offered_owners: Vec::new(),
        categories: Vec::new(),
        planned_cents: Cents::default(),
        spent_cents: Cents::default(),
        savings: BudgetPlan::default(),
        income: BudgetPlan::default(),
        split: PlannedSplit::default(),
        unplanned_cents: Cents::default(),
        needs_budget: NeedsBudget::default(),
    };
    if !budget.accounts_without_owner.is_empty() {
        return Ok(budget);
    }
    if !opened(&mut conn, &budget.month).await?
        && latest_before(&mut conn, &budget.month).await?.is_some()
    {
        drop(conn);
        let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
        create_month(&mut tx, &budget.month).await?;
        tx.commit().await?;
        conn = pool.acquire().await?;
    }
    let (spent, uncategorized) = spending(&mut conn, &budget.month, &asked).await?;
    budget.spent_cents = total(&spent, uncategorized.as_ref())?;
    let real: HashMap<i64, Cents> = spent
        .iter()
        .map(|row| (row.category_id, row.spent_cents))
        .collect();
    let categories: HashMap<i64, (String, bool)> = sqlx::query!(
        r#"SELECT id, name, kind = 'spending' OR card_payment = 1 AS "counts!: bool" FROM categories"#
    )
    .fetch_all(&mut *conn)
    .await?
    .into_iter()
    .map(|row| (row.id, (row.name, row.counts)))
    .collect();
    budget.offered_owners = budget.owners.clone();
    for mut bill in bills(&mut conn, &budget.month).await? {
        offer(&mut budget.offered_owners, &bill.owner);
        if !asked_for(&asked, &bill.owner) {
            continue;
        }
        if let Some(owner) = known_owner(&budget.owners, &bill.owner) {
            bill.owner = owner;
        }
        budget.planned_cents = budget
            .planned_cents
            .checked_add(bill.amount_cents)
            .ok_or_else(too_large)?;
        match budget.categories.last_mut() {
            Some(group) if group.category_id == bill.category_id => {
                group.planned_cents = group
                    .planned_cents
                    .checked_add(bill.amount_cents)
                    .ok_or_else(too_large)?;
                group.bills.push(bill);
            }
            _ => {
                let category = bill.category_id.and_then(|id| categories.get(&id));
                let counts = category.is_some_and(|(_, counts)| *counts);
                let spent = bill.category_id.and_then(|id| real.get(&id)).copied();
                budget.categories.push(BudgetCategory {
                    category_id: bill.category_id,
                    name: category.map(|(name, _)| name.clone()),
                    planned_cents: bill.amount_cents,
                    real_cents: counts.then(|| spent.unwrap_or_default()),
                    bills: vec![bill],
                });
            }
        }
    }
    budget.needs_budget = needs_budget(spent, uncategorized, &budget.categories)?;
    plans::fill(&mut conn, &mut budget, &asked).await?;
    Ok(budget)
}

pub async fn add(state: &AppState, request: NewBill) -> Result<Bill, AppError> {
    let pool = security::pool(state)?;
    check_month(state, &request.month)?;
    let name = name(&request.name)?;
    let amount = amount(&request.amount)?;
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    let owner = known_owner(&owners(&mut tx).await?, &request.owner).ok_or_else(unknown_owner)?;
    check_category(&mut tx, request.category_id).await?;
    create_month(&mut tx, &request.month).await?;
    let id = sqlx::query_scalar!(
        r#"INSERT INTO budget_bills (month, name, bill_type, owner, amount_cents, category_id)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id AS "id!""#,
        request.month,
        name,
        request.bill_type,
        owner,
        amount,
        request.category_id,
    )
    .fetch_one(&mut *tx)
    .await?;
    let added = bill(&mut tx, id).await?;
    tx.commit().await?;
    Ok(added)
}

pub async fn update(state: &AppState, request: UpdateBillRequest) -> Result<Bill, AppError> {
    let new_name = request.name.as_deref().map(name).transpose()?;
    let new_amount = request.amount.as_deref().map(amount).transpose()?;
    let mut tx = security::pool(state)?.begin_with("BEGIN IMMEDIATE").await?;
    let mut changed = bill(&mut tx, request.id).await?;
    if let Some(name) = new_name {
        changed.name = name;
    }
    if let Some(amount) = new_amount {
        changed.amount_cents = amount;
    }
    if let Some(bill_type) = request.bill_type {
        changed.bill_type = bill_type;
    }
    if let Some(owner) = request.owner.filter(|owner| *owner != changed.owner) {
        changed.owner = known_owner(&owners(&mut tx).await?, &owner).ok_or_else(unknown_owner)?;
    }
    if let Some(id) = request
        .category_id
        .filter(|id| changed.category_id != Some(*id))
    {
        check_category(&mut tx, id).await?;
        changed.category_id = Some(id);
    }
    sqlx::query!(
        "UPDATE budget_bills SET name = ?, bill_type = ?, owner = ?, amount_cents = ?, \
         category_id = ? WHERE id = ?",
        changed.name,
        changed.bill_type,
        changed.owner,
        changed.amount_cents,
        changed.category_id,
        changed.id,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(changed)
}

pub async fn delete(state: &AppState, request: DeleteBillRequest) -> Result<(), AppError> {
    let removed = sqlx::query!("DELETE FROM budget_bills WHERE id = ?", request.id)
        .execute(&security::pool(state)?)
        .await?
        .rows_affected();
    if removed == 0 { Err(no_bill()) } else { Ok(()) }
}

pub async fn rename_owner(
    conn: &mut SqliteConnection,
    from: &str,
    to: &str,
) -> Result<(), AppError> {
    let stored = sqlx::query_scalar!("SELECT DISTINCT owner FROM budget_bills")
        .fetch_all(&mut *conn)
        .await?;
    for owner in stored.iter().filter(|owner| accounts::same(owner, from)) {
        sqlx::query!(
            "UPDATE budget_bills SET owner = ? WHERE owner = ?",
            to,
            owner
        )
        .execute(&mut *conn)
        .await?;
    }
    plans::rename_owner(conn, from, to).await
}

#[cfg(test)]
#[path = "budget_plan_tests.rs"]
mod plan_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{FixedClock, TestDb, missing_db, proptest_config, run};
    use crate::types::{
        AccountKind, BillType, BudgetCategory, CategoryKind, Cents, DeleteAccountRequest,
        DeleteCategoryRequest, LineInput, NewCategory, SaveTransactionLinesRequest, SortDirection,
        TransactionQuery, TransactionSort, UpdateAccountRequest, UpdateCategoryRequest,
    };
    use crate::{accounts, categories, lines, security};
    use proptest::prelude::*;

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    fn fixture(name: &str) -> Fixture {
        let mut db = TestDb::new(&format!("budget-{name}"));
        db.state.clock = Box::new(FixedClock::at("2026-10-15 12:00:00"));
        Fixture(db)
    }

    fn message<T: std::fmt::Debug>(result: Result<T, AppError>) -> String {
        match result {
            Err(AppError::Validation(message)) => message,
            other => panic!("expected Validation, got {other:?}"),
        }
    }

    impl Fixture {
        fn try_open(&self, month: &str) -> Result<BudgetMonth, AppError> {
            run(super::month(
                &self.state,
                BudgetMonthRequest {
                    month: Some(month.into()),
                    owners: None,
                },
            ))
        }

        fn open(&self, month: &str) -> BudgetMonth {
            self.try_open(month).unwrap()
        }

        fn new_bill(&self, month: &str, name: &str, amount: &str, category: &str) -> NewBill {
            NewBill {
                month: month.into(),
                name: name.into(),
                bill_type: BillType::Need,
                owner: "Me".into(),
                amount: amount.into(),
                category_id: self.category_id(category),
            }
        }

        fn bill(&self, month: &str, name: &str, amount: &str, category: &str) -> i64 {
            run(add(
                &self.state,
                self.new_bill(month, name, amount, category),
            ))
            .unwrap()
            .id
        }

        fn spend(&self, date: &str, cents: i64, category: Option<&str>) -> i64 {
            let id = self.row().date(date).amount(Cents::new(cents)).insert();
            if let Some(category) = category {
                self.categorize(id, category);
            }
            id
        }

        fn categorize(&self, id: i64, category: &str) {
            run(sqlx::query(
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) VALUES (?, ?)",
            )
            .bind(id)
            .bind(self.category_id(category))
            .execute(&self.pool()))
            .unwrap();
        }

        fn split(&self, id: i64, parts: &[(&str, Option<&str>)]) {
            let lines = parts
                .iter()
                .map(|(amount, category)| LineInput {
                    name: "Part".into(),
                    amount: (*amount).into(),
                    category_id: category.map(|name| self.category_id(name)),
                })
                .collect();
            run(lines::save(
                &self.state,
                SaveTransactionLinesRequest {
                    transaction_id: id,
                    lines,
                },
            ))
            .unwrap();
        }

        fn change(&self, id: i64, change: UpdateBillRequest) -> Result<Bill, AppError> {
            run(update(&self.state, UpdateBillRequest { id, ..change }))
        }

        fn delete_category(&self, name: &str, replacement: Option<&str>) {
            run(categories::delete(
                &self.state,
                DeleteCategoryRequest {
                    id: self.category_id(name),
                    replacement_id: replacement.map(|name| self.category_id(name)),
                },
            ))
            .unwrap();
        }

        fn edit_category(&self, from: &str, to: &str, kind: CategoryKind, card_payment: bool) {
            run(categories::update(
                &self.state,
                UpdateCategoryRequest {
                    id: self.category_id(from),
                    name: to.into(),
                    description: String::new(),
                    kind,
                    card_payment,
                },
            ))
            .unwrap();
        }

        fn owned(&self, name: &str, owner: &str) -> i64 {
            run(sqlx::query_scalar(
                "INSERT INTO accounts (name, owner, bank_name, account_number, routing_number) \
                 VALUES (?, ?, 'Bank', x'00', x'00') RETURNING id",
            )
            .bind(name)
            .bind(owner)
            .fetch_one(&self.pool()))
            .unwrap()
        }

        fn set_owner(&self, account_id: i64, name: &str, owner: &str) {
            run(accounts::update(
                &self.state,
                UpdateAccountRequest {
                    account_id,
                    name: name.into(),
                    kind: AccountKind::Checking,
                    owner: owner.into(),
                    bank_name: "Bank".into(),
                },
            ))
            .unwrap();
        }
    }

    impl BudgetMonth {
        fn names(&self) -> Vec<&str> {
            self.categories
                .iter()
                .flat_map(|category| &category.bills)
                .map(|bill| bill.name.as_str())
                .collect()
        }

        fn category(&self, name: Option<&str>) -> &BudgetCategory {
            self.categories
                .iter()
                .find(|category| category.name.as_deref() == name)
                .unwrap_or_else(|| panic!("no {name:?} in {:?}", self.categories))
        }

        fn real(&self, name: &str) -> Option<i64> {
            self.category(Some(name)).real_cents.map(Cents::get)
        }

        fn owners_of_bills(&self) -> Vec<&str> {
            self.categories
                .iter()
                .flat_map(|category| &category.bills)
                .map(|bill| bill.owner.as_str())
                .collect()
        }
    }

    #[test]
    fn with_no_month_asked_the_current_one_opens() {
        let f = fixture("current");
        let opened = run(super::month(
            &f.state,
            BudgetMonthRequest {
                month: None,
                owners: None,
            },
        ))
        .unwrap();
        assert_eq!(opened.month, "2026-10");
        assert_eq!(opened.last_month, "2026-11");
        assert_eq!(opened.owners, ["Me"]);
        assert!(opened.categories.is_empty());
    }

    #[test]
    fn the_last_month_rolls_over_the_year() {
        let mut f = fixture("december");
        f.0.state.clock = Box::new(FixedClock::at("2026-12-31 23:59:00"));
        assert_eq!(f.open("2026-12").last_month, "2027-01");
        assert_eq!(f.open("2027-01").month, "2027-01");
    }

    #[test]
    fn only_real_months_up_to_one_ahead_open() {
        let f = fixture("range");
        assert_eq!(
            message(f.try_open("2026-12")),
            "You can plan up to one month ahead."
        );
        for bad in [
            "2026-13",
            "2026-00",
            "2026-1",
            "26-10",
            "2026-10-01",
            "",
            "october",
        ] {
            assert_eq!(message(f.try_open(bad)), "month must be YYYY-MM", "{bad}");
        }
        assert_eq!(
            message(run(add(
                &f.state,
                f.new_bill("2026-12", "Rent", "1", "Housing")
            ))),
            "You can plan up to one month ahead."
        );
    }

    #[test]
    fn bills_are_grouped_in_category_order_with_their_totals() {
        let f = fixture("groups");
        f.bill("2026-10", "Music", "12", "Subscriptions");
        f.bill("2026-10", "Rent", "$1,200.50", "Housing");
        f.bill("2026-10", "Video", "15.99", "Subscriptions");
        let opened = f.open("2026-10");
        assert_eq!(opened.names(), ["Rent", "Music", "Video"]);
        assert_eq!(
            opened.category(Some("Subscriptions")).planned_cents,
            Cents::new(2799)
        );
        assert_eq!(opened.planned_cents, Cents::new(122_849));
        assert_eq!(opened.real("Housing"), Some(0));
    }

    #[test]
    fn a_month_starts_as_a_copy_and_then_stands_alone() {
        let f = fixture("copy");
        let rent = f.bill("2026-08", "Rent", "1000", "Housing");
        assert_eq!(f.open("2026-10").names(), ["Rent"]);
        f.change(
            rent,
            UpdateBillRequest {
                amount: Some("1100".into()),
                ..Default::default()
            },
        )
        .unwrap();
        f.bill("2026-08", "Water", "40", "Utilities");
        assert_eq!(f.open("2026-10").planned_cents, Cents::new(100_000));
        assert_eq!(
            f.open("2026-09").planned_cents,
            Cents::new(114_000),
            "a skipped month copies the latest earlier one"
        );
        f.bill("2026-10", "Gym", "30", "Health and fitness");
        assert_eq!(f.open("2026-08").names(), ["Rent", "Water"]);
        assert_eq!(f.open("2026-11").names(), ["Rent", "Gym"]);
    }

    #[test]
    fn a_month_before_the_first_budget_stays_empty_until_it_gets_a_bill() {
        let f = fixture("before");
        f.bill("2026-10", "Rent", "1000", "Housing");
        assert!(f.open("2026-05").names().is_empty());
        assert!(f.open("2026-06").names().is_empty());
        f.bill("2026-05", "Old rent", "900", "Housing");
        assert_eq!(f.open("2026-06").names(), ["Old rent"]);
        assert_eq!(f.open("2026-10").names(), ["Rent"]);
    }

    #[test]
    fn a_month_whose_bills_were_removed_stays_empty() {
        let f = fixture("emptied");
        f.bill("2026-08", "Rent", "1000", "Housing");
        let opened = f.open("2026-10");
        let id = opened.categories[0].bills[0].id;
        run(delete(&f.state, DeleteBillRequest { id })).unwrap();
        assert!(f.open("2026-10").names().is_empty());
        assert_eq!(f.open("2026-08").names(), ["Rent"]);
        assert_eq!(
            f.open("2026-11").names(),
            ["Rent"],
            "a month with no bills is not a budget to copy"
        );
    }

    #[test]
    fn a_bill_added_to_an_unopened_month_joins_the_copied_ones() {
        let f = fixture("add-unopened");
        f.bill("2026-09", "Rent", "1000", "Housing");
        f.bill("2026-10", "Water", "40", "Utilities");
        assert_eq!(f.open("2026-10").names(), ["Rent", "Water"]);
    }

    #[test]
    fn opening_a_month_twice_at_once_copies_it_once() {
        let f = fixture("race");
        f.bill("2026-09", "Rent", "1000", "Housing");
        let request = || BudgetMonthRequest {
            month: Some("2026-10".into()),
            owners: None,
        };
        let (a, b) = run(async {
            tokio::join!(
                super::month(&f.state, request()),
                super::month(&f.state, request()),
            )
        });
        assert_eq!(a.unwrap().names(), ["Rent"]);
        assert_eq!(b.unwrap().names(), ["Rent"]);
        assert_eq!(f.open("2026-10").names(), ["Rent"]);
    }

    #[test]
    fn an_account_with_no_owner_keeps_every_month_closed() {
        let f = fixture("ownerless");
        f.bill("2026-09", "Rent", "1000", "Housing");
        f.spend("2026-10-02", -500, Some("Housing"));
        let spare = f.owned("Spare", "");
        let closed = f.open("2026-10");
        assert_eq!(closed.accounts_without_owner, ["Spare"]);
        assert!(closed.categories.is_empty());
        assert_eq!(closed.spent_cents, Cents::default());
        f.bill("2026-09", "Water", "40", "Utilities");
        f.set_owner(spare, "Spare", "Me");
        let opened = f.open("2026-10");
        assert!(opened.accounts_without_owner.is_empty());
        assert_eq!(
            opened.names(),
            ["Rent", "Water"],
            "looking at a closed month copied nothing"
        );
    }

    #[test]
    fn real_follows_the_spending_rules() {
        let f = fixture("real");
        f.bill("2026-10", "Food", "100", "Groceries");
        f.bill("2026-10", "Clothes", "50", "Shopping");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        f.spend("2026-10-31", 1000, Some("Groceries"));
        f.spend("2026-09-30", -7777, Some("Groceries"));
        f.spend("2026-11-01", -8888, Some("Groceries"));
        let split = f.spend("2026-10-10", -3000, Some("Shopping"));
        f.split(
            split,
            &[("10", Some("Groceries")), ("15", Some("Shopping"))],
        );
        let opened = f.open("2026-10");
        assert_eq!(opened.real("Groceries"), Some(5000));
        assert_eq!(
            opened.real("Shopping"),
            Some(2000),
            "the discrepancy counts in the row's category"
        );
        assert_eq!(opened.spent_cents, Cents::new(7000));
    }

    #[test]
    fn spent_adds_spending_with_no_bill_and_uncategorized_money_out() {
        let f = fixture("spent");
        f.bill("2026-10", "Food", "100", "Groceries");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        f.spend("2026-10-02", -2000, Some("Travel"));
        f.spend("2026-10-03", -300, None);
        f.spend("2026-10-04", 250_000, None);
        f.spend("2026-10-05", 300_000, Some("Paycheck"));
        f.spend("2026-10-06", -900, Some("Savings transfer"));
        assert_eq!(f.open("2026-10").spent_cents, Cents::new(7300));
    }

    #[test]
    fn a_month_with_no_bills_still_shows_what_was_spent() {
        let f = fixture("spent-empty");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        assert_eq!(f.open("2026-10").spent_cents, Cents::new(5000));
    }

    #[test]
    fn a_linked_transfer_never_counts() {
        let f = fixture("linked");
        f.account("Card");
        f.bill("2026-10", "Card", "100", "Credit card payment");
        let out = f.spend("2026-10-05", -9000, Some("Credit card payment"));
        assert_eq!(f.open("2026-10").real("Credit card payment"), Some(9000));
        let inflow = f
            .row()
            .account(2)
            .date("2026-10-05")
            .amount(Cents::new(9000))
            .insert();
        f.link(out, inflow);
        let opened = f.open("2026-10");
        assert_eq!(opened.real("Credit card payment"), Some(0));
        assert_eq!(opened.spent_cents, Cents::default());
    }

    #[test]
    fn card_payments_count_whatever_the_category_is_called() {
        let f = fixture("card");
        f.edit_category("Credit card payment", "Visa", CategoryKind::Transfer, true);
        f.bill("2026-10", "Visa", "300", "Visa");
        f.spend("2026-10-05", -25_000, Some("Visa"));
        let opened = f.open("2026-10");
        assert_eq!(opened.real("Visa"), Some(25_000));
        assert_eq!(opened.spent_cents, Cents::new(25_000));
    }

    #[test]
    fn a_new_category_can_take_over_card_payments() {
        let f = fixture("card-new");
        f.delete_category("Credit card payment", None);
        run(categories::add(
            &f.state,
            NewCategory {
                name: "Cards".into(),
                description: String::new(),
                kind: CategoryKind::Transfer,
                card_payment: true,
            },
        ))
        .unwrap();
        f.bill("2026-10", "Card", "300", "Cards");
        f.spend("2026-10-05", -100, Some("Cards"));
        assert_eq!(f.open("2026-10").real("Cards"), Some(100));
    }

    #[test]
    fn a_category_that_stops_counting_keeps_its_bills_without_a_real_amount() {
        let f = fixture("kind-change");
        f.bill("2026-10", "Pocket money", "20", "Gifts and donations");
        f.spend("2026-10-05", -100, Some("Gifts and donations"));
        f.edit_category("Gifts and donations", "Gifts", CategoryKind::Income, false);
        let opened = f.open("2026-10");
        assert_eq!(opened.real("Gifts"), None);
        assert_eq!(opened.planned_cents, Cents::new(2000));
        assert_eq!(opened.spent_cents, Cents::default());
    }

    #[test]
    fn only_spending_and_card_payment_categories_take_bills() {
        let f = fixture("allowed");
        for name in ["Paycheck", "Savings transfer", "Account transfer"] {
            assert_eq!(
                message(run(add(&f.state, f.new_bill("2026-10", "Bill", "1", name)))),
                "Pick a spending category.",
                "{name}"
            );
        }
        let gone = NewBill {
            category_id: 999,
            ..f.new_bill("2026-10", "Bill", "1", "Housing")
        };
        assert!(matches!(
            run(add(&f.state, gone)),
            Err(AppError::NotFound(_))
        ));
        assert!(f.open("2026-10").names().is_empty());
    }

    #[test]
    fn amounts_are_read_as_typed_or_refused_with_a_reason() {
        let f = fixture("amounts");
        let id = f.bill("2026-10", "Rent", "5", "Housing");
        let set = |amount: &str| {
            f.change(
                id,
                UpdateBillRequest {
                    amount: Some(amount.into()),
                    ..Default::default()
                },
            )
        };
        for (typed, cents) in [
            ("0", 0),
            (" 49.99 ", 4999),
            ("$1,234.5", 123_450),
            ("1,234,567", 123_456_700),
            ("1000000000", 100_000_000_000),
        ] {
            assert_eq!(
                set(typed).unwrap().amount_cents,
                Cents::new(cents),
                "{typed}"
            );
        }
        for (typed, why) in [
            ("", "Enter an amount like 49.99."),
            ("abc", "Enter an amount like 49.99."),
            ("12,34", "Enter an amount like 49.99."),
            ("1,2345", "Enter an amount like 49.99."),
            (",123", "Enter an amount like 49.99."),
            ("1.234,56", "Enter an amount like 49.99."),
            ("4.999", "Use whole cents, like 49.99."),
            ("-5", "The amount can't be below zero."),
            ("1000000000.01", "Use at most $1,000,000,000."),
        ] {
            assert_eq!(message(set(typed)), why, "{typed}");
        }
        assert_eq!(f.open("2026-10").planned_cents, Cents::new(100_000_000_000));
    }

    #[test]
    fn names_are_trimmed_and_limited() {
        let f = fixture("names");
        let with = |name: &str| run(add(&f.state, f.new_bill("2026-10", name, "1", "Housing")));
        assert_eq!(with("  Rent ").unwrap().name, "Rent");
        assert_eq!(with(&"é".repeat(100)).unwrap().name, "é".repeat(100));
        assert_eq!(message(with("  ")), "Enter a bill name.");
        assert_eq!(
            message(with(&"x".repeat(101))),
            "Use at most 100 characters."
        );
    }

    #[test]
    fn an_owner_must_be_on_an_account_and_takes_its_spelling() {
        let f = fixture("owners");
        f.owned("Joint", "Zoë");
        let with = |owner: &str| {
            run(add(
                &f.state,
                NewBill {
                    owner: owner.into(),
                    ..f.new_bill("2026-10", "Rent", "1", "Housing")
                },
            ))
        };
        assert_eq!(with(" ZOË ").unwrap().owner, "Zoë");
        assert_eq!(message(with("Nobody")), "Pick an owner from your accounts.");
        assert_eq!(f.open("2026-10").owners, ["Me", "Zoë"]);
    }

    #[test]
    fn a_change_touches_only_the_fields_it_names() {
        let f = fixture("partial");
        let id = f.bill("2026-10", "Music", "12", "Subscriptions");
        let changed = f
            .change(
                id,
                UpdateBillRequest {
                    bill_type: Some(BillType::Want),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            changed,
            Bill {
                id,
                name: "Music".into(),
                bill_type: BillType::Want,
                owner: "Me".into(),
                amount_cents: Cents::new(1200),
                category_id: Some(f.category_id("Subscriptions")),
            }
        );
        let moved = f
            .change(
                id,
                UpdateBillRequest {
                    name: Some("Radio".into()),
                    category_id: Some(f.category_id("Entertainment")),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(moved.name, "Radio");
        assert_eq!(
            f.open("2026-10").category(Some("Entertainment")).bills,
            [moved]
        );
    }

    #[test]
    fn a_removed_bill_cannot_be_changed_or_removed_again() {
        let f = fixture("gone");
        let id = f.bill("2026-10", "Music", "12", "Subscriptions");
        run(delete(&f.state, DeleteBillRequest { id })).unwrap();
        assert!(matches!(
            run(delete(&f.state, DeleteBillRequest { id })),
            Err(AppError::NotFound(_))
        ));
        assert!(matches!(
            f.change(id, UpdateBillRequest::default()),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn a_renamed_category_shows_its_new_name() {
        let f = fixture("rename-category");
        f.bill("2026-10", "Music", "12", "Subscriptions");
        f.edit_category("Subscriptions", "Streaming", CategoryKind::Spending, false);
        assert_eq!(
            f.open("2026-10").category(Some("Streaming")).bills[0].name,
            "Music"
        );
    }

    #[test]
    fn deleting_a_category_moves_its_bills_in_every_month() {
        let f = fixture("delete-move");
        f.bill("2026-09", "Music", "12", "Subscriptions");
        f.open("2026-10");
        f.delete_category("Subscriptions", Some("Entertainment"));
        for month in ["2026-09", "2026-10"] {
            let opened = f.open(month);
            assert_eq!(
                opened.category(Some("Entertainment")).bills[0].name,
                "Music"
            );
        }
    }

    #[test]
    fn deleting_a_category_without_a_replacement_keeps_its_bills_uncategorized() {
        let f = fixture("delete-leave");
        f.bill("2026-09", "Music", "12", "Subscriptions");
        f.bill("2026-09", "Rent", "1000", "Housing");
        f.spend("2026-10-01", -700, Some("Subscriptions"));
        f.open("2026-10");
        f.delete_category("Subscriptions", None);
        for month in ["2026-09", "2026-10"] {
            let opened = f.open(month);
            assert_eq!(
                opened.names(),
                ["Rent", "Music"],
                "uncategorized comes last"
            );
            let group = opened.category(None);
            assert_eq!(group.planned_cents, Cents::new(1200));
            assert_eq!(group.real_cents, None);
        }
        assert_eq!(f.open("2026-10").spent_cents, Cents::new(700));
        assert_eq!(f.open("2026-11").names(), ["Rent", "Music"]);

        let id = f.open("2026-10").category(None).bills[0].id;
        let priced = f
            .change(
                id,
                UpdateBillRequest {
                    amount: Some("13".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            (priced.category_id, priced.amount_cents.get()),
            (None, 1300)
        );
        f.change(
            id,
            UpdateBillRequest {
                category_id: Some(f.category_id("Entertainment")),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(f.open("2026-10").real("Entertainment"), Some(0));
    }

    #[test]
    fn categories_report_the_months_they_are_budgeted_in() {
        let f = fixture("usage");
        f.bill("2026-09", "Music", "12", "Subscriptions");
        f.bill("2026-09", "Video", "12", "Subscriptions");
        f.open("2026-10");
        let listed = run(categories::list(&f.state)).unwrap();
        let months = |name: &str| {
            listed
                .iter()
                .find(|c| c.name == name)
                .unwrap()
                .budget_month_count
        };
        assert_eq!((months("Subscriptions"), months("Housing")), (2, 0));
    }

    #[test]
    fn an_owner_renamed_on_every_account_is_renamed_on_the_bills() {
        let f = fixture("rename-owner");
        let second = f.owned("Second", "Me");
        f.owned("Other", "Alex");
        f.bill("2026-09", "Rent", "1000", "Housing");
        f.open("2026-10");
        run(add(
            &f.state,
            NewBill {
                owner: "Alex".into(),
                ..f.new_bill("2026-10", "Gym", "1", "Housing")
            },
        ))
        .unwrap();
        f.set_owner(1, "Checking", "Sam");
        assert_eq!(f.open("2026-10").owners_of_bills(), ["Me", "Alex"]);
        f.set_owner(second, "Second", "Sam");
        assert_eq!(f.open("2026-09").owners_of_bills(), ["Sam"]);
        assert_eq!(f.open("2026-10").owners_of_bills(), ["Sam", "Alex"]);
    }

    #[test]
    fn respelling_the_only_accounts_owner_respells_the_bills() {
        let f = fixture("respell");
        f.bill("2026-10", "Rent", "1000", "Housing");
        f.set_owner(1, "Checking", "ME");
        assert_eq!(f.open("2026-10").owners_of_bills(), ["ME"]);
    }

    #[test]
    fn a_deleted_owners_bills_stay_and_can_still_be_changed() {
        let f = fixture("delete-owner");
        let account = f.owned("Joint", "Alex");
        let id = run(add(
            &f.state,
            NewBill {
                owner: "Alex".into(),
                ..f.new_bill("2026-10", "Gym", "30", "Housing")
            },
        ))
        .unwrap()
        .id;
        run(accounts::delete(
            &f.state,
            DeleteAccountRequest {
                account_id: account,
            },
        ))
        .unwrap();
        let opened = f.open("2026-10");
        assert_eq!(opened.owners_of_bills(), ["Alex"]);
        assert_eq!(opened.owners, ["Me"]);
        let changed = f
            .change(
                id,
                UpdateBillRequest {
                    owner: Some("Alex".into()),
                    amount: Some("31".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(changed.owner, "Alex");
    }

    #[test]
    fn a_bill_shows_its_owner_as_the_accounts_spell_it() {
        let f = fixture("owner-spelling");
        let account = f.owned("Joint", "Alex");
        run(add(
            &f.state,
            NewBill {
                owner: "Alex".into(),
                ..f.new_bill("2026-10", "Gym", "30", "Housing")
            },
        ))
        .unwrap();
        run(accounts::delete(
            &f.state,
            DeleteAccountRequest {
                account_id: account,
            },
        ))
        .unwrap();
        f.owned("Again", "ALEX");
        assert_eq!(f.open("2026-10").owners_of_bills(), ["ALEX"]);
    }

    #[test]
    fn a_missing_database_is_reported() {
        let state = missing_db();
        assert!(matches!(
            run(super::month(
                &state,
                BudgetMonthRequest {
                    month: None,
                    owners: None,
                }
            )),
            Err(AppError::Database(_))
        ));
        assert!(security::pool(&state).is_err());
    }

    impl Fixture {
        fn unbilled(&self, month: &str) -> Vec<(String, i64)> {
            self.open(month)
                .needs_budget
                .categories
                .into_iter()
                .map(|row| (row.name, row.spent_cents.get()))
                .collect()
        }

        fn loose(&self, month: &str) -> Option<(u32, i64)> {
            self.open(month)
                .needs_budget
                .uncategorized
                .map(|row| (row.count, row.spent_cents.get()))
        }

        fn needs_total(&self, month: &str) -> i64 {
            self.open(month).needs_budget.total_cents.get()
        }
    }

    fn rows(expected: &[(&str, i64)]) -> Vec<(String, i64)> {
        expected
            .iter()
            .map(|(name, cents)| ((*name).to_owned(), *cents))
            .collect()
    }

    #[test]
    fn categories_spent_in_without_a_bill_are_listed_largest_first() {
        let f = fixture("needs-order");
        f.bill("2026-10", "Rent", "1000", "Housing");
        f.spend("2026-10-01", -100_000, Some("Housing"));
        f.spend("2026-10-02", -2000, Some("Groceries"));
        f.spend("2026-10-03", -9000, Some("Travel"));
        f.spend("2026-10-04", -5000, Some("Credit card payment"));
        assert_eq!(
            f.unbilled("2026-10"),
            rows(&[
                ("Travel", 9000),
                ("Credit card payment", 5000),
                ("Groceries", 2000)
            ])
        );
        assert_eq!(f.needs_total("2026-10"), 16_000);
    }

    #[test]
    fn equal_amounts_are_listed_in_category_order() {
        let f = fixture("needs-ties");
        f.exec("UPDATE categories SET sort_order = 0 WHERE name = 'Travel'");
        f.spend("2026-10-01", -500, Some("Groceries"));
        f.spend("2026-10-02", -500, Some("Travel"));
        assert_eq!(
            f.unbilled("2026-10"),
            rows(&[("Travel", 500), ("Groceries", 500)])
        );
    }

    #[test]
    fn income_and_ordinary_transfers_are_never_listed() {
        let f = fixture("needs-kinds");
        f.spend("2026-10-01", -700, Some("Paycheck"));
        f.spend("2026-10-02", -900, Some("Savings transfer"));
        assert_eq!(f.unbilled("2026-10"), rows(&[]));
        assert_eq!(f.loose("2026-10"), None);
        assert_eq!(f.needs_total("2026-10"), 0);
    }

    #[test]
    fn a_category_is_listed_only_while_its_net_of_refunds_is_above_zero() {
        let f = fixture("needs-refunds");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        f.spend("2026-10-02", 1000, Some("Groceries"));
        f.spend("2026-10-03", -3000, Some("Travel"));
        f.spend("2026-10-04", 3000, Some("Travel"));
        f.spend("2026-10-05", 800, Some("Shopping"));
        assert_eq!(f.unbilled("2026-10"), rows(&[("Groceries", 4000)]));
        assert_eq!(f.needs_total("2026-10"), 4000);
    }

    #[test]
    fn only_the_shown_months_spending_is_listed() {
        let f = fixture("needs-month");
        f.spend("2026-09-30", -1, Some("Groceries"));
        f.spend("2026-10-01", -20, Some("Groceries"));
        f.spend("2026-10-31", -300, Some("Groceries"));
        f.spend("2026-11-01", -4000, Some("Groceries"));
        f.spend("2026-09-30", -50_000, None);
        f.spend("2026-11-01", -600_000, None);
        assert_eq!(f.unbilled("2026-10"), rows(&[("Groceries", 320)]));
        assert_eq!(f.loose("2026-10"), None);
    }

    #[test]
    fn a_split_row_lists_each_part_under_its_own_category() {
        let f = fixture("needs-split");
        let id = f.spend("2026-10-10", -3000, Some("Shopping"));
        f.split(id, &[("10", Some("Groceries")), ("15", Some("Shopping"))]);
        assert_eq!(
            f.unbilled("2026-10"),
            rows(&[("Shopping", 2000), ("Groceries", 1000)])
        );
    }

    #[test]
    fn a_linked_transfer_is_not_listed() {
        let f = fixture("needs-linked");
        f.account("Card");
        let out = f.spend("2026-10-05", -9000, Some("Credit card payment"));
        let inflow = f
            .row()
            .account(2)
            .date("2026-10-05")
            .amount(Cents::new(9000))
            .insert();
        f.link(out, inflow);
        assert_eq!(f.unbilled("2026-10"), rows(&[]));
        assert_eq!(f.loose("2026-10"), None);
    }

    #[test]
    fn a_category_leaves_the_list_with_a_bill_and_returns_without_it() {
        let f = fixture("needs-bill");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        f.spend("2026-10-02", -700, Some("Travel"));
        let id = f.bill("2026-10", "Food", "0", "Groceries");
        assert_eq!(f.unbilled("2026-10"), rows(&[("Travel", 700)]));
        assert_eq!(f.needs_total("2026-10"), 700);
        run(delete(&f.state, DeleteBillRequest { id })).unwrap();
        assert_eq!(
            f.unbilled("2026-10"),
            rows(&[("Groceries", 5000), ("Travel", 700)])
        );
    }

    #[test]
    fn only_the_shown_months_bills_take_a_category_off_the_list() {
        let f = fixture("needs-other-month");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        f.bill("2026-11", "Food", "100", "Groceries");
        assert_eq!(f.unbilled("2026-10"), rows(&[("Groceries", 5000)]));
    }

    #[test]
    fn bills_copied_when_a_month_opens_count_at_once() {
        let f = fixture("needs-copy");
        f.bill("2026-09", "Food", "100", "Groceries");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        assert_eq!(f.unbilled("2026-10"), rows(&[]));
    }

    #[test]
    fn uncategorized_money_out_is_counted_and_money_in_is_not() {
        let f = fixture("needs-loose");
        f.spend("2026-10-01", -300, None);
        f.spend("2026-10-02", -400, None);
        f.spend("2026-10-03", 250_000, None);
        f.spend("2026-10-04", -1000, Some("Groceries"));
        assert_eq!(f.loose("2026-10"), Some((2, 700)));
        assert_eq!(f.needs_total("2026-10"), 1700);
    }

    #[test]
    fn a_row_with_several_uncategorized_lines_counts_once() {
        let f = fixture("needs-loose-lines");
        let id = f.spend("2026-10-01", -3000, Some("Groceries"));
        f.split(id, &[("5", None), ("7", None), ("18", Some("Groceries"))]);
        assert_eq!(f.loose("2026-10"), Some((1, 1200)));
        assert_eq!(f.unbilled("2026-10"), rows(&[("Groceries", 1800)]));
    }

    #[test]
    fn an_uncategorized_discrepancy_counts_as_uncategorized() {
        let f = fixture("needs-discrepancy");
        let id = f.spend("2026-10-01", -3000, None);
        f.split(id, &[("10", Some("Groceries"))]);
        assert_eq!(f.loose("2026-10"), Some((1, 2000)));
        assert_eq!(f.unbilled("2026-10"), rows(&[("Groceries", 1000)]));
    }

    #[test]
    fn an_uncategorized_discount_line_leaves_a_row_below_zero() {
        let f = fixture("needs-loose-discount");
        f.bill("2026-10", "Food", "100", "Groceries");
        let id = f.spend("2026-10-01", -2000, None);
        f.split(id, &[("25", Some("Groceries")), ("-5", None)]);
        assert_eq!(f.loose("2026-10"), Some((1, -500)));
        assert_eq!(f.needs_total("2026-10"), -500);
        assert_eq!(f.open("2026-10").spent_cents.get(), 2000);
    }

    #[test]
    fn lines_over_the_bank_amount_leave_a_row_below_zero() {
        let f = fixture("needs-loose-over");
        f.bill("2026-10", "Food", "100", "Groceries");
        let id = f.spend("2026-10-01", -20_000, None);
        f.split(id, &[("215", Some("Groceries"))]);
        assert_eq!(f.loose("2026-10"), Some((1, -1500)));
        assert_eq!(f.needs_total("2026-10"), -1500);
        assert_eq!(f.open("2026-10").spent_cents.get(), 20_000);
    }

    #[test]
    fn uncategorized_rows_that_cancel_out_are_still_listed() {
        let f = fixture("needs-loose-zero");
        let id = f.spend("2026-10-01", -20_000, None);
        f.split(id, &[("215", Some("Groceries"))]);
        f.spend("2026-10-02", -1500, None);
        assert_eq!(f.loose("2026-10"), Some((2, 0)));
        assert_eq!(f.needs_total("2026-10"), 21_500);
        assert_eq!(f.open("2026-10").spent_cents.get(), 21_500);
    }

    #[test]
    fn a_covered_row_with_no_category_of_its_own_is_filtered_but_not_counted() {
        let f = fixture("needs-covered-filter");
        let id = f.spend("2026-10-01", -3000, None);
        f.split(id, &[("30", Some("Groceries"))]);
        let plain = f.spend("2026-10-02", -100, None);
        assert_eq!(f.loose("2026-10"), Some((1, 100)));
        let page = run(crate::transactions::list(
            &f.state,
            TransactionQuery {
                from: Some("2026-10-01".into()),
                to: Some("2026-10-31".into()),
                search: None,
                category_id: None,
                uncategorized: Some(true),
                account_id: None,
                account_kind: None,
                owner: None,
                flow: None,
                amount: None,
                description: None,
                sort: TransactionSort::Date,
                direction: SortDirection::Asc,
                page: 0,
                page_size: 50,
            },
        ))
        .unwrap();
        let listed: Vec<i64> = page.rows.iter().map(|row| row.id).collect();
        assert_eq!(listed, [id, plain]);
    }

    #[test]
    fn a_fully_split_row_is_not_uncategorized() {
        let f = fixture("needs-split-whole");
        let id = f.spend("2026-10-01", -3000, None);
        f.split(id, &[("10", Some("Groceries")), ("20", Some("Shopping"))]);
        assert_eq!(f.loose("2026-10"), None);
        assert_eq!(f.needs_total("2026-10"), 3000);
    }

    #[test]
    fn a_bill_under_uncategorized_leaves_the_uncategorized_row() {
        let f = fixture("needs-loose-bill");
        f.bill("2026-10", "Music", "12", "Subscriptions");
        f.delete_category("Subscriptions", None);
        f.spend("2026-10-01", -700, None);
        assert_eq!(f.open("2026-10").category(None).planned_cents.get(), 1200);
        assert_eq!(f.loose("2026-10"), Some((1, 700)));
    }

    #[test]
    fn nothing_needs_a_budget_while_an_account_has_no_owner() {
        let f = fixture("needs-ownerless");
        f.spend("2026-10-01", -500, Some("Groceries"));
        f.spend("2026-10-02", -600, None);
        f.owned("Spare", "");
        assert_eq!(f.open("2026-10").needs_budget, Default::default());
    }

    #[test]
    fn the_unbilled_spending_reaches_the_ui_in_camel_case() {
        let f = fixture("needs-json");
        f.spend("2026-10-01", -500, Some("Groceries"));
        f.spend("2026-10-02", -60, None);
        assert_eq!(
            serde_json::to_value(f.open("2026-10")).unwrap()["needsBudget"],
            serde_json::json!({
                "totalCents": 560,
                "categories": [{ "categoryId": f.category_id("Groceries"), "name": "Groceries", "spentCents": 500 }],
                "uncategorized": { "count": 1, "spentCents": 60 },
            })
        );
    }

    proptest! {
        #![proptest_config(proptest_config(24))]

        #[test]
        fn the_unbilled_total_is_the_sum_of_the_unbilled_spending(
            rows in prop::collection::vec((-1_000_000i64..=1_000_000, 0usize..4), 0..8),
        ) {
            let f = fixture("needs-property");
            let names = ["Housing", "Groceries", "Travel"];
            f.bill("2026-10", "Rent", "1", "Housing");
            for (cents, category) in &rows {
                f.spend("2026-10-10", *cents, names.get(*category).copied());
            }
            let net = |category: usize| -rows.iter().filter(|(_, c)| *c == category).map(|(cents, _)| cents).sum::<i64>();
            let mut unbilled: Vec<(String, i64)> = [1, 2].into_iter().map(|c| (names[c].to_owned(), net(c))).filter(|(_, cents)| *cents > 0).collect();
            unbilled.sort_by_key(|(_, cents)| -cents);
            let loose: Vec<i64> = rows.iter().filter(|(cents, c)| *c == 3 && *cents < 0).map(|(cents, _)| -cents).collect();
            let total = unbilled.iter().map(|(_, cents)| cents).sum::<i64>() + loose.iter().sum::<i64>();
            prop_assert_eq!(f.needs_total("2026-10"), total);
            prop_assert_eq!(f.unbilled("2026-10"), unbilled);
            prop_assert_eq!(f.loose("2026-10"), (!loose.is_empty()).then(|| (loose.len() as u32, loose.iter().sum())));
        }
    }

    proptest! {
        #![proptest_config(proptest_config(24))]

        #[test]
        fn planned_and_spent_are_the_sums_of_their_parts(
            planned in prop::collection::vec((0i64..=100_000_000, 0usize..3), 1..6),
            rows in prop::collection::vec((-1_000_000i64..=1_000_000, 0usize..4), 0..6),
        ) {
            let f = fixture("totals-property");
            let names = ["Housing", "Groceries", "Credit card payment"];
            for (cents, category) in &planned {
                f.bill("2026-10", "Bill", &Cents::new(*cents).to_string(), names[*category]);
            }
            for (cents, category) in &rows {
                f.spend("2026-10-10", *cents, names.get(*category).copied());
            }
            let budget = f.open("2026-10");
            let sum = |category: usize| planned.iter().filter(|(_, c)| *c == category).map(|(cents, _)| cents).sum::<i64>();
            let real = |category: usize| -rows.iter().filter(|(_, c)| *c == category).map(|(cents, _)| cents).sum::<i64>();
            for group in &budget.categories {
                let category = names.iter().position(|name| Some(*name) == group.name.as_deref()).unwrap();
                prop_assert_eq!(group.planned_cents.get(), sum(category));
                prop_assert_eq!(group.real_cents.unwrap().get(), real(category));
            }
            let loose: i64 = rows.iter().filter(|(cents, c)| *c == 3 && *cents < 0).map(|(cents, _)| -cents).sum();
            prop_assert_eq!(budget.planned_cents.get(), planned.iter().map(|(cents, _)| cents).sum::<i64>());
            prop_assert_eq!(budget.spent_cents.get(), real(0) + real(1) + real(2) + loose);
        }
    }
}
