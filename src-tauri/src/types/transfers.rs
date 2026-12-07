use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Cents;

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, sqlx::Type, Serialize, Deserialize, TS,
)]
#[sqlx(rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum LinkStatus {
    Suggested,
    Linked,
    Unlinked,
    Dismissed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TransferPair {
    pub outflow_id: i64,
    pub inflow_id: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct TransferLink {
    pub pair: TransferPair,
    pub status: LinkStatus,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransferRow {
    pub id: i64,
    pub account_id: i64,
    pub posted_date: String,
    pub amount: Cents,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct TransferPlan {
    pub link: Vec<TransferPair>,
    pub suggest: Vec<TransferPair>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransferSettings {
    /// Link a row whose only candidate is clearly the other side; off saves every pair as a suggestion.
    pub auto_link: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransferScan {
    /// The first scan has finished, so nothing was started.
    pub finished: bool,
}

#[derive(Debug, Clone, Copy, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ListTransferLinksRequest {
    pub status: LinkStatus,
    /// 0-based.
    pub page: u32,
    /// 25, 50 or 100.
    pub page_size: u32,
}

#[derive(Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransferSide {
    pub account_name: String,
    /// "YYYY-MM-DD".
    pub posted_date: String,
    /// The nickname, else the raw description.
    pub description: String,
}

#[derive(Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransferLinkRow {
    #[ts(type = "number")]
    pub id: i64,
    /// Positive.
    #[ts(type = "number")]
    pub amount_cents: Cents,
    pub from: TransferSide,
    pub to: TransferSide,
}

#[derive(Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransferCounts {
    pub suggested: u32,
    pub linked: u32,
    pub unlinked: u32,
    pub dismissed: u32,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransferLinkList {
    pub rows: Vec<TransferLinkRow>,
    /// Pairs with the requested status.
    pub total: u32,
    pub counts: TransferCounts,
}

#[derive(Debug, Clone, Copy, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TransferLinkRequest {
    #[ts(type = "number")]
    pub id: i64,
}

#[derive(Debug, Clone, Copy, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LinkTransferRowsRequest {
    #[ts(type = "number")]
    pub outflow_id: i64,
    #[ts(type = "number")]
    pub inflow_id: i64,
}
