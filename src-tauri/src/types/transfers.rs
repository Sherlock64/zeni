use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::Cents;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, sqlx::Type)]
#[sqlx(rename_all = "lowercase")]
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
