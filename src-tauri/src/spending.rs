use crate::transactions::validate_range;
use crate::types::{
    AppError, AppState, CategoryKind, CategorySpending, Cents, LedgerFilter, LedgerGroup,
    SpendingQuery, SpendingSummary,
};
use crate::{ledger, security};

pub async fn summary(state: &AppState, query: SpendingQuery) -> Result<SpendingSummary, AppError> {
    validate_range(Some(&query.from), Some(&query.to))?;
    let mut conn = security::pool(state)?.acquire().await?;
    let filter = LedgerFilter {
        from: Some(query.from),
        to: Some(query.to),
        ..LedgerFilter::default()
    };
    let totals = ledger::totals(&mut conn, &filter, LedgerGroup::Category).await?;
    let mut summary = SpendingSummary {
        categories: Vec::new(),
        uncategorized_count: 0,
        uncategorized_cents: Cents::default(),
    };
    let too_large = || AppError::Database("The spending totals are too large.".into());
    for row in totals {
        let (count, total) = (row.count, row.total);
        let (Some(category_id), Some(name), Some(kind)) = (row.category_id, row.name, row.kind)
        else {
            summary.uncategorized_count = count;
            summary.uncategorized_cents = total;
            continue;
        };
        summary.categories.push(CategorySpending {
            category_id,
            name,
            kind,
            count,
            spending_cents: if kind == CategoryKind::Spending {
                total.checked_neg().ok_or_else(too_large)?
            } else {
                Cents::default()
            },
            income_cents: if kind == CategoryKind::Income {
                total
            } else {
                Cents::default()
            },
        });
    }
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{TestDb, run};

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    const ROWS: [(i64, &str, i64, Option<&str>); 9] = [
        (1, "2026-10-01", -5000, Some("Groceries")),
        (1, "2026-10-02", 1000, Some("Groceries")),
        (1, "2026-10-03", 300000, Some("Paycheck")),
        (1, "2026-10-04", -20000, Some("Paycheck")),
        (1, "2026-10-05", -50000, Some("Savings transfer")),
        (1, "2026-10-06", -700, None),
        (1, "2026-10-07", -300, None),
        (1, "2026-09-30", -8888, Some("Groceries")),
        (1, "2026-11-01", -9999, Some("Groceries")),
    ];

    fn fixture(name: &str) -> Fixture {
        let f = Fixture(TestDb::new(name));
        f.account("Checking");
        for (account, date, amount, category) in ROWS {
            let id = f
                .row()
                .account(account)
                .date(date)
                .amount(Cents::new(amount))
                .insert();
            if let Some(category) = category {
                run(sqlx::query(
                    "INSERT INTO transaction_categories (raw_transaction_id, user_category_id)
                     SELECT ?, id FROM categories WHERE name = ?",
                )
                .bind(id)
                .bind(category)
                .execute(&f.pool()))
                .unwrap();
            }
        }
        f
    }

    fn october(f: &Fixture) -> SpendingSummary {
        run(summary(&f.state, range("2026-10-01", "2026-10-31"))).unwrap()
    }

    fn range(from: &str, to: &str) -> SpendingQuery {
        SpendingQuery {
            from: from.into(),
            to: to.into(),
        }
    }

    fn category<'a>(summary: &'a SpendingSummary, name: &str) -> &'a CategorySpending {
        summary
            .categories
            .iter()
            .find(|c| c.name == name)
            .expect("category present")
    }

    #[test]
    fn a_refund_reduces_spending() {
        let f = fixture("refund");
        let groceries = category(&october(&f), "Groceries").values();
        assert_eq!(groceries, (CategoryKind::Spending, 2, 4000, 0));
    }

    #[test]
    fn income_is_the_sum_of_income_rows() {
        let f = fixture("income");
        let paycheck = category(&october(&f), "Paycheck").values();
        assert_eq!(paycheck, (CategoryKind::Income, 2, 0, 280000));
    }

    #[test]
    fn transfers_count_in_neither() {
        let f = fixture("transfer");
        let transfer = category(&october(&f), "Savings transfer").values();
        assert_eq!(transfer, (CategoryKind::Transfer, 1, 0, 0));
    }

    #[test]
    fn uncategorized_rows_get_their_own_count_and_sum() {
        let f = fixture("uncategorized");
        let october = october(&f);
        assert_eq!(
            (october.uncategorized_count, october.uncategorized_cents),
            (2, Cents::new(-1000))
        );
        let names: Vec<&str> = october.categories.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["Groceries", "Paycheck", "Savings transfer"]);
    }

    #[test]
    fn rejects_bad_ranges_with_the_list_messages() {
        let f = fixture("invalid");
        match run(summary(&f.state, range("2026-10-31", "2026-10-01"))) {
            Err(AppError::Validation(message)) => assert_eq!(message, "from must not be after to"),
            other => panic!("expected a validation error, got {other:?}"),
        }
    }

    impl CategorySpending {
        fn values(&self) -> (CategoryKind, u32, i64, i64) {
            (
                self.kind,
                self.count,
                self.spending_cents.get(),
                self.income_cents.get(),
            )
        }
    }

    #[test]
    fn a_linked_row_counts_as_a_transfer_whatever_its_stored_category() {
        let f = fixture("linked");
        f.account("Savings");
        let out = f
            .row()
            .account(1)
            .date("2026-10-10")
            .amount(Cents::new(-9000))
            .insert();
        let inflow = f
            .row()
            .account(2)
            .date("2026-10-10")
            .amount(Cents::new(9000))
            .insert();
        for id in [out, inflow] {
            run(sqlx::query(
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id)
                 SELECT ?, id FROM categories WHERE name = ?",
            )
            .bind(id)
            .bind(if id == out { "Groceries" } else { "Paycheck" })
            .execute(&f.pool()))
            .unwrap();
        }
        f.link(out, inflow);
        let after = october(&f);
        let transfer = category(&after, "Account transfer").values();
        assert_eq!(transfer, (CategoryKind::Transfer, 2, 0, 0));
        assert_eq!(
            category(&after, "Groceries").values(),
            (CategoryKind::Spending, 2, 4000, 0)
        );
        assert_eq!(
            category(&after, "Paycheck").values(),
            (CategoryKind::Income, 2, 0, 280000)
        );
    }
}
