use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{CategoryKind, Cents, Ollama, Transaction};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CategorizeScope {
    /// Rows with no effective category.
    Uncategorized,
    /// Rows not set by the user or a nickname.
    NotUserSet,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct StartCategorizeRequest {
    pub scope: CategorizeScope,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunTarget {
    Uncategorized,
    NotUserSet,
    Import(i64),
}

#[derive(Debug, sqlx::FromRow)]
pub struct PromptRow {
    pub id: i64,
    pub nickname: Option<String>,
    pub description: String,
    pub memo: Option<String>,
    pub amount_cents: Cents,
    pub bank_category: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum CategorizeStep {
    Save(i64),
    Retry,
    Couldnt,
    Stop(String),
}

#[derive(Debug, sqlx::FromRow)]
pub struct PromptCategory {
    pub id: i64,
    pub name: String,
    pub kind: CategoryKind,
    pub description: String,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ReviewGroup {
    #[ts(type = "number")]
    pub category_id: i64,
    pub category: String,
    /// Newest first.
    pub rows: Vec<Transaction>,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MarkReviewedRequest {
    #[ts(type = "number[]")]
    pub transaction_ids: Vec<i64>,
}

pub struct OllamaCategorizer<C = Ollama> {
    pub ollama: C,
    pub model: String,
    pub build_id: Option<i64>,
}
