use std::path::PathBuf;

use serde::Serialize;
use sqlx::SqlitePool;
use ts_rs::TS;

use super::{BackupState, Jobs, PendingImport, Session};
use crate::clock::Clock;

pub struct AppState {
    pub db: std::sync::RwLock<Result<Database, String>>,
    pub session: std::sync::Mutex<Option<Session>>,
    pub pending_import: std::sync::Mutex<Option<PendingImport>>,
    pub backup: BackupState,
    pub jobs: Jobs,
    pub clock: Box<dyn Clock>,
}

pub struct Database {
    pub pool: SqlitePool,
    pub path: PathBuf,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub db_path: String,
    pub migrations_applied: u32,
}
