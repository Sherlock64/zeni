use serde::{Deserialize, Serialize};
use ts_rs::TS;

// Secret-holding types below (account/routing numbers) deliberately don't derive Debug.

/// Account type.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, sqlx::Type)]
#[serde(rename_all = "camelCase")]
#[sqlx(rename_all = "lowercase")]
#[ts(export)]
pub enum AccountKind {
    Checking,
    Savings,
}

#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewAccount {
    pub name: String,
    pub kind: AccountKind,
    /// Blank means no owner.
    pub owner: String,
    pub bank_name: String,
    pub account_number: String,
    pub routing_number: String,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Account {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub kind: AccountKind,
    /// Empty when the account has no owner.
    pub owner: String,
    pub bank_name: String,
}

/// The editable fields of an account; its numbers can't be edited.
#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UpdateAccountRequest {
    #[ts(type = "number")]
    pub account_id: i64,
    pub name: String,
    pub kind: AccountKind,
    pub owner: String,
    pub bank_name: String,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RevealAccountNumbersRequest {
    #[ts(type = "number")]
    pub account_id: i64,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeleteAccountRequest {
    #[ts(type = "number")]
    pub account_id: i64,
}

/// What deleting an account would remove.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AccountDeleteCounts {
    pub import_count: u32,
    pub transaction_count: u32,
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AccountNumbers {
    pub account_number: String,
    pub routing_number: String,
}
