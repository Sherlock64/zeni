//! The transaction list: sorting, date filtering, search and paging, read through the ledger.

use crate::types::{
    AccountScope, AppError, AppState, CategoryFilter, LedgerFilter, LedgerOrder, LedgerPage,
    TransactionPage, TransactionQuery,
};
use crate::{ledger, security};

const MAX_PAGE_SIZE: u32 = 200;
const MAX_SEARCH_CHARS: usize = 200;

/// One page of every account's raw transactions.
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
    let category = if uncategorized {
        Some(CategoryFilter::Uncategorized)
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
        ..LedgerFilter::default()
    })
}

/// Optional inclusive bounds: each a strict "YYYY-MM-DD" date, and `from` not after `to`.
pub(crate) fn validate_range(from: Option<&str>, to: Option<&str>) -> Result<(), AppError> {
    for (field, value) in [("from", from), ("to", to)] {
        if value.is_some_and(|text| !is_date(text)) {
            return Err(AppError::Validation(format!(
                "{field} must be a date in YYYY-MM-DD form"
            )));
        }
    }
    // Same fixed-width form, so text order is date order.
    if let (Some(from), Some(to)) = (from, to)
        && from > to
    {
        return Err(AppError::Validation("from must not be after to".into()));
    }
    Ok(())
}

/// A real calendar date in strict "YYYY-MM-DD" form, year 0001 or later.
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
    // All ASCII digits, so parsing cannot fail.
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
    use crate::types::{AccountKind, Cents};
    use crate::types::{SortDirection, TransactionSort};

    /// The kit's database, with this module's helpers.
    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    /// (posted_date, amount_cents, raw_description, memo); ids follow this order, 1-based.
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
        f.account("Checking");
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

    /// Row 1: user Groceries (4) with a note; row 2: model Dining out (5), unreviewed;
    /// row 3: nickname default Housing (1), with the user's note only.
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
        // Uncategorized rows 4, 6 and 5 by amount, largest first; the second page of two.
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

    /// Account 1 "bravo" savings "Zed" (rows 1, 4); 2 "alpha" checking, no owner (rows 2, 5);
    /// 3 "Charlie" checking "amy" (row 3). Dates ascend with row ids.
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
        // Text ignores case; ties are newest first in both directions.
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
