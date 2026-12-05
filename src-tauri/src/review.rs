//! Review of model answers: groups by category, the unreviewed count and marking reviewed.

use crate::types::{
    AccountScope, AppError, AppState, LedgerFilter, LedgerOrder, MarkReviewedRequest, ReviewGroup,
    SetByFilter,
};
use crate::{ledger, security};

/// Unreviewed model answers in the checking account, as `transactions::list` scopes.
fn unreviewed() -> LedgerFilter {
    LedgerFilter {
        set_by: Some(SetByFilter::Model),
        reviewed: Some(false),
        ..LedgerFilter::default()
    }
}

/// Unreviewed model answers by category sort order, rows newest first.
pub async fn groups(state: &AppState) -> Result<Vec<ReviewGroup>, AppError> {
    let mut conn = security::pool(state)?.acquire().await?;
    let rows = ledger::rows(
        &mut conn,
        &unreviewed(),
        LedgerOrder::CategoryNewestFirst,
        None,
    )
    .await?;
    let mut groups: Vec<ReviewGroup> = Vec::new();
    for row in rows {
        let row = row.transaction;
        // A model answer always names an existing category, so both are present.
        let category_id = row.category_id.unwrap_or_default();
        match groups.last_mut() {
            Some(group) if group.category_id == category_id => group.rows.push(row),
            _ => groups.push(ReviewGroup {
                category_id,
                category: row.category.clone().unwrap_or_default(),
                rows: vec![row],
            }),
        }
    }
    Ok(groups)
}

pub async fn unreviewed_count(state: &AppState) -> Result<u32, AppError> {
    let mut conn = security::pool(state)?.acquire().await?;
    ledger::count(&mut conn, &unreviewed()).await
}

/// Marks the rows that are still effectively set by the model as reviewed.
pub async fn mark_reviewed(state: &AppState, request: MarkReviewedRequest) -> Result<(), AppError> {
    let mut conn = security::pool(state)?.acquire().await?;
    if request.transaction_ids.is_empty() {
        return Ok(());
    }
    let account = ledger::account_scope(&mut conn, AccountScope::All).await?;
    // One JSON array bind, so any number of ids fits under SQLite's parameter limit.
    let ids = serde_json::to_string(&request.transaction_ids)?;
    sqlx::query(
        "UPDATE transaction_categories SET model_reviewed = 1, updated_at = CURRENT_TIMESTAMP \
         WHERE raw_transaction_id IN (SELECT value FROM json_each(?)) \
         AND raw_transaction_id IN (SELECT r.id FROM raw_transactions r \
             JOIN effective_categories e ON e.raw_transaction_id = r.id \
             WHERE r.account_id = ? AND e.set_by = 'model')",
    )
    .bind(ids)
    .bind(account)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::security;
    use crate::testkit::{TestDb, run};
    use crate::types::Cents;
    use crate::types::SetBy;

    /// The kit's database, with this module's helpers.
    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    /// Rows 1-6 in the first account; the second account is empty.
    /// Model answers: 1 and 3 Dining out (5), 2 Groceries (4), 4 reviewed.
    /// Row 5 is set by the user and row 6 by a nickname, both over a model answer.
    fn fixture(name: &str) -> Fixture {
        let f = Fixture(TestDb::new(name));
        f.account("Other");
        for (account, date, amount, description) in [
            (1, "2026-10-01", -450, "Cafe"),
            (1, "2026-10-02", -1299, "Market"),
            (1, "2026-10-03", -800, "Diner"),
            (1, "2026-10-03", -900, "Bistro"),
            (1, "2026-10-04", -100, "Shop"),
            (1, "2026-10-05", -200000, "Rent"),
        ] {
            f.row()
                .account(account)
                .date(date)
                .amount(Cents::new(amount))
                .desc(description)
                .original("x")
                .insert();
        }
        f.exec(
            "INSERT INTO nicknames (id, name, enabled, default_category_id) VALUES (1, 'Rent Co', 1, 1);
             INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern)
             VALUES (1, 1, 'exact', 'description', 'Rent');
             INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (6, 1);
             INSERT INTO transaction_categories
             (raw_transaction_id, user_category_id, model_category_id, model_reviewed) VALUES
             (1, NULL, 5, 0), (2, NULL, 4, 0), (3, NULL, 5, 0), (4, NULL, 5, 1),
             (5, 4, 1, 0), (6, NULL, 5, 0);",
        );
        f
    }

    fn reviewed_flags(f: &Fixture) -> Vec<(i64, i64)> {
        let pool = &security::pool(&f.state).unwrap();
        run(sqlx::query_as(
            "SELECT raw_transaction_id, model_reviewed FROM transaction_categories ORDER BY 1",
        )
        .fetch_all(pool))
        .unwrap()
    }

    #[test]
    fn groups_unreviewed_model_rows_by_category_order_newest_first() {
        let f = fixture("groups");
        let groups = run(groups(&f.state)).unwrap();
        let got: Vec<_> = groups
            .iter()
            .map(|g| {
                let ids: Vec<i64> = g.rows.iter().map(|r| r.id).collect();
                (g.category_id, g.category.as_str(), ids)
            })
            .collect();
        assert_eq!(
            got,
            [(4, "Groceries", vec![2]), (5, "Dining out", vec![3, 1])]
        );
        let row = &groups[1].rows[0];
        assert_eq!(
            (
                row.posted_date.as_str(),
                row.amount_cents,
                row.description.as_str(),
                row.category_id,
                row.category.as_deref(),
                row.set_by,
                row.reviewed,
            ),
            (
                "2026-10-03",
                Cents::new(-800),
                "Diner",
                Some(5),
                Some("Dining out"),
                Some(SetBy::Model),
                false
            )
        );
        assert_eq!(run(unreviewed_count(&f.state)).unwrap(), 3);
    }

    #[test]
    fn marks_only_listed_rows_still_set_by_the_model() {
        let f = fixture("mark");
        let request = MarkReviewedRequest {
            transaction_ids: vec![1, 5, 6, 7, 999],
        };
        run(mark_reviewed(&f.state, request)).unwrap();
        assert_eq!(
            reviewed_flags(&f),
            [(1, 1), (2, 0), (3, 0), (4, 1), (5, 0), (6, 0)]
        );
        assert_eq!(run(unreviewed_count(&f.state)).unwrap(), 2);
        let ids: Vec<i64> = run(groups(&f.state))
            .unwrap()
            .iter()
            .flat_map(|g| g.rows.iter().map(|r| r.id))
            .collect();
        assert_eq!(ids, [2, 3]);
    }

    #[test]
    fn reads_and_marks_every_account() {
        let f = fixture("accounts");
        f.row()
            .id(7)
            .account(2)
            .date("2026-10-06")
            .amount(Cents::new(-1))
            .desc("Elsewhere")
            .original("x")
            .insert();
        f.exec(
            "INSERT INTO transaction_categories (raw_transaction_id, model_category_id, model_reviewed) \
             VALUES (7, 5, 0)",
        );
        assert_eq!(run(unreviewed_count(&f.state)).unwrap(), 4);
        let ids: Vec<i64> = run(groups(&f.state))
            .unwrap()
            .iter()
            .flat_map(|g| g.rows.iter().map(|r| r.id))
            .collect();
        assert_eq!(ids, [2, 7, 3, 1]);
        let request = MarkReviewedRequest {
            transaction_ids: vec![1, 7],
        };
        run(mark_reviewed(&f.state, request)).unwrap();
        assert_eq!(run(unreviewed_count(&f.state)).unwrap(), 2);
    }

    #[test]
    fn empty_when_nothing_to_review() {
        let f = Fixture(TestDb::new("empty"));
        assert!(run(groups(&f.state)).unwrap().is_empty());
        assert_eq!(run(unreviewed_count(&f.state)).unwrap(), 0);
        let request = MarkReviewedRequest {
            transaction_ids: vec![],
        };
        run(mark_reviewed(&f.state, request)).unwrap();
    }

    #[test]
    fn uncategorized_rows_are_not_reviewed() {
        let f = fixture("uncategorized");
        f.row()
            .date("2026-10-07")
            .desc("Plain")
            .original("x")
            .insert();
        assert_eq!(run(unreviewed_count(&f.state)).unwrap(), 3);
    }
}
