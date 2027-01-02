use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Cents;

/// Whether a bill is a need or a want.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, sqlx::Type)]
#[serde(rename_all = "camelCase")]
#[sqlx(rename_all = "lowercase")]
#[ts(export)]
pub enum BillType {
    Need,
    Want,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BudgetMonthRequest {
    /// "YYYY-MM"; absent means the current month.
    #[ts(optional)]
    pub month: Option<String>,
    /// Whose month to show; absent or empty means everyone's.
    #[ts(optional)]
    pub owners: Option<Vec<String>>,
}

/// One thing the user expects to pay in a month.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Bill {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub bill_type: BillType,
    pub owner: String,
    #[ts(type = "number")]
    pub amount_cents: Cents,
    /// `None` after its category was deleted without a replacement.
    #[ts(type = "number | null")]
    pub category_id: Option<i64>,
}

/// The bills of one category and what they add up to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BudgetCategory {
    #[ts(type = "number | null")]
    pub category_id: Option<i64>,
    /// `None` for the bills with no category.
    pub name: Option<String>,
    #[ts(type = "number")]
    pub planned_cents: Cents,
    /// What was spent in the month; `None` when the category doesn't count as spending.
    #[ts(type = "number | null")]
    pub real_cents: Option<Cents>,
    pub bills: Vec<Bill>,
}

/// A category with spending in the month but no bill.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UnbilledCategory {
    #[ts(type = "number")]
    pub category_id: i64,
    pub name: String,
    #[ts(type = "number")]
    pub spent_cents: Cents,
}

/// The month's money out with no category.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UncategorizedSpending {
    /// How many transactions; one split into several uncategorized lines counts once.
    pub count: u32,
    #[ts(type = "number")]
    pub spent_cents: Cents,
}

/// The month's spending that no bill covers.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NeedsBudget {
    /// The sum of everything listed here.
    #[ts(type = "number")]
    pub total_cents: Cents,
    /// Largest first.
    pub categories: Vec<UnbilledCategory>,
    /// `None` when all money out has a category.
    pub uncategorized: Option<UncategorizedSpending>,
}

/// One month's budget, for the owners asked for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BudgetMonth {
    /// "YYYY-MM".
    pub month: String,
    /// The last month that can be opened, "YYYY-MM".
    pub last_month: String,
    /// While any account has no owner, the month stays closed and the rest is empty.
    pub accounts_without_owner: Vec<String>,
    /// The owners on the accounts, by name, whoever was asked for.
    pub owners: Vec<String>,
    /// Everyone with an account, or with a bill or planned amount in the month, whoever was asked for.
    pub offered_owners: Vec<String>,
    /// In category order, the bills with no category last.
    pub categories: Vec<BudgetCategory>,
    #[ts(type = "number")]
    pub planned_cents: Cents,
    /// All spending in the month, with or without a bill, uncategorized included.
    #[ts(type = "number")]
    pub spent_cents: Cents,
    /// Real is money in minus money out of savings accounts.
    pub savings: BudgetPlan,
    /// Real is the money in income categories.
    pub income: BudgetPlan,
    pub split: PlannedSplit,
    /// Planned income minus planned bills and planned savings.
    #[ts(type = "number")]
    pub unplanned_cents: Cents,
    pub needs_budget: NeedsBudget,
}

/// What an amount planned per owner is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, sqlx::Type)]
#[serde(rename_all = "camelCase")]
#[sqlx(rename_all = "lowercase")]
#[ts(export)]
pub enum PlanKind {
    Savings,
    Income,
}

#[derive(Debug)]
pub struct StoredPlan {
    pub month: String,
    pub owner: String,
    pub kind: PlanKind,
    pub amount_cents: Cents,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct OwnerPlan {
    pub owner: String,
    #[ts(type = "number")]
    pub planned_cents: Cents,
    #[ts(type = "number")]
    pub real_cents: Cents,
}

/// Savings or income in one month.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BudgetPlan {
    #[ts(type = "number")]
    pub planned_cents: Cents,
    #[ts(type = "number")]
    pub real_cents: Cents,
    /// By name: the owners on the accounts, and others with an amount planned in the month.
    pub owners: Vec<OwnerPlan>,
}

/// Planned amounts as whole percentages of planned income; all 0 without planned income.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlannedSplit {
    #[ts(type = "number")]
    pub needs_percent: i64,
    #[ts(type = "number")]
    pub wants_percent: i64,
    #[ts(type = "number")]
    pub savings_percent: i64,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SetPlannedAmountRequest {
    /// "YYYY-MM".
    pub month: String,
    /// An owner on an account, or one with an amount planned in the month.
    pub owner: String,
    pub kind: PlanKind,
    /// Dollars as typed, such as "49.99" or "$1,200".
    pub amount: String,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewBill {
    /// "YYYY-MM".
    pub month: String,
    /// 1..=100 chars after trimming.
    pub name: String,
    pub bill_type: BillType,
    /// An owner on an account.
    pub owner: String,
    /// Dollars as typed, such as "49.99" or "$1,200".
    pub amount: String,
    #[ts(type = "number")]
    pub category_id: i64,
}

/// Changes only the fields it names.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UpdateBillRequest {
    #[ts(type = "number")]
    pub id: i64,
    #[ts(optional)]
    pub name: Option<String>,
    #[ts(optional)]
    pub bill_type: Option<BillType>,
    #[ts(optional)]
    pub owner: Option<String>,
    #[ts(optional)]
    pub amount: Option<String>,
    #[ts(optional, type = "number")]
    pub category_id: Option<i64>,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeleteBillRequest {
    #[ts(type = "number")]
    pub id: i64,
}
