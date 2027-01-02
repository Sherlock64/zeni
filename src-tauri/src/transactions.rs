use crate::types::{
    AccountScope, AppError, AppState, CategoryFilter, LedgerFilter, LedgerOrder, LedgerPage,
    TransactionPage, TransactionQuery,
};
use crate::{ledger, security};

const MAX_PAGE_SIZE: u32 = 200;
const MAX_SEARCH_CHARS: usize = 200;

pub async fn list(state: &AppState, query: TransactionQuery) -> Result<TransactionPage, AppError> {
    let filter = validate(&query)?;
    let mut conn = security::pool(state)?.acquire().await?;
    let total = ledger::count(&mut conn, &filter).await?;
    let page = LedgerPage {
        size: query.page_size,
        number: query.page,
    };
    let order = LedgerOrder::Sort(query.sort, query.direction);
    let rows = ledger::rows(&mut conn, &filter, order, Some(page))
        .await?
        .into_iter()
        .map(|row| row.transaction)
        .collect();
    Ok(TransactionPage { rows, total })
}

fn validate(query: &TransactionQuery) -> Result<LedgerFilter, AppError> {
    let uncategorized = query.uncategorized == Some(true);
    if query.category_id.is_some() && uncategorized {
        return Err(AppError::Validation("Pick one category filter.".into()));
    }
    if !(1..=MAX_PAGE_SIZE).contains(&query.page_size) {
        return Err(AppError::Validation(format!(
            "pageSize must be 1 to {MAX_PAGE_SIZE}"
        )));
    }
    validate_range(query.from.as_deref(), query.to.as_deref())?;
    let (from, to) = (query.from.clone(), query.to.clone());
    let search = query.search.as_deref().map(str::trim).unwrap_or("");
    if search.chars().count() > MAX_SEARCH_CHARS {
        return Err(AppError::Validation(format!(
            "search must be at most {MAX_SEARCH_CHARS} characters"
        )));
    }
    let amount = query.amount.as_deref().unwrap_or("").replace(
        |c: char| matches!(c, '$' | ',' | '-') || c.is_whitespace(),
        "",
    );
    if amount.len() > MAX_SEARCH_CHARS || !amount.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return Err(AppError::Validation(
            "Amount can only contain digits and a decimal point.".into(),
        ));
    }
    let description = query.description.as_deref().map(str::trim).unwrap_or("");
    if description.chars().count() > MAX_SEARCH_CHARS {
        return Err(AppError::Validation(format!(
            "description must be at most {MAX_SEARCH_CHARS} characters"
        )));
    }
    let category = if uncategorized {
        Some(CategoryFilter::UncategorizedPart)
    } else {
        query.category_id.map(CategoryFilter::Id)
    };
    Ok(LedgerFilter {
        from,
        to,
        category,
        search: (!search.is_empty()).then(|| search.to_string()),
        scope: query
            .account_id
            .map_or(AccountScope::All, AccountScope::One),
        kind: query.account_kind,
        owner: query.owner.clone(),
        flow: query.flow,
        amount: (!amount.is_empty()).then_some(amount),
        description: (!description.is_empty()).then(|| description.to_string()),
        ..LedgerFilter::default()
    })
}

pub(crate) fn validate_range(from: Option<&str>, to: Option<&str>) -> Result<(), AppError> {
    for (field, value) in [("from", from), ("to", to)] {
        if value.is_some_and(|text| !is_date(text)) {
            return Err(AppError::Validation(format!(
                "{field} must be a date in YYYY-MM-DD form"
            )));
        }
    }
    if let (Some(from), Some(to)) = (from, to)
        && from > to
    {
        return Err(AppError::Validation("from must not be after to".into()));
    }
    Ok(())
}

pub(crate) fn is_date(text: &str) -> bool {
    let bytes = text.as_bytes();
    let shape = bytes.len() == 10
        && bytes.iter().enumerate().all(|(i, byte)| match i {
            4 | 7 => *byte == b'-',
            _ => byte.is_ascii_digit(),
        });
    if !shape {
        return false;
    }
    let number = |range: std::ops::Range<usize>| text[range].parse::<u32>().unwrap_or(0);
    let (year, month, day) = (number(0..4), number(5..7), number(8..10));
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    year > 0 && (1..=days).contains(&day)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{TestDb, missing_db, run};
    use crate::types::{AccountKind, Cents, TransactionFlow};
    use crate::types::{SortDirection, TransactionSort};

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    const ROWS: [(&str, i64, &str, Option<&str>); 6] = [
        ("2026-10-01", -450, "Coffee Shop", None),
        ("2026-10-02", 250000, "PAYROLL", Some("october salary")),
        ("2026-10-02", -1299, "grocery store", Some("50% off_sale")),
        ("2026-10-03", -450, "Bakery", Some("COFFEE beans")),
        ("2026-10-05", -8000, "Utility 100%", None),
        ("2026-10-07", -2000, "a\\b transfer", None),
    ];

    fn fixture(name: &str) -> Fixture {
        let f = Fixture(TestDb::new(name));
        f.account("Spare");
        for (date, amount, description, memo) in ROWS {
            f.row()
                .date(date)
                .amount(Cents::new(amount))
                .desc(description)
                .memo(memo)
                .insert();
        }
        f
    }

    fn query() -> TransactionQuery {
        TransactionQuery {
            from: None,
            to: None,
            search: None,
            sort: TransactionSort::Date,
            direction: SortDirection::Asc,
            page: 0,
            page_size: 200,
            category_id: None,
            uncategorized: None,
            account_id: None,
            account_kind: None,
            owner: None,
            flow: None,
            amount: None,
            description: None,
        }
    }

    fn ids(fixture: &Fixture, change: impl FnOnce(&mut TransactionQuery)) -> (Vec<i64>, u32) {
        let mut q = query();
        change(&mut q);
        let page = run(list(&fixture.state, q)).unwrap();
        (page.rows.iter().map(|row| row.id).collect(), page.total)
    }

    fn error(change: impl FnOnce(&mut TransactionQuery)) -> String {
        let mut q = query();
        change(&mut q);
        match validate(&q) {
            Err(AppError::Validation(message)) => message,
            _ => panic!("expected a validation error"),
        }
    }

    fn add_categories(f: &Fixture) {
        let pool = &security::pool(&f.state).unwrap();
        run(async {
            for sql in [
                "INSERT INTO nicknames (id, name, enabled, default_category_id) VALUES (1, 'Rent Co', 1, 1)",
                "INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern)
                 VALUES (1, 1, 'exact', 'description', 'grocery store')",
                "INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (3, 1)",
                "INSERT INTO model_builds (id, name, base_model, example_count, sent)
                 VALUES (1, 'zeni-1', 'base', 0, '{}')",
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id, note)
                 VALUES (1, 4, 'Birthday Treat'), (3, NULL, 'shared 100%')",
                "INSERT INTO transaction_categories (raw_transaction_id, model_category_id, model_build_id)
                 VALUES (2, 5, 1)",
            ] {
                sqlx::query(sql).execute(pool).await.unwrap();
            }
        });
    }

    #[test]
    fn lists_one_page_of_the_ledger_with_its_total() {
        let f = fixture("smoke");
        add_categories(&f);
        let page = ids(&f, |q| {
            q.uncategorized = Some(true);
            (q.sort, q.direction) = (TransactionSort::Amount, SortDirection::Desc);
            (q.page, q.page_size) = (1, 2);
        });
        assert_eq!(page, (vec![5], 3));
        assert_eq!(ids(&f, |q| q.category_id = Some(5)), (vec![2], 1));
        let searched = ids(&f, |q| {
            q.search = Some("  coffee ".into());
            q.from = Some("2026-10-02".into());
        });
        assert_eq!(searched, (vec![4], 1));
        assert_eq!(ids(&f, |q| q.to = Some("2026-10-01".into())), (vec![1], 1));
    }

    #[test]
    fn lists_every_account() {
        let f = fixture("accounts");
        f.row()
            .id(7)
            .account(2)
            .date("2026-10-04")
            .amount(Cents::new(-1))
            .desc("Coffee elsewhere")
            .insert();
        assert_eq!(
            ids(&f, |q| q.search = Some("coffee".into())),
            (vec![1, 4, 7], 3)
        );
    }

    fn three_accounts(name: &str) -> Fixture {
        let f = Fixture(TestDb::new(name));
        f.account("alpha");
        f.account("Charlie");
        f.exec(
            "UPDATE accounts SET name = 'bravo', kind = 'savings', owner = 'Zed' WHERE id = 1;
             UPDATE accounts SET owner = '' WHERE id = 2;
             UPDATE accounts SET owner = 'amy' WHERE id = 3",
        );
        for (id, account, date) in [
            (1, 1, "2026-10-01"),
            (2, 2, "2026-10-02"),
            (3, 3, "2026-10-03"),
            (4, 1, "2026-10-04"),
            (5, 2, "2026-10-05"),
        ] {
            f.row().id(id).account(account).date(date).insert();
        }
        f
    }

    #[test]
    fn list_filters_by_account_kind_and_owner() {
        let f = three_accounts("account-filters");
        let got = |change: fn(&mut TransactionQuery)| ids(&f, change);
        assert_eq!(got(|_| ()), (vec![1, 2, 3, 4, 5], 5));
        assert_eq!(got(|q| q.account_id = Some(1)), (vec![1, 4], 2));
        assert_eq!(
            got(|q| q.account_kind = Some(AccountKind::Checking)),
            (vec![2, 3, 5], 3)
        );
        assert_eq!(got(|q| q.owner = Some("amy".into())), (vec![3], 1));
        assert_eq!(got(|q| q.owner = Some(String::new())), (vec![2, 5], 2));
        assert_eq!(
            got(|q| {
                q.account_id = Some(1);
                q.account_kind = Some(AccountKind::Checking);
            }),
            (vec![], 0)
        );
    }

    #[test]
    fn list_sorts_by_account_name_kind_and_owner() {
        let f = three_accounts("account-sorts");
        use SortDirection::{Asc, Desc};
        use TransactionSort::{AccountName, Owner};
        for (sort, direction, expected) in [
            (AccountName, Asc, [5, 2, 4, 1, 3]),
            (AccountName, Desc, [3, 4, 1, 5, 2]),
            (TransactionSort::AccountKind, Asc, [5, 3, 2, 4, 1]),
            (TransactionSort::AccountKind, Desc, [4, 1, 5, 3, 2]),
            (Owner, Asc, [5, 2, 3, 4, 1]),
            (Owner, Desc, [4, 1, 3, 5, 2]),
        ] {
            let got = ids(&f, |q| (q.sort, q.direction) = (sort, direction));
            assert_eq!(got.0, expected, "{sort:?} {direction:?}");
        }
    }

    fn amounts(name: &str) -> Fixture {
        let f = Fixture(TestDb::new(name));
        f.account("Spare");
        for (id, cents) in [
            (1, -99_500),
            (2, 9_950),
            (3, -99),
            (4, 0),
            (5, 123_456),
            (6, -5),
        ] {
            f.row()
                .id(id)
                .date("2026-10-01")
                .amount(Cents::new(cents))
                .insert();
        }
        f
    }

    #[test]
    fn filters_by_flow_and_amount_in_rows_and_count() {
        let f = amounts("flow-amount");
        let got = |flow: Option<TransactionFlow>, amount: &str| {
            ids(&f, |q| {
                q.flow = flow;
                q.amount = Some(amount.into());
            })
        };
        use TransactionFlow::{In, Out};
        assert_eq!(got(Some(Out), ""), (vec![1, 3, 6], 3));
        assert_eq!(got(Some(In), ""), (vec![2, 5], 2));
        for (amount, expected) in [
            ("99", vec![1, 2, 3]),
            ("995.00", vec![1]),
            ("9.5", vec![2]),
            ("-$995", vec![1]),
            (" 1,234.56 ", vec![5]),
            ("0.05", vec![6]),
            ("0.00", vec![4]),
            ("777", vec![]),
            ("  ", vec![1, 2, 3, 4, 5, 6]),
        ] {
            let total = expected.len() as u32;
            assert_eq!(got(None, amount), (expected, total), "{amount:?}");
        }
        assert_eq!(got(Some(Out), "99"), (vec![1, 3], 2));
        assert_eq!(got(Some(In), "99"), (vec![2], 1));
        let paged = ids(&f, |q| {
            q.flow = Some(Out);
            q.amount = Some("99".into());
            q.page_size = 1;
        });
        assert_eq!(paged, (vec![1], 2));
    }

    #[test]
    fn amount_search_rejects_other_characters() {
        for bad in ["abc", "9a", "1e2", "%", "9_", "+5", "(5)"] {
            let mut q = query();
            q.amount = Some(bad.into());
            assert!(
                matches!(validate(&q), Err(AppError::Validation(_))),
                "{bad}"
            );
        }
    }

    #[test]
    fn description_filter_matches_nickname_and_raw_text_not_memo_or_note() {
        let f = fixture("description");
        add_categories(&f);
        for (text, expected) in [
            ("coffee", vec![1]),
            ("  PayRoll ", vec![2]),
            ("salary", vec![]),
            ("birthday", vec![]),
            ("100%", vec![5]),
            ("rent co", vec![3]),
            ("grocery", vec![3]),
            ("_", vec![]),
            ("", vec![1, 2, 3, 4, 5, 6]),
        ] {
            let total = expected.len() as u32;
            let got = ids(&f, |q| q.description = Some(text.into()));
            assert_eq!(got, (expected, total), "{text:?}");
        }
    }

    #[test]
    fn accepts_a_one_day_range_and_short_month_ends() {
        assert!(validate_range(Some("2026-04-30"), Some("2026-04-30")).is_ok());
        assert!(is_date("2026-02-28"));
    }

    #[test]
    fn rejects_invalid_queries() {
        let size = "pageSize must be 1 to 200";
        assert_eq!(error(|q| q.page_size = 0), size);
        assert_eq!(error(|q| q.page_size = 201), size);
        assert!(
            validate(&TransactionQuery {
                page_size: 1,
                ..query()
            })
            .is_ok()
        );
        for bad in [
            "2026-1-01",
            "2026/10/01",
            "26-10-01",
            "2026-10-01T00",
            "2026-13-01",
            "2026-00-10",
            "2026-02-29",
            "2026-04-31",
            "2026-10-00",
            "+026-10-01",
            "2026-+1-01",
            "",
        ] {
            assert_eq!(
                error(|q| q.from = Some(bad.into())),
                "from must be a date in YYYY-MM-DD form",
                "{bad}"
            );
            assert_eq!(
                error(|q| q.to = Some(bad.into())),
                "to must be a date in YYYY-MM-DD form"
            );
        }
        assert!(is_date("2024-02-29") && is_date("2000-02-29") && !is_date("1900-02-29"));
        assert!(!is_date("0000-01-01"));
        assert_eq!(
            error(|q| {
                q.from = Some("2026-10-02".into());
                q.to = Some("2026-10-01".into());
            }),
            "from must not be after to"
        );
        assert!(
            validate(&TransactionQuery {
                search: Some(format!("  {}  ", "é".repeat(200))),
                ..query()
            })
            .is_ok()
        );
        assert_eq!(
            error(|q| q.search = Some("a".repeat(201))),
            "search must be at most 200 characters"
        );
        assert_eq!(
            error(|q| {
                q.category_id = Some(4);
                q.uncategorized = Some(true);
            }),
            "Pick one category filter."
        );
        assert!(
            validate(&TransactionQuery {
                category_id: Some(4),
                uncategorized: Some(false),
                ..query()
            })
            .is_ok()
        );
    }

    #[test]
    fn reports_a_missing_database() {
        let state = missing_db();
        assert!(matches!(
            run(list(&state, query())),
            Err(AppError::Database(_))
        ));
    }
}

#[cfg(test)]
mod line_tests {
    use super::*;
    use crate::testkit::{TestDb, run};
    use crate::types::{
        Cents, LineInput, SaveTransactionLinesRequest, SetTransactionCategoryRequest,
        SortDirection, Transaction, TransactionSort,
    };
    use crate::{lines, overlay};

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    fn query() -> TransactionQuery {
        TransactionQuery {
            from: None,
            to: None,
            search: None,
            sort: TransactionSort::Date,
            direction: SortDirection::Asc,
            page: 0,
            page_size: 200,
            category_id: None,
            uncategorized: None,
            account_id: None,
            account_kind: None,
            owner: None,
            flow: None,
            amount: None,
            description: None,
        }
    }

    impl Fixture {
        fn row_of(&self, cents: i64) -> i64 {
            self.row().amount(Cents::new(cents)).insert()
        }
        fn categorize(&self, id: i64, category: &str) {
            run(overlay::set_category(
                &self.state,
                SetTransactionCategoryRequest {
                    transaction_id: id,
                    category_id: Some(self.category_id(category)),
                    note: None,
                },
            ))
            .unwrap();
        }
        fn split(&self, id: i64, parts: &[(&str, &str, Option<&str>)]) {
            let lines = parts
                .iter()
                .map(|&(name, amount, category)| LineInput {
                    name: name.into(),
                    amount: amount.into(),
                    category_id: category.map(|c| self.category_id(c)),
                })
                .collect();
            run(lines::save(
                &self.state,
                SaveTransactionLinesRequest {
                    transaction_id: id,
                    lines,
                },
            ))
            .unwrap();
        }
        fn page(&self, change: impl FnOnce(&mut TransactionQuery)) -> (Vec<Transaction>, u32) {
            let mut q = query();
            change(&mut q);
            let page = run(list(&self.state, q)).unwrap();
            (page.rows, page.total)
        }
        fn ids(&self, change: impl FnOnce(&mut TransactionQuery)) -> Vec<i64> {
            let (rows, total) = self.page(change);
            assert_eq!(total as usize, rows.len(), "count disagrees with rows");
            rows.iter().map(|row| row.id).collect()
        }
    }

    fn fixture(name: &str) -> Fixture {
        Fixture(TestDb::new(name))
    }

    #[test]
    fn a_split_row_reports_line_count_and_signed_discrepancy_short_and_over() {
        let f = fixture("tx-lines-discrepancy");
        let short = f.row_of(-10_000);
        let over = f.row_of(-1000);
        let plain = f.row_of(-500);
        let income = f.row_of(5000);
        f.split(short, &[("Milk", "6.48", None)]);
        f.split(over, &[("Big", "25.00", None)]);
        f.split(income, &[("Base", "30.00", None), ("Extra", "0.00", None)]);

        let (rows, _) = f.page(|_| {});
        let shown = |id: i64| {
            let row = rows.iter().find(|row| row.id == id).unwrap();
            (
                row.line_count,
                row.discrepancy_cents.get(),
                row.amount_cents.get(),
            )
        };
        assert_eq!(shown(short), (1, 9352, -10_000));
        assert_eq!(shown(over), (1, -1500, -1000));
        assert_eq!(shown(plain), (0, 0, -500));
        assert_eq!(shown(income), (2, 2000, 5000));
    }

    #[test]
    fn discrepancy_follows_the_transactions_category() {
        let f = fixture("tx-lines-follows");
        let id = f.row_of(-1000);
        f.categorize(id, "Groceries");
        f.split(id, &[("Soap", "3.00", Some("Shopping"))]);
        let groceries = f.category_id("Groceries");
        let dining = f.category_id("Dining out");
        let shopping = f.category_id("Shopping");

        let (rows, _) = f.page(|q| q.category_id = Some(groceries));
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (rows[0].category_id, rows[0].discrepancy_cents.get()),
            (Some(groceries), 700)
        );

        f.categorize(id, "Dining out");
        assert_eq!(
            f.ids(|q| q.category_id = Some(groceries)),
            Vec::<i64>::new()
        );
        let (rows, _) = f.page(|q| q.category_id = Some(dining));
        assert_eq!(
            (rows[0].category_id, rows[0].discrepancy_cents.get()),
            (Some(dining), 700)
        );
        assert_eq!(f.ids(|q| q.category_id = Some(shopping)), [id]);
    }

    #[test]
    fn category_filter_matches_row_category_or_any_line_category() {
        let f = fixture("tx-lines-category");
        let plain = f.row_of(-100);
        let by_line = f.row_of(-200);
        let other = f.row_of(-300);
        let neither = f.row_of(-400);
        f.categorize(plain, "Groceries");
        f.categorize(by_line, "Shopping");
        f.categorize(other, "Shopping");
        f.split(
            by_line,
            &[
                ("A", "1.00", Some("Dining out")),
                ("B", "1.00", Some("Groceries")),
            ],
        );
        f.split(other, &[("C", "1.00", Some("Dining out"))]);
        let groceries = f.category_id("Groceries");

        assert_eq!(f.ids(|q| q.category_id = Some(groceries)), [plain, by_line]);
        let dining = f.category_id("Dining out");
        assert_eq!(f.ids(|q| q.category_id = Some(dining)), [by_line, other]);
        let shopping = f.category_id("Shopping");
        assert_eq!(f.ids(|q| q.category_id = Some(shopping)), [by_line, other]);
        let _ = neither;
    }

    #[test]
    fn uncategorized_matches_an_uncategorized_row_or_line() {
        let f = fixture("tx-lines-uncategorized");
        let plain = f.row_of(-100);
        let line_missing = f.row_of(-200);
        let all_set = f.row_of(-300);
        let row_missing = f.row_of(-400);
        let categorized = f.row_of(-500);
        f.categorize(line_missing, "Shopping");
        f.categorize(all_set, "Shopping");
        f.categorize(categorized, "Groceries");
        f.split(
            line_missing,
            &[("A", "1.00", Some("Groceries")), ("B", "1.00", None)],
        );
        f.split(all_set, &[("A", "1.00", Some("Groceries"))]);
        f.split(row_missing, &[("A", "1.00", Some("Groceries"))]);

        assert_eq!(
            f.ids(|q| q.uncategorized = Some(true)),
            [plain, line_missing, row_missing]
        );
    }

    #[test]
    fn uncategorized_leaves_out_splits_whose_lines_cover_the_amount_with_categories() {
        let f = fixture("tx-lines-covered");
        let one_line = f.row_of(-3000);
        let several_lines = f.row_of(-3000);
        let discounted = f.row_of(-3000);
        let with_zero_line = f.row_of(-3000);
        let money_in = f.row_of(3000);
        let plain = f.row_of(-100);
        f.split(one_line, &[("A", "30.00", Some("Groceries"))]);
        f.split(
            several_lines,
            &[
                ("A", "10.00", Some("Groceries")),
                ("B", "20.00", Some("Shopping")),
            ],
        );
        f.split(
            discounted,
            &[
                ("A", "35.00", Some("Groceries")),
                ("Off", "-5.00", Some("Groceries")),
            ],
        );
        f.split(
            with_zero_line,
            &[
                ("A", "30.00", Some("Groceries")),
                ("Bag", "0.00", Some("Shopping")),
            ],
        );
        f.split(money_in, &[("A", "30.00", Some("Groceries"))]);

        assert_eq!(f.ids(|q| q.uncategorized = Some(true)), [plain]);
    }

    #[test]
    fn uncategorized_keeps_every_transaction_with_an_uncategorized_part() {
        let f = fixture("tx-lines-open");
        let no_split = f.row_of(-100);
        let zero_amount = f.row_of(0);
        let money_in = f.row_of(5000);
        let line_without_category = f.row_of(-3000);
        let zero_line_without_category = f.row_of(-3000);
        let short = f.row_of(-3000);
        let over = f.row_of(-3000);
        let money_in_short = f.row_of(3000);
        let money_in_line_without_category = f.row_of(3000);
        f.split(
            line_without_category,
            &[("A", "10.00", Some("Groceries")), ("B", "20.00", None)],
        );
        f.split(
            zero_line_without_category,
            &[("A", "30.00", Some("Groceries")), ("B", "0.00", None)],
        );
        f.split(short, &[("A", "29.99", Some("Groceries"))]);
        f.split(over, &[("A", "30.01", Some("Groceries"))]);
        f.split(money_in_short, &[("A", "10.00", Some("Groceries"))]);
        f.split(money_in_line_without_category, &[("A", "30.00", None)]);

        assert_eq!(
            f.ids(|q| q.uncategorized = Some(true)),
            [
                no_split,
                zero_amount,
                money_in,
                line_without_category,
                zero_line_without_category,
                short,
                over,
                money_in_short,
                money_in_line_without_category,
            ]
        );
    }

    #[test]
    fn uncategorized_total_and_pages_do_not_count_covered_splits() {
        let f = fixture("tx-lines-covered-pages");
        let covered = f.row_of(-3000);
        let first = f.row_of(-100);
        let second = f.row_of(-200);
        f.split(covered, &[("A", "30.00", Some("Groceries"))]);

        let (rows, total) = f.page(|q| {
            q.uncategorized = Some(true);
            q.page_size = 1;
        });
        assert_eq!((rows[0].id, total), (first, 2));
        let (rows, total) = f.page(|q| {
            q.uncategorized = Some(true);
            (q.page, q.page_size) = (1, 1);
        });
        assert_eq!((rows[0].id, total), (second, 2));
    }

    #[test]
    fn search_matches_line_names_and_treats_like_wildcards_literally() {
        let f = fixture("tx-lines-search");
        let juice = f.row_of(-100);
        let plain_juice = f.row_of(-200);
        let gin = f.row_of(-300);
        let under = f.row_of(-400);
        let letter = f.row_of(-500);
        f.split(juice, &[("Organic 100% juice", "1.00", None)]);
        f.split(plain_juice, &[("Organic 1000 juice", "1.00", None)]);
        f.split(gin, &[("gin", "1.00", None)]);
        f.split(under, &[("a_b", "1.00", None)]);
        f.split(letter, &[("axb", "1.00", None)]);

        assert_eq!(
            f.ids(|q| q.search = Some("ORGANIC".into())),
            [juice, plain_juice]
        );
        assert_eq!(f.ids(|q| q.search = Some("100%".into())), [juice]);
        assert_eq!(f.ids(|q| q.search = Some("g_n".into())), Vec::<i64>::new());
        assert_eq!(f.ids(|q| q.search = Some("a_b".into())), [under]);
        assert_eq!(f.ids(|q| q.search = Some("zzz".into())), Vec::<i64>::new());
    }

    #[test]
    fn count_equals_rows_under_line_filters() {
        let f = fixture("tx-lines-count");
        let many = f.row_of(-1000);
        let other = f.row_of(-2000);
        f.categorize(many, "Shopping");
        f.split(
            many,
            &[
                ("Milk", "1.00", Some("Groceries")),
                ("Milk", "2.00", Some("Groceries")),
                ("Milk", "3.00", None),
            ],
        );
        f.split(other, &[("Milk", "1.00", Some("Groceries"))]);
        let groceries = f.category_id("Groceries");

        assert_eq!(f.ids(|q| q.category_id = Some(groceries)), [many, other]);
        assert_eq!(f.ids(|q| q.uncategorized = Some(true)), [many, other]);
        assert_eq!(f.ids(|q| q.search = Some("milk".into())), [many, other]);
        let (rows, total) = f.page(|q| {
            q.search = Some("milk".into());
            q.page_size = 1;
        });
        assert_eq!((rows.len(), total), (1, 2));
        assert_eq!(rows[0].amount_cents.get(), -1000);
    }
}
