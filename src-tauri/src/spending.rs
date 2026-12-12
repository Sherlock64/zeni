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

#[cfg(test)]
mod line_tests {
    use super::*;
    use crate::testkit::{TestDb, proptest_config, run};
    use crate::types::{LineInput, NewCategory, SaveTransactionLinesRequest};
    use crate::{categories, lines};
    use proptest::prelude::*;

    fn split(db: &TestDb, id: i64, parts: &[(&str, &str, Option<i64>)]) {
        let lines = parts
            .iter()
            .map(|&(name, amount, category_id)| LineInput {
                name: name.into(),
                amount: amount.into(),
                category_id,
            })
            .collect();
        run(lines::save(
            &db.state,
            SaveTransactionLinesRequest {
                transaction_id: id,
                lines,
            },
        ))
        .unwrap();
    }

    fn categorize(db: &TestDb, id: i64, category_id: i64) {
        run(sqlx::query(
            "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) VALUES (?, ?)",
        )
        .bind(id)
        .bind(category_id)
        .execute(&db.pool()))
        .unwrap();
    }

    fn october(db: &TestDb) -> SpendingSummary {
        let query = SpendingQuery {
            from: "2026-10-01".into(),
            to: "2026-10-31".into(),
        };
        run(summary(&db.state, query)).unwrap()
    }

    fn values(summary: &SpendingSummary, name: &str) -> (CategoryKind, u32, i64, i64) {
        let found = summary
            .categories
            .iter()
            .find(|c| c.name == name)
            .unwrap_or_else(|| panic!("{name} missing from {summary:?}"));
        (
            found.kind,
            found.count,
            found.spending_cents.get(),
            found.income_cents.get(),
        )
    }

    fn spend(db: &TestDb, cents: i64, category: &str) -> i64 {
        let id = db
            .row()
            .date("2026-10-10")
            .amount(Cents::new(cents))
            .insert();
        categorize(db, id, db.category_id(category));
        id
    }

    #[test]
    fn spending_counts_lines_in_their_categories_plus_discrepancy() {
        let db = TestDb::new("spend-lines");
        spend(&db, -5000, "Groceries");
        let id = spend(&db, -10_000, "Groceries");
        let (groceries, shopping) = (db.category_id("Groceries"), db.category_id("Shopping"));
        split(
            &db,
            id,
            &[
                ("Soap", "30.00", Some(shopping)),
                ("Milk", "20.00", Some(groceries)),
            ],
        );

        let summary = october(&db);
        assert_eq!(
            values(&summary, "Groceries"),
            (CategoryKind::Spending, 2, 7000 + 5000, 0)
        );
        assert_eq!(
            values(&summary, "Shopping"),
            (CategoryKind::Spending, 1, 3000, 0)
        );
        assert_eq!(summary.uncategorized_count, 0);
    }

    #[test]
    fn a_line_without_a_category_counts_as_uncategorized() {
        let db = TestDb::new("spend-lines-uncategorized");
        let id = spend(&db, -10_000, "Groceries");
        split(&db, id, &[("Mystery", "40.00", None)]);

        let summary = october(&db);
        assert_eq!(
            values(&summary, "Groceries"),
            (CategoryKind::Spending, 1, 6000, 0)
        );
        assert_eq!(
            (summary.uncategorized_count, summary.uncategorized_cents),
            (1, Cents::new(-4000))
        );
    }

    #[test]
    fn an_unsplit_row_counts_as_before() {
        let db = TestDb::new("spend-unsplit");
        spend(&db, -5000, "Groceries");
        let paycheck = spend(&db, 300_000, "Paycheck");
        let id = spend(&db, -7000, "Shopping");
        let before = format!("{:?}", october(&db));

        split(&db, id, &[("Part", "10.00", None)]);
        assert_ne!(format!("{:?}", october(&db)), before);
        split(&db, id, &[]);
        assert_eq!(format!("{:?}", october(&db)), before);

        let summary = october(&db);
        assert_eq!(
            values(&summary, "Groceries"),
            (CategoryKind::Spending, 1, 5000, 0)
        );
        assert_eq!(
            values(&summary, "Paycheck"),
            (CategoryKind::Income, 1, 0, 300_000)
        );
        let _ = paycheck;
    }

    #[test]
    fn a_discount_line_reduces_spending_in_its_category() {
        let db = TestDb::new("spend-discount");
        let id = spend(&db, -10_000, "Groceries");
        let discount = run(categories::add(
            &db.state,
            NewCategory {
                name: "Discount".into(),
                description: String::new(),
                kind: CategoryKind::Spending,
            },
        ))
        .unwrap()
        .id;
        let groceries = db.category_id("Groceries");
        split(
            &db,
            id,
            &[
                ("Food", "110.00", Some(groceries)),
                ("Coupon", "-10.00", Some(discount)),
            ],
        );

        let summary = october(&db);
        assert_eq!(
            values(&summary, "Groceries"),
            (CategoryKind::Spending, 1, 11_000, 0)
        );
        assert_eq!(
            values(&summary, "Discount"),
            (CategoryKind::Spending, 1, -1000, 0)
        );
    }

    proptest! {
        #![proptest_config(proptest_config(24))]

        #[test]
        fn split_rows_always_total_their_bank_amount(
            bank in prop_oneof![-1_000_000i64..=-1, 1i64..=1_000_000],
            row_category in 0usize..3,
            parts in prop::collection::vec((-2_000_000i64..=2_000_000, 0usize..3), 1..6),
        ) {
            let db = TestDb::new("spend-property");
            let choices = [
                None,
                Some(db.category_id("Groceries")),
                Some(db.category_id("Paycheck")),
            ];
            let id = db.row().date("2026-10-10").amount(Cents::new(bank)).insert();
            if let Some(category) = choices[row_category] {
                categorize(&db, id, category);
            }
            let texts: Vec<String> = parts.iter().map(|(cents, _)| Cents::new(*cents).to_string()).collect();
            let inputs: Vec<(&str, &str, Option<i64>)> = texts
                .iter()
                .zip(&parts)
                .map(|(text, (_, choice))| ("Part", text.as_str(), choices[*choice]))
                .collect();
            split(&db, id, &inputs);

            let summary = october(&db);
            let total: i64 = summary.categories.iter().map(|c| c.income_cents.get() - c.spending_cents.get()).sum::<i64>()
                + summary.uncategorized_cents.get();
            prop_assert_eq!(total, bank);
        }
    }
}
