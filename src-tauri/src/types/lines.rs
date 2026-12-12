use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Cents;

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LineInput {
    /// Trimmed, 1 to 100 characters.
    pub name: String,
    /// Dollars and cents as typed, in the transaction's direction; negative is a discount.
    pub amount: String,
    #[ts(type = "number | null")]
    pub category_id: Option<i64>,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SaveTransactionLinesRequest {
    #[ts(type = "number")]
    pub transaction_id: i64,
    /// The whole set, in order; empty makes the row unsplit. At most 200.
    pub lines: Vec<LineInput>,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ListTransactionLinesRequest {
    #[ts(type = "number")]
    pub transaction_id: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransactionLine {
    pub name: String,
    /// In the transaction's direction.
    #[ts(type = "number")]
    pub amount_cents: Cents,
    #[ts(type = "number | null")]
    pub category_id: Option<i64>,
}
