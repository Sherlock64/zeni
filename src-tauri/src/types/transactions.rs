use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{AccountKind, Cents, SetBy};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TransactionSort {
    Date,
    Amount,
    Description,
    AccountName,
    AccountKind,
    Owner,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SortDirection {
    Asc,
    Desc,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum TransactionFlow {
    Out,
    In,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransactionQuery {
    /// Inclusive "YYYY-MM-DD".
    pub from: Option<String>,
    /// Inclusive "YYYY-MM-DD".
    pub to: Option<String>,
    /// Case-insensitive substring of nickname, description, memo or note; trimmed, empty means none, at most 200 chars.
    pub search: Option<String>,
    /// Only rows whose effective category is this one.
    #[serde(default)]
    #[ts(optional, type = "number")]
    pub category_id: Option<i64>,
    /// `true`: only rows with no effective category. Not together with `category_id`.
    #[serde(default)]
    #[ts(optional)]
    pub uncategorized: Option<bool>,
    /// Only rows of this account.
    #[serde(default)]
    #[ts(optional, type = "number")]
    pub account_id: Option<i64>,
    /// Only rows of accounts of this type.
    #[serde(default)]
    #[ts(optional)]
    pub account_kind: Option<AccountKind>,
    /// Only rows of accounts with this owner; empty means no owner.
    #[serde(default)]
    #[ts(optional)]
    pub owner: Option<String>,
    /// Only money out or only money in; zero-amount rows are neither.
    #[serde(default)]
    #[ts(optional)]
    pub flow: Option<TransactionFlow>,
    /// Part of the amount written as dollars and cents, sign ignored.
    #[serde(default)]
    #[ts(optional)]
    pub amount: Option<String>,
    /// Case-insensitive substring of the raw description or the nickname.
    #[serde(default)]
    #[ts(optional)]
    pub description: Option<String>,
    pub sort: TransactionSort,
    pub direction: SortDirection,
    /// 0-based.
    pub page: u32,
    /// 1..=200.
    pub page_size: u32,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Transaction {
    #[ts(type = "number")]
    pub id: i64,
    #[ts(type = "number")]
    pub import_id: i64,
    #[ts(type = "number")]
    pub account_id: i64,
    pub account_name: String,
    /// "YYYY-MM-DD".
    pub posted_date: String,
    /// Negative means money out.
    #[ts(type = "number")]
    pub amount_cents: Cents,
    /// The raw description.
    pub description: String,
    pub memo: Option<String>,
    pub transaction_type: Option<String>,
    #[ts(type = "number | null")]
    pub running_balance_cents: Option<Cents>,
    /// The winning rule's nickname name; `None` when unmapped.
    pub nickname: Option<String>,
    /// The effective category; `None` when uncategorized.
    #[ts(type = "number | null")]
    pub category_id: Option<i64>,
    /// The effective category's name.
    pub category: Option<String>,
    pub set_by: Option<SetBy>,
    /// Set by the user or a nickname, or a model answer marked reviewed.
    pub reviewed: bool,
    pub note: Option<String>,
    /// The other account's name when the row is a linked transfer.
    pub linked_account: Option<String>,
    /// How many lines the row is split into; 0 when unsplit.
    pub line_count: u32,
    /// How many files are attached.
    pub attachment_count: u32,
    /// Bank amount's size minus the lines' sum; positive when short, negative when over, 0 when unsplit.
    #[ts(type = "number")]
    pub discrepancy_cents: Cents,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransactionPage {
    pub rows: Vec<Transaction>,
    pub total: u32,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transaction_types_match_contract_json() {
        let query: TransactionQuery = serde_json::from_value(serde_json::json!({
            "from": "2026-10-01",
            "to": null,
            "search": "coffee",
            "accountId": 3,
            "accountKind": "savings",
            "owner": "",
            "sort": "amount",
            "direction": "asc",
            "page": 2,
            "pageSize": 50
        }))
        .unwrap();
        assert_eq!(query.from.as_deref(), Some("2026-10-01"));
        assert_eq!(query.to, None);
        assert_eq!(query.search.as_deref(), Some("coffee"));
        assert_eq!(query.sort, TransactionSort::Amount);
        assert_eq!(query.account_id, Some(3));
        assert_eq!(query.account_kind, Some(AccountKind::Savings));
        assert_eq!(query.owner.as_deref(), Some(""));
        assert_eq!(query.direction, SortDirection::Asc);
        assert_eq!((query.page, query.page_size), (2, 50));
        for (text, sort) in [
            ("date", TransactionSort::Date),
            ("description", TransactionSort::Description),
            ("accountName", TransactionSort::AccountName),
            ("accountKind", TransactionSort::AccountKind),
            ("owner", TransactionSort::Owner),
        ] {
            assert_eq!(
                serde_json::from_value::<TransactionSort>(text.into()).unwrap(),
                sort
            );
        }
        assert_eq!(
            serde_json::from_value::<SortDirection>("desc".into()).unwrap(),
            SortDirection::Desc
        );

        assert_eq!(
            serde_json::to_value(TransactionPage {
                rows: vec![Transaction {
                    id: 5,
                    import_id: 2,
                    account_id: 3,
                    account_name: "Joint".into(),
                    posted_date: "2026-10-03".into(),
                    amount_cents: Cents::new(-1299),
                    description: "CORNER COFFEE".into(),
                    memo: None,
                    transaction_type: Some("DEBIT".into()),
                    running_balance_cents: None,
                    nickname: Some("Coffee".into()),
                    category_id: None,
                    category: None,
                    set_by: None,
                    reviewed: false,
                    note: None,
                    linked_account: Some("Savings".into()),
                    line_count: 2,
                    attachment_count: 3,
                    discrepancy_cents: Cents::new(-150),
                }],
                total: 57,
            })
            .unwrap(),
            serde_json::json!({
                "rows": [{
                    "id": 5,
                    "importId": 2,
                    "accountId": 3,
                    "accountName": "Joint",
                    "postedDate": "2026-10-03",
                    "amountCents": -1299,
                    "description": "CORNER COFFEE",
                    "memo": null,
                    "transactionType": "DEBIT",
                    "runningBalanceCents": null,
                    "nickname": "Coffee",
                    "categoryId": null,
                    "category": null,
                    "setBy": null,
                    "reviewed": false,
                    "note": null,
                    "linkedAccount": "Savings",
                    "lineCount": 2,
                    "attachmentCount": 3,
                    "discrepancyCents": -150
                }],
                "total": 57
            })
        );
    }
}
