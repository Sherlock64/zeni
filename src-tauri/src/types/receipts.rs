use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ReadReceiptPageRequest {
    /// One picture, base64 without a data-URL prefix.
    pub image: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ReceiptLine {
    pub name: String,
    #[ts(type = "number")]
    pub amount_cents: i64,
    /// Sales tax, Tip or Discount; `None` for an item, which takes the row's category.
    #[ts(type = "number | null")]
    pub category_id: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ReceiptPage {
    pub lines: Vec<ReceiptLine>,
    pub adds_up: bool,
}
