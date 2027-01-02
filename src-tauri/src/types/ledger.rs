use super::{
    AccountKind, CategoryKind, Cents, SortDirection, Transaction, TransactionFlow, TransactionSort,
};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum AccountScope {
    #[default]
    All,
    One(i64),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CategoryFilter {
    Id(i64),
    Uncategorized,
    UncategorizedPart,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SetByFilter {
    Model,
    ModelOrUnset,
}

#[derive(Debug, Clone, Default)]
pub struct LedgerFilter {
    pub scope: AccountScope,
    pub from: Option<String>,
    pub to: Option<String>,
    pub category: Option<CategoryFilter>,
    pub set_by: Option<SetByFilter>,
    pub reviewed: Option<bool>,
    pub import_id: Option<i64>,
    pub search: Option<String>,
    pub kind: Option<AccountKind>,
    pub owner: Option<String>,
    pub flow: Option<TransactionFlow>,
    pub amount: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LedgerOrder {
    Id,
    CategoryNewestFirst,
    Sort(TransactionSort, SortDirection),
}

#[derive(Debug, Clone, Copy)]
pub struct LedgerPage {
    pub size: u32,
    pub number: u32,
}

#[derive(Debug)]
pub struct LedgerRow {
    pub transaction: Transaction,
    pub bank_category: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LedgerGroup {
    Category,
    AccountAndCategory,
}

#[derive(Debug, PartialEq, Eq)]
pub struct LedgerTotal {
    pub account_id: Option<i64>,
    pub category_id: Option<i64>,
    pub name: Option<String>,
    pub kind: Option<CategoryKind>,
    pub count: u32,
    pub total: Cents,
}
