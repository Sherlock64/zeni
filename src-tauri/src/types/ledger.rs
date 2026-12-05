//! Ledger reads (Rust only): the filter, account scope, order and what a read returns.

use super::{AccountKind, CategoryKind, Cents, SortDirection, Transaction, TransactionSort};

/// Which accounts a ledger read covers.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum AccountScope {
    /// Every account.
    #[default]
    All,
    /// The account with this id.
    One(i64),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CategoryFilter {
    Id(i64),
    Uncategorized,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SetByFilter {
    Model,
    /// Set by the model or not set: neither user nor nickname.
    ModelOrUnset,
}

/// Which rows a ledger read takes. `None` fields don't filter.
#[derive(Debug, Clone, Default)]
pub struct LedgerFilter {
    pub scope: AccountScope,
    /// Inclusive "YYYY-MM-DD" bounds, validated by the caller.
    pub from: Option<String>,
    pub to: Option<String>,
    pub category: Option<CategoryFilter>,
    pub set_by: Option<SetByFilter>,
    pub reviewed: Option<bool>,
    pub import_id: Option<i64>,
    /// Text in the nickname, description, memo or note: ASCII case-insensitive, wildcards literal.
    pub search: Option<String>,
    /// The account's type.
    pub kind: Option<AccountKind>,
    /// The account's owner; `""` means no owner.
    pub owner: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LedgerOrder {
    /// Oldest stored first.
    Id,
    /// Category sort order, then newest first.
    CategoryNewestFirst,
    /// The list's column and direction, with the row id as tie-breaker.
    Sort(TransactionSort, SortDirection),
}

/// One page of `size` rows; `number` is 0-based.
#[derive(Debug, Clone, Copy)]
pub struct LedgerPage {
    pub size: u32,
    pub number: u32,
}

/// One raw row with its effective category.
#[derive(Debug)]
pub struct LedgerRow {
    pub transaction: Transaction,
    pub bank_category: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LedgerGroup {
    /// By effective category, in category sort order; uncategorized rows form one group.
    Category,
}

/// One group's row count and summed amount. The category fields are `None` for uncategorized.
#[derive(Debug, PartialEq, Eq)]
pub struct LedgerTotal {
    pub category_id: Option<i64>,
    pub name: Option<String>,
    pub kind: Option<CategoryKind>,
    pub count: u32,
    pub total: Cents,
}
