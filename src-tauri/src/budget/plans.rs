use sqlx::SqliteConnection;

use super::{
    amount, check_month, create_month, known_owner, month_filter, owners, too_large, unknown_owner,
};
use crate::types::{
    AccountKind, AppError, AppState, BillType, BudgetMonth, BudgetPlan, CategoryKind, Cents,
    LedgerFilter, LedgerGroup, OwnerPlan, PlanKind, PlannedSplit, SetPlannedAmountRequest,
    StoredPlan,
};
use crate::{accounts, ledger, security};

async fn stored(conn: &mut SqliteConnection, month: &str) -> Result<Vec<StoredPlan>, AppError> {
    Ok(sqlx::query_as!(
        StoredPlan,
        r#"SELECT month, owner, kind AS "kind: PlanKind", amount_cents AS "amount_cents: Cents"
           FROM budget_plans WHERE month = ? ORDER BY owner"#,
        month,
    )
    .fetch_all(conn)
    .await?)
}

fn rows(accounts: &[String], plans: &[StoredPlan], kind: PlanKind) -> Result<BudgetPlan, AppError> {
    let mut owners = accounts.to_vec();
    for plan in plans {
        if known_owner(&owners, &plan.owner).is_none() {
            owners.push(plan.owner.clone());
        }
    }
    owners.sort_by_key(|owner| owner.to_lowercase());
    let owners = owners
        .into_iter()
        .map(|owner| {
            let own = plans
                .iter()
                .filter(|plan| plan.kind == kind && accounts::same(&plan.owner, &owner))
                .map(|plan| plan.amount_cents);
            Ok(OwnerPlan {
                planned_cents: Cents::checked_sum(own).ok_or_else(too_large)?,
                real_cents: Cents::default(),
                owner,
            })
        })
        .collect::<Result<Vec<_>, AppError>>()?;
    Ok(BudgetPlan {
        planned_cents: Cents::checked_sum(owners.iter().map(|row| row.planned_cents))
            .ok_or_else(too_large)?,
        real_cents: Cents::default(),
        owners,
    })
}

fn add_real(plan: &mut BudgetPlan, owner: &str, cents: Cents) -> Result<(), AppError> {
    for row in &mut plan.owners {
        if accounts::same(&row.owner, owner) {
            row.real_cents = row.real_cents.checked_add(cents).ok_or_else(too_large)?;
        }
    }
    plan.real_cents = plan.real_cents.checked_add(cents).ok_or_else(too_large)?;
    Ok(())
}

async fn add_real_amounts(
    conn: &mut SqliteConnection,
    budget: &mut BudgetMonth,
) -> Result<(), AppError> {
    let owners = sqlx::query_scalar!("SELECT DISTINCT owner FROM accounts")
        .fetch_all(&mut *conn)
        .await?;
    for owner in owners {
        let everything = LedgerFilter {
            owner: Some(owner.clone()),
            ..month_filter(&budget.month)
        };
        let received = ledger::totals(conn, &everything, LedgerGroup::Category)
            .await?
            .into_iter()
            .filter(|row| row.kind == Some(CategoryKind::Income))
            .map(|row| row.total);
        let received = Cents::checked_sum(received).ok_or_else(too_large)?;
        add_real(&mut budget.income, &owner, received)?;
        let savings_accounts = LedgerFilter {
            kind: Some(AccountKind::Savings),
            ..everything
        };
        let saved = ledger::totals(conn, &savings_accounts, LedgerGroup::Category)
            .await?
            .into_iter()
            .map(|row| row.total);
        let saved = Cents::checked_sum(saved).ok_or_else(too_large)?;
        add_real(&mut budget.savings, &owner, saved)?;
    }
    Ok(())
}

fn percent(part: Cents, income: Cents) -> Result<i64, AppError> {
    let (part, income) = (i128::from(part.get()), i128::from(income.get()));
    if income == 0 {
        return Ok(0);
    }
    i64::try_from((part * 200 + income) / (income * 2)).map_err(|_| too_large())
}

fn split(budget: &BudgetMonth) -> Result<PlannedSplit, AppError> {
    let income = budget.income.planned_cents;
    let bills = |bill_type: BillType| {
        let amounts = budget
            .categories
            .iter()
            .flat_map(|category| &category.bills)
            .filter(|bill| bill.bill_type == bill_type)
            .map(|bill| bill.amount_cents);
        Cents::checked_sum(amounts).ok_or_else(too_large)
    };
    Ok(PlannedSplit {
        needs_percent: percent(bills(BillType::Need)?, income)?,
        wants_percent: percent(bills(BillType::Want)?, income)?,
        savings_percent: percent(budget.savings.planned_cents, income)?,
    })
}

pub(super) async fn fill(
    conn: &mut SqliteConnection,
    budget: &mut BudgetMonth,
) -> Result<(), AppError> {
    let plans = stored(conn, &budget.month).await?;
    budget.savings = rows(&budget.owners, &plans, PlanKind::Savings)?;
    budget.income = rows(&budget.owners, &plans, PlanKind::Income)?;
    add_real_amounts(conn, budget).await?;
    budget.split = split(budget)?;
    budget.unplanned_cents = budget
        .income
        .planned_cents
        .checked_sub(budget.planned_cents)
        .and_then(|left| left.checked_sub(budget.savings.planned_cents))
        .ok_or_else(too_large)?;
    Ok(())
}

pub(super) async fn copy(
    conn: &mut SqliteConnection,
    from: Option<&str>,
    to: &str,
) -> Result<(), AppError> {
    sqlx::query!(
        "INSERT INTO budget_plans (month, owner, kind, amount_cents) \
         SELECT ?1, owner, kind, amount_cents FROM budget_plans \
         WHERE month = ?2 AND amount_cents > 0",
        to,
        from,
    )
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn set_planned_amount(
    state: &AppState,
    request: SetPlannedAmountRequest,
) -> Result<(), AppError> {
    let pool = security::pool(state)?;
    check_month(state, &request.month)?;
    let amount = amount(&request.amount)?;
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    create_month(&mut tx, &request.month).await?;
    let planned: Vec<String> = stored(&mut tx, &request.month)
        .await?
        .into_iter()
        .map(|plan| plan.owner)
        .collect();
    let owner = known_owner(&planned, &request.owner)
        .or(known_owner(&owners(&mut tx).await?, &request.owner))
        .ok_or_else(unknown_owner)?;
    sqlx::query!(
        "INSERT INTO budget_plans (month, owner, kind, amount_cents) VALUES (?, ?, ?, ?) \
         ON CONFLICT (month, owner, kind) DO UPDATE SET amount_cents = excluded.amount_cents",
        request.month,
        owner,
        request.kind,
        amount,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

pub(super) async fn rename_owner(
    conn: &mut SqliteConnection,
    from: &str,
    to: &str,
) -> Result<(), AppError> {
    let moved: Vec<StoredPlan> = sqlx::query_as!(
        StoredPlan,
        r#"SELECT month, owner, kind AS "kind: PlanKind", amount_cents AS "amount_cents: Cents"
           FROM budget_plans"#
    )
    .fetch_all(&mut *conn)
    .await?
    .into_iter()
    .filter(|plan| accounts::same(&plan.owner, from) || accounts::same(&plan.owner, to))
    .collect();
    for plan in &moved {
        sqlx::query!(
            "DELETE FROM budget_plans WHERE month = ? AND owner = ? AND kind = ?",
            plan.month,
            plan.owner,
            plan.kind,
        )
        .execute(&mut *conn)
        .await?;
    }
    for plan in &moved {
        sqlx::query!(
            "INSERT INTO budget_plans (month, owner, kind, amount_cents) VALUES (?, ?, ?, ?) \
             ON CONFLICT (month, owner, kind) \
             DO UPDATE SET amount_cents = amount_cents + excluded.amount_cents",
            plan.month,
            to,
            plan.kind,
            plan.amount_cents,
        )
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}
