use chrono::NaiveDateTime;

use crate::types::SystemClock;

pub trait Clock: Send + Sync {
    fn now(&self) -> NaiveDateTime;

    fn today(&self) -> String {
        self.now().format("%Y-%m-%d").to_string()
    }
}

impl Clock for SystemClock {
    fn now(&self) -> NaiveDateTime {
        chrono::Local::now().naive_local()
    }
}
