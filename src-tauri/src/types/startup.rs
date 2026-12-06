use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// What startup is waiting on. `Ready` lets the security gate run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export)]
pub enum StartupStatus {
    Ready,
    /// The pre-update backup failed, so nothing was migrated.
    BackupFailed {
        reason: String,
    },
    /// The data was written by a newer Zeni; `version` is its last run version when known.
    NewerData {
        version: Option<String>,
    },
}

#[derive(Debug)]
pub enum StartupProblem {
    Blocked(StartupStatus),
    Failed(String),
}

#[derive(Default)]
pub struct Startup(pub std::sync::Mutex<Option<StartupStatus>>);

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ContinueStartupRequest {
    pub without_backup: bool,
}
