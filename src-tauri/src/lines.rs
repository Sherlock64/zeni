use crate::money::parse_amount;
use crate::types::{
    AmountError, AmountStyle, AppError, AppState, Cents, ListTransactionLinesRequest,
    SaveTransactionLinesRequest, TransactionLine,
};
use crate::{ledger, overlay, security};

const MAX_LINES: usize = 200;
const MAX_LINE_CENTS: u64 = 1_000_000_000_000_000;

async fn amount_of(conn: &mut sqlx::SqliteConnection, id: i64) -> Result<Cents, AppError> {
    sqlx::query_scalar("SELECT amount_cents FROM raw_transactions WHERE id = ?")
        .bind(id)
        .fetch_optional(conn)
        .await?
        .ok_or_else(|| AppError::NotFound("That transaction no longer exists.".into()))
}

pub async fn save(state: &AppState, request: SaveTransactionLinesRequest) -> Result<(), AppError> {
    if request.lines.len() > MAX_LINES {
        return Err(AppError::Validation(format!(
            "A transaction can have at most {MAX_LINES} lines."
        )));
    }
    let mut tx = security::pool(state)?.begin_with("BEGIN IMMEDIATE").await?;
    let amount = amount_of(&mut tx, request.transaction_id).await?;
    if !request.lines.is_empty() && amount.get() == 0 {
        return Err(AppError::Validation(
            "A transaction of $0.00 can't be split.".into(),
        ));
    }
    if !request.lines.is_empty() {
        let linked: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM transfer_links WHERE status = 'linked' \
             AND ?1 IN (outflow_id, inflow_id))",
        )
        .bind(request.transaction_id)
        .fetch_one(&mut *tx)
        .await?;
        if linked {
            return Err(AppError::Validation(
                "This transaction is part of a linked transfer; unlink it first.".into(),
            ));
        }
        sqlx::query(
            "UPDATE transfer_links SET status = 'dismissed', updated_at = CURRENT_TIMESTAMP \
             WHERE status = 'suggested' AND ?1 IN (outflow_id, inflow_id)",
        )
        .bind(request.transaction_id)
        .execute(&mut *tx)
        .await?;
    }
    let mut parsed = Vec::with_capacity(request.lines.len());
    for (index, line) in request.lines.iter().enumerate() {
        let number = index + 1;
        let name = line.name.trim();
        if name.is_empty() || name.chars().count() > 100 {
            return Err(AppError::Validation(format!(
                "Line {number}: the name must be 1 to 100 characters."
            )));
        }
        let cents = parse_amount(line.amount.trim(), AmountStyle::Csv).map_err(|e| {
            AppError::Validation(match e {
                AmountError::NotAnAmount => format!("Line {number}: that isn't an amount."),
                AmountError::NotWholeCents => {
                    format!("Line {number}: the amount must be in whole cents.")
                }
            })
        })?;
        if cents.get().unsigned_abs() > MAX_LINE_CENTS {
            return Err(AppError::Validation(format!(
                "Line {number}: that amount is too large."
            )));
        }
        overlay::check_category(&mut tx, line.category_id).await?;
        parsed.push((name, cents, line.category_id));
    }
    sqlx::query("DELETE FROM transaction_lines WHERE raw_transaction_id = ?")
        .bind(request.transaction_id)
        .execute(&mut *tx)
        .await?;
    for (position, (name, cents, category_id)) in parsed.into_iter().enumerate() {
        sqlx::query(
            "INSERT INTO transaction_lines \
             (raw_transaction_id, position, name, amount_cents, category_id) \
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(request.transaction_id)
        .bind(position as i64)
        .bind(name)
        .bind(cents.get())
        .bind(category_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn list(
    state: &AppState,
    request: ListTransactionLinesRequest,
) -> Result<Vec<TransactionLine>, AppError> {
    let mut conn = security::pool(state)?.acquire().await?;
    amount_of(&mut conn, request.transaction_id).await?;
    ledger::lines(&mut conn, request.transaction_id).await
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{TestDb, missing_db, proptest_config, run};
    use crate::types::{
        Cents, LedgerFilter, LedgerOrder, LineInput, LinkStatus, SetTransactionCategoryRequest,
        Transaction, TransferPair,
    };
    use crate::{ledger, overlay, transfers};
    use proptest::prelude::*;

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    fn fixture(name: &str) -> Fixture {
        let f = Fixture(TestDb::new(name));
        f.account("Savings");
        f
    }

    fn input(name: &str, amount: &str, category_id: Option<i64>) -> LineInput {
        LineInput {
            name: name.into(),
            amount: amount.into(),
            category_id,
        }
    }

    fn validation(result: Result<(), AppError>) -> String {
        match result {
            Err(AppError::Validation(message)) => message,
            other => panic!("expected Validation, got {other:?}"),
        }
    }

    fn not_found(result: Result<(), AppError>) {
        assert!(matches!(result, Err(AppError::NotFound(_))), "{result:?}");
    }

    impl Fixture {
        fn purchase(&self, cents: i64) -> i64 {
            self.row().amount(Cents::new(cents)).insert()
        }
        fn save(&self, transaction_id: i64, lines: Vec<LineInput>) -> Result<(), AppError> {
            run(save(
                &self.state,
                SaveTransactionLinesRequest {
                    transaction_id,
                    lines,
                },
            ))
        }
        fn lines(&self, transaction_id: i64) -> Vec<(String, i64, Option<i64>)> {
            run(list(
                &self.state,
                ListTransactionLinesRequest { transaction_id },
            ))
            .unwrap()
            .into_iter()
            .map(|line| (line.name, line.amount_cents.get(), line.category_id))
            .collect()
        }
        fn shown(&self, id: i64) -> Transaction {
            let pool = self.pool();
            run(async {
                let mut conn = pool.acquire().await?;
                ledger::rows(&mut conn, &LedgerFilter::default(), LedgerOrder::Id, None).await
            })
            .unwrap()
            .into_iter()
            .map(|row| row.transaction)
            .find(|transaction| transaction.id == id)
            .unwrap()
        }
        fn raw(&self, id: i64) -> Vec<String> {
            run(sqlx::query_scalar(
                "SELECT r.id || '|' || r.import_id || '|' || r.account_id || '|' \
                 || COALESCE(r.fitid, '') || '|' || r.posted_date || '|' || r.amount_cents \
                 || '|' || r.raw_description || '|' || COALESCE(r.memo, '') || '|' || r.original_row \
                 FROM raw_transactions r WHERE r.id = ?1 \
                 UNION ALL SELECT 'overlay ' || user_category_id || ' ' || COALESCE(note, '') \
                 FROM transaction_categories WHERE raw_transaction_id = ?1",
            )
            .bind(id)
            .fetch_all(&self.pool()))
            .unwrap()
        }
        fn set_category(&self, id: i64, category_id: Option<i64>, note: Option<&str>) {
            run(overlay::set_category(
                &self.state,
                SetTransactionCategoryRequest {
                    transaction_id: id,
                    category_id,
                    note: note.map(Into::into),
                },
            ))
            .unwrap();
        }
    }

    #[test]
    fn save_stores_lines_in_order_and_list_returns_them() {
        let f = fixture("lines-save");
        let id = f.purchase(-1000);
        let groceries = f.category_id("Groceries");
        f.save(
            id,
            vec![
                input("Milk", "4.99", Some(groceries)),
                input("Bread", "2.50", None),
                input("Bag", "0.10", Some(groceries)),
            ],
        )
        .unwrap();
        assert_eq!(
            f.lines(id),
            [
                ("Milk".to_string(), 499, Some(groceries)),
                ("Bread".to_string(), 250, None),
                ("Bag".to_string(), 10, Some(groceries)),
            ]
        );
        assert_eq!(f.shown(id).line_count, 3);
    }

    #[test]
    fn saving_an_empty_set_makes_the_row_unsplit() {
        let f = fixture("lines-empty");
        let id = f.purchase(-1000);
        f.save(id, vec![input("Milk", "4.99", None)]).unwrap();
        f.save(id, vec![]).unwrap();
        assert_eq!(f.lines(id), []);
        let shown = f.shown(id);
        assert_eq!((shown.line_count, shown.discrepancy_cents.get()), (0, 0));
    }

    #[test]
    fn save_replaces_the_whole_set() {
        let f = fixture("lines-replace");
        let id = f.purchase(-1000);
        let other = f.purchase(-2000);
        f.save(id, vec![input("A", "1", None), input("B", "2", None)])
            .unwrap();
        f.save(other, vec![input("Z", "9", None)]).unwrap();
        f.save(id, vec![input("C", "3", None)]).unwrap();
        assert_eq!(f.lines(id), [("C".to_string(), 300, None)]);
        assert_eq!(f.lines(other), [("Z".to_string(), 900, None)]);
    }

    #[test]
    fn amounts_parse_with_dollar_sign_negative_and_cents() {
        let f = fixture("lines-amounts");
        let id = f.purchase(-100_000);
        let texts = ["$4.99", "-1.00", "$-2.50", "7", "0", "12.5", "3.000"];
        f.save(id, texts.iter().map(|t| input("L", t, None)).collect())
            .unwrap();
        let amounts: Vec<i64> = f.lines(id).into_iter().map(|line| line.1).collect();
        assert_eq!(amounts, [499, -100, -250, 700, 0, 1250, 300]);
    }

    #[test]
    fn an_unreadable_or_part_cent_amount_names_its_line_and_stores_nothing() {
        let f = fixture("lines-bad-amount");
        let id = f.purchase(-1000);
        f.save(id, vec![input("Keep", "1.00", None)]).unwrap();
        for bad in ["", "abc", "$", "1.005", "1,000.00", "--1", "1.2.3"] {
            let lines = vec![input("Fine", "1.00", None), input("Bad", bad, None)];
            let message = validation(f.save(id, lines));
            assert!(message.starts_with("Line 2"), "{bad:?}: {message}");
            assert_eq!(f.lines(id), [("Keep".to_string(), 100, None)], "{bad:?}");
        }
    }

    proptest! {
        #![proptest_config(proptest_config(24))]

        #[test]
        fn line_amount_text_properties(
            cents in -1_000_000_000_000i64..=1_000_000_000_000,
            text in "\\PC{0,12}",
        ) {
            let f = fixture("lines-property");
            let id = f.purchase(-1000);
            let exact = Cents::new(cents).to_string();
            f.save(id, vec![input("Exact", &exact, None)]).unwrap();
            prop_assert_eq!(f.lines(id)[0].1, cents);
            match f.save(id, vec![input("Typed", &text, None)]) {
                Ok(()) => prop_assert_eq!(f.lines(id).len(), 1),
                Err(AppError::Validation(message)) => {
                    prop_assert!(message.starts_with("Line 1"), "{}", message);
                    prop_assert_eq!(&f.lines(id)[0].0, "Exact");
                }
                Err(other) => prop_assert!(false, "{:?}", other),
            }
        }
    }

    #[test]
    fn line_amounts_have_a_size_limit_on_both_sides() {
        let f = fixture("lines-size-limit");
        let id = f.purchase(-500);
        let groceries = f.category_id("Groceries");
        for sign in ["", "-"] {
            let ok = format!("{sign}10000000000000.00");
            let over = format!("{sign}10000000000000.01");
            f.save(id, vec![input("Edge", &ok, None)]).unwrap();
            let before = f.lines(id);
            let message = validation(f.save(
                id,
                vec![input("A", "1.00", None), input("Big", &over, None)],
            ));
            assert!(message.starts_with("Line 2:"), "{message}");
            assert_eq!(f.lines(id), before);
        }
        let full: Vec<LineInput> = (0..200)
            .map(|i| {
                input(
                    "Max",
                    if i % 2 == 0 {
                        "10000000000000.00"
                    } else {
                        "-10000000000000.00"
                    },
                    Some(groceries),
                )
            })
            .collect();
        f.save(id, full).unwrap();
        let all: Vec<LineInput> = (0..200)
            .map(|_| input("Max", "10000000000000.00", Some(groceries)))
            .collect();
        f.save(id, all).unwrap();
        assert_eq!(f.shown(id).id, id);
        let pool = f.pool();
        run(async {
            let mut conn = pool.acquire().await?;
            ledger::totals(
                &mut conn,
                &LedgerFilter::default(),
                crate::types::LedgerGroup::Category,
            )
            .await
        })
        .unwrap();
    }

    #[test]
    fn a_line_cannot_use_account_transfer_but_can_use_discount_tip_and_sales_tax() {
        let f = fixture("lines-categories");
        let id = f.purchase(-1000);
        let discount = f.category_id("Discount");
        let (tip, tax) = (f.category_id("Tip"), f.category_id("Sales tax"));
        f.save(
            id,
            vec![
                input("Coupon", "-1.00", Some(discount)),
                input("Tip", "2.00", Some(tip)),
                input("Tax", "0.50", Some(tax)),
            ],
        )
        .unwrap();
        assert_eq!(f.lines(id).len(), 3);

        let message = validation(f.save(id, vec![input("Move", "1", Some(f.built_in_id()))]));
        assert_eq!(message, "Account transfer is set by linking transfers.");
        not_found(f.save(id, vec![input("Gone", "1", Some(9999))]));
        assert_eq!(f.lines(id).len(), 3);
    }

    #[test]
    fn name_and_line_count_limits_on_both_sides() {
        let f = fixture("lines-limits");
        let id = f.purchase(-1000);
        f.save(id, vec![input("  Milk  ", "1", None)]).unwrap();
        assert_eq!(f.lines(id)[0].0, "Milk");
        let longest = "x".repeat(100);
        f.save(id, vec![input(&longest, "1", None)]).unwrap();
        let multibyte = "é".repeat(100);
        f.save(id, vec![input(&multibyte, "1", None)]).unwrap();
        let too_long = "x".repeat(101);
        for name in ["", "   ", too_long.as_str()] {
            let message = validation(f.save(id, vec![input(name, "1", None)]));
            assert!(message.starts_with("Line 1"), "{message}");
        }
        assert_eq!(f.lines(id)[0].0, multibyte);

        let many = |count: usize| (0..count).map(|_| input("L", "0.01", None)).collect();
        f.save(id, many(200)).unwrap();
        validation(f.save(id, many(201)));
        assert_eq!(f.lines(id).len(), 200);
    }

    #[test]
    fn a_zero_amount_row_cannot_be_split() {
        let f = fixture("lines-zero-row");
        let zero = f.purchase(0);
        validation(f.save(zero, vec![input("L", "1", None)]));
        assert_eq!(f.lines(zero), []);
        let id = f.purchase(-1000);
        f.save(id, vec![input("Free", "0", None)]).unwrap();
        assert_eq!(f.lines(id).len(), 1);
    }

    #[test]
    fn income_rows_can_be_split() {
        let f = fixture("lines-income");
        let id = f.purchase(50_000);
        let paycheck = f.category_id("Paycheck");
        f.save(
            id,
            vec![
                input("Base", "300.00", Some(paycheck)),
                input("Bonus", "150.00", Some(paycheck)),
            ],
        )
        .unwrap();
        assert_eq!(f.lines(id)[0].1, 30_000);
        let shown = f.shown(id);
        assert_eq!((shown.line_count, shown.discrepancy_cents.get()), (2, 5000));
    }

    #[test]
    fn saving_never_changes_the_bank_row() {
        let f = fixture("lines-raw");
        let id = f.purchase(-1000);
        let groceries = f.category_id("Groceries");
        f.set_category(id, Some(groceries), Some("kept"));
        let before = f.raw(id);
        assert_eq!(before.len(), 2);
        f.save(id, vec![input("Milk", "4.99", None)]).unwrap();
        f.save(id, vec![input("Bread", "1.00", Some(groceries))])
            .unwrap();
        f.save(id, vec![]).unwrap();
        assert_eq!(f.raw(id), before);
    }

    #[test]
    fn missing_row_is_not_found_and_missing_db_errors() {
        let f = fixture("lines-missing");
        not_found(f.save(999, vec![input("L", "1", None)]));
        not_found(f.save(999, vec![]));
        let listed = run(list(
            &f.state,
            ListTransactionLinesRequest {
                transaction_id: 999,
            },
        ));
        assert!(matches!(listed, Err(AppError::NotFound(_))), "{listed:?}");
        let state = missing_db();
        let request = SaveTransactionLinesRequest {
            transaction_id: 1,
            lines: vec![],
        };
        assert!(run(save(&state, request)).is_err());
        let request = ListTransactionLinesRequest { transaction_id: 1 };
        assert!(run(list(&state, request)).is_err());
    }

    #[test]
    fn splitting_a_linked_row_is_refused() {
        let f = fixture("lines-linked");
        let out = f.row().amount(Cents::new(-5000)).insert();
        let inflow = f.row().account(2).amount(Cents::new(5000)).insert();
        f.link(out, inflow);
        for id in [out, inflow] {
            let message = validation(f.save(id, vec![input("L", "1", None)]));
            assert!(message.contains("linked transfer"), "{message}");
            assert_eq!(f.lines(id), []);
        }
    }

    #[test]
    fn splitting_a_row_dismisses_its_pending_suggestions() {
        let f = fixture("lines-suggest");
        let amount = |cents| Cents::new(cents);
        let out = f.row().date("2026-10-03").amount(amount(-5000)).insert();
        let inflow = f
            .row()
            .account(2)
            .date("2026-10-03")
            .amount(amount(5000))
            .insert();
        let other_out = f.row().date("2026-10-20").amount(amount(-7000)).insert();
        let other_in = f
            .row()
            .account(2)
            .date("2026-10-20")
            .amount(amount(7000))
            .insert();
        let pool = f.pool();
        run(async {
            let mut conn = pool.acquire().await?;
            for (outflow_id, inflow_id) in [(out, inflow), (other_out, other_in)] {
                let pair = TransferPair {
                    outflow_id,
                    inflow_id,
                };
                transfers::insert(&mut conn, pair, LinkStatus::Suggested).await?;
            }
            Ok::<_, AppError>(())
        })
        .unwrap();

        f.save(out, vec![input("L", "10.00", None)]).unwrap();

        let statuses: Vec<(i64, LinkStatus)> = run(transfers::links(&pool))
            .unwrap()
            .into_iter()
            .map(|link| (link.pair.outflow_id, link.status))
            .collect();
        assert!(
            statuses.contains(&(out, LinkStatus::Dismissed)),
            "{statuses:?}"
        );
        assert!(
            statuses.contains(&(other_out, LinkStatus::Suggested)),
            "{statuses:?}"
        );
    }

    #[test]
    fn changing_a_split_rows_category_keeps_line_categories() {
        let f = fixture("lines-recategorize");
        let id = f.purchase(-1000);
        let groceries = f.category_id("Groceries");
        let dining = f.category_id("Dining out");
        let shopping = f.category_id("Shopping");
        f.save(
            id,
            vec![
                input("Milk", "4.00", Some(groceries)),
                input("Fries", "3.00", Some(dining)),
            ],
        )
        .unwrap();
        for category_id in [Some(shopping), None] {
            f.set_category(id, category_id, None);
            assert_eq!(
                f.lines(id),
                [
                    ("Milk".to_string(), 400, Some(groceries)),
                    ("Fries".to_string(), 300, Some(dining)),
                ]
            );
            let shown = f.shown(id);
            assert_eq!(shown.category_id, category_id);
            assert_eq!(shown.discrepancy_cents.get(), 300);
        }
    }
}
