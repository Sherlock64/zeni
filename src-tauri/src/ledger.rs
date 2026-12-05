//! The ledger: every read of transactions with their effective categories (rows, totals, count),
//! under one filter and one account scope.

use sqlx::sqlite::SqliteRow;
use sqlx::{QueryBuilder, Row, Sqlite, SqliteConnection};

use crate::types::{
    AccountScope, AppError, CategoryFilter, LedgerFilter, LedgerGroup, LedgerOrder, LedgerPage,
    LedgerRow, LedgerTotal, PromptRow, SetByFilter, SortDirection, Transaction, TransactionSort,
};

/// Each raw row plus its view row (one per raw row) and category name.
const FROM: &str = " FROM raw_transactions r \
     JOIN effective_categories e ON e.raw_transaction_id = r.id \
     LEFT JOIN categories c ON c.id = e.category_id";

/// The columns `ledger_row` reads, over `FROM`.
const COLUMNS: &str = "SELECT r.id, r.import_id, r.posted_date, r.amount_cents, r.raw_description, \
     r.memo, r.transaction_type, r.running_balance_cents, r.bank_category, e.nickname, \
     e.category_id, c.name AS category, e.set_by, e.reviewed, e.note";

/// The account `scope` covers; `None` before the first account is added.
pub async fn account_scope(
    conn: &mut SqliteConnection,
    scope: AccountScope,
) -> Result<Option<i64>, AppError> {
    match scope {
        // The checking account is the first one added.
        AccountScope::Default => Ok(sqlx::query_scalar("SELECT MIN(id) FROM accounts")
            .fetch_one(conn)
            .await?),
    }
}

/// The rows `filter` takes, in `order`, all or one `page`.
pub async fn rows(
    conn: &mut SqliteConnection,
    filter: &LedgerFilter,
    order: LedgerOrder,
    page: Option<LedgerPage>,
) -> Result<Vec<LedgerRow>, AppError> {
    let account = account_scope(conn, filter.scope).await?;
    let mut select = QueryBuilder::<Sqlite>::new(COLUMNS);
    select.push(FROM);
    push_filter(&mut select, filter, account);
    match order {
        LedgerOrder::Id => {
            select.push(" ORDER BY r.id");
        }
        LedgerOrder::CategoryNewestFirst => {
            select.push(" ORDER BY c.sort_order, c.id, r.posted_date DESC, r.id DESC");
        }
        LedgerOrder::Sort(sort, direction) => {
            let column = match sort {
                TransactionSort::Date => "r.posted_date",
                TransactionSort::Amount => "r.amount_cents",
                TransactionSort::Description => {
                    "COALESCE(e.nickname, r.raw_description) COLLATE NOCASE"
                }
            };
            let direction = match direction {
                SortDirection::Asc => "ASC",
                SortDirection::Desc => "DESC",
            };
            // Both are fixed strings from the enums above, never user text.
            select.push(format_args!(
                " ORDER BY {column} {direction}, r.id {direction}"
            ));
        }
    }
    if let Some(page) = page {
        select.push(" LIMIT ").push_bind(i64::from(page.size));
        // u32 * u32 always fits in i64.
        select
            .push(" OFFSET ")
            .push_bind(i64::from(page.number) * i64::from(page.size));
    }
    Ok(select
        .build()
        .fetch_all(conn)
        .await?
        .iter()
        .map(ledger_row)
        .collect())
}

/// How many rows `filter` takes.
pub async fn count(conn: &mut SqliteConnection, filter: &LedgerFilter) -> Result<u32, AppError> {
    let account = account_scope(conn, filter.scope).await?;
    let mut count = QueryBuilder::<Sqlite>::new("SELECT COUNT(*)");
    count.push(FROM);
    push_filter(&mut count, filter, account);
    Ok(count.build_query_scalar().fetch_one(conn).await?)
}

/// Row count and summed amount of the rows `filter` takes, per `group`.
pub async fn totals(
    conn: &mut SqliteConnection,
    filter: &LedgerFilter,
    group: LedgerGroup,
) -> Result<Vec<LedgerTotal>, AppError> {
    let account = account_scope(conn, filter.scope).await?;
    let mut select = QueryBuilder::<Sqlite>::new(
        "SELECT c.id AS id, c.name AS name, c.kind AS kind, \
         COUNT(*) AS count, SUM(r.amount_cents) AS total",
    );
    select.push(FROM);
    push_filter(&mut select, filter, account);
    match group {
        // A NULL category id is the uncategorized group; kind is read live from categories.
        LedgerGroup::Category => select.push(" GROUP BY c.id ORDER BY c.sort_order"),
    };
    Ok(select
        .build()
        .fetch_all(conn)
        .await?
        .iter()
        .map(|row| LedgerTotal {
            category_id: row.get("id"),
            name: row.get("name"),
            kind: row.get("kind"),
            count: row.get("count"),
            total: row.get("total"),
        })
        .collect())
}

/// The row as the model sees it.
pub fn prompt_row(row: LedgerRow) -> PromptRow {
    let t = row.transaction;
    PromptRow {
        id: t.id,
        nickname: t.nickname,
        description: t.description,
        memo: t.memo,
        amount_cents: t.amount_cents,
        bank_category: row.bank_category,
    }
}

/// The WHERE clause over `FROM`: the resolved account plus `filter`.
fn push_filter(builder: &mut QueryBuilder<Sqlite>, filter: &LedgerFilter, account: Option<i64>) {
    // No account yet binds NULL, which matches no row.
    builder.push(" WHERE r.account_id = ").push_bind(account);
    if let Some(from) = &filter.from {
        builder
            .push(" AND r.posted_date >= ")
            .push_bind(from.clone());
    }
    if let Some(to) = &filter.to {
        builder.push(" AND r.posted_date <= ").push_bind(to.clone());
    }
    match filter.category {
        Some(CategoryFilter::Id(id)) => {
            builder.push(" AND e.category_id = ").push_bind(id);
        }
        Some(CategoryFilter::Uncategorized) => {
            builder.push(" AND e.category_id IS NULL");
        }
        None => {}
    }
    match filter.set_by {
        Some(SetByFilter::Model) => {
            builder.push(" AND e.set_by = 'model'");
        }
        Some(SetByFilter::ModelOrUnset) => {
            builder.push(" AND (e.set_by IS NULL OR e.set_by = 'model')");
        }
        None => {}
    }
    if let Some(reviewed) = filter.reviewed {
        builder.push(" AND e.reviewed = ").push_bind(reviewed);
    }
    if let Some(import_id) = filter.import_id {
        builder.push(" AND r.import_id = ").push_bind(import_id);
    }
    if let Some(search) = &filter.search {
        let escaped = search
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let pattern = format!("%{escaped}%");
        // LIKE is case-insensitive for ASCII only (SQLite without ICU).
        builder.push(" AND (");
        for (i, column) in ["e.nickname", "r.raw_description", "r.memo", "e.note"]
            .into_iter()
            .enumerate()
        {
            if i > 0 {
                builder.push(" OR ");
            }
            builder
                .push(column)
                .push(" LIKE ")
                .push_bind(pattern.clone())
                .push(" ESCAPE '\\'");
        }
        builder.push(")");
    }
}

fn ledger_row(row: &SqliteRow) -> LedgerRow {
    LedgerRow {
        transaction: Transaction {
            id: row.get("id"),
            import_id: row.get("import_id"),
            posted_date: row.get("posted_date"),
            amount_cents: row.get("amount_cents"),
            description: row.get("raw_description"),
            memo: row.get("memo"),
            transaction_type: row.get("transaction_type"),
            running_balance_cents: row.get("running_balance_cents"),
            nickname: row.get("nickname"),
            category_id: row.get("category_id"),
            category: row.get("category"),
            set_by: row.get("set_by"),
            reviewed: row.get("reviewed"),
            note: row.get("note"),
        },
        bank_category: row.get("bank_category"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{TestDb, run};
    use std::future::Future;

    use sqlx::pool::PoolConnection;

    use crate::types::{CategoryKind, Cents, SetBy};

    /// Rows 1-6 in the checking account (row 6 in its second import), row 7 in another account.
    /// Row 1: user Groceries (4) over a model answer, note, nickname "Morning Brew" (no default).
    /// Row 2: model Paycheck (19), unreviewed; its nickname is disabled.
    /// Row 3: nickname "Rent Co" default Housing (1) over a model answer; a note with no user category.
    /// Row 4: model Dining out (5), reviewed. Rows 5 and 6: uncategorized. Row 7: user Groceries.
    fn fixture(name: &str) -> TestDb {
        let f = TestDb::new(name);
        f.account("Savings");
        f.exec(
            "INSERT INTO imports (id, account_id, file_name, format, balance_check) VALUES
             (1, 1, 'a.ofx', 'ofx', 'notChecked'), (2, 1, 'b.ofx', 'ofx', 'notChecked')",
        );
        for (id, date, amount, description, memo) in [
            (1, "2026-10-01", -450, "Coffee Shop", None),
            (2, "2026-10-02", 250000, "PAYROLL", Some("october salary")),
            (
                3,
                "2026-10-02",
                -1299,
                "grocery store",
                Some("50% off_sale"),
            ),
            (4, "2026-10-03", -450, "Bakery", Some("COFFEE beans")),
            (5, "2026-10-05", -8000, "Utility 100%", None),
        ] {
            f.row()
                .id(id)
                .date(date)
                .amount(Cents::new(amount))
                .desc(description)
                .memo(memo)
                .bank_category((id == 3).then_some("Food"))
                .insert();
        }
        f.row()
            .id(6)
            .import(2)
            .date("2026-10-07")
            .amount(Cents::new(-2000))
            .desc("a\\b transfer")
            .insert();
        f.row()
            .id(7)
            .account(2)
            .date("2026-10-04")
            .amount(Cents::new(-1))
            .desc("Coffee elsewhere")
            .insert();
        f.exec(
            "INSERT INTO nicknames (id, name, enabled, default_category_id) VALUES
             (1, 'Morning Brew', 1, NULL), (2, 'Hidden', 0, 19), (3, 'Rent Co', 1, 1);
             INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern) VALUES
             (1, 1, 'contains', 'description', 'coffee'), (2, 2, 'exact', 'description', 'payroll'),
             (3, 3, 'exact', 'description', 'grocery store');
             INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (1, 1), (2, 2), (3, 3);
             INSERT INTO transaction_categories
             (raw_transaction_id, user_category_id, model_category_id, model_reviewed, note) VALUES
             (1, 4, 5, 0, 'Birthday Treat'), (2, NULL, 19, 0, NULL), (3, NULL, 5, 0, 'shared 100%'),
             (4, NULL, 5, 1, NULL), (7, 4, NULL, 0, NULL);",
        );
        f
    }

    /// Runs `read` on one pooled connection, dropped inside the runtime.
    fn with_conn<T, F>(f: &TestDb, read: impl FnOnce(PoolConnection<Sqlite>) -> F) -> T
    where
        F: Future<Output = Result<T, AppError>>,
    {
        let pool = f.pool();
        run(async { read(pool.acquire().await.unwrap()).await }).unwrap()
    }

    fn read(f: &TestDb, filter: &LedgerFilter, order: LedgerOrder) -> Vec<LedgerRow> {
        read_page(f, filter, order, None)
    }

    fn read_page(
        f: &TestDb,
        filter: &LedgerFilter,
        order: LedgerOrder,
        page: Option<LedgerPage>,
    ) -> Vec<LedgerRow> {
        with_conn(f, |mut conn| async move {
            rows(&mut conn, filter, order, page).await
        })
    }

    /// Ids in id order; also checks that `count` agrees.
    fn ids(f: &TestDb, filter: LedgerFilter) -> Vec<i64> {
        let ids: Vec<i64> = read(f, &filter, LedgerOrder::Id)
            .iter()
            .map(|row| row.transaction.id)
            .collect();
        let counted = with_conn(f, |mut conn| async move { count(&mut conn, &filter).await });
        assert_eq!(counted as usize, ids.len());
        ids
    }

    fn all_totals(f: &TestDb, filter: LedgerFilter) -> Vec<LedgerTotal> {
        with_conn(f, |mut conn| async move {
            totals(&mut conn, &filter, LedgerGroup::Category).await
        })
    }

    #[test]
    fn account_scope_is_the_lowest_account_id() {
        let f = TestDb::empty("scope");
        let scope = |f: &TestDb| {
            with_conn(f, |mut conn| async move {
                account_scope(&mut conn, AccountScope::Default).await
            })
        };
        assert_eq!(scope(&f), None);
        f.account("Checking");
        f.account("Savings");
        assert_eq!(scope(&f), Some(1));
        // Before any account, every read is empty.
        let empty = TestDb::empty("scope-empty");
        assert!(ids(&empty, LedgerFilter::default()).is_empty());
        assert!(all_totals(&empty, LedgerFilter::default()).is_empty());
    }

    #[test]
    fn reads_only_the_checking_account() {
        let f = fixture("accounts");
        assert_eq!(ids(&f, LedgerFilter::default()), [1, 2, 3, 4, 5, 6]);
        let groceries = all_totals(&f, LedgerFilter::default())
            .into_iter()
            .find(|t| t.category_id == Some(4))
            .unwrap();
        assert_eq!((groceries.count, groceries.total), (1, Cents::new(-450)));
    }

    #[test]
    fn effective_category_is_user_then_nickname_then_model() {
        let f = fixture("precedence");
        let got: Vec<_> = read(&f, &LedgerFilter::default(), LedgerOrder::Id)
            .into_iter()
            .map(|row| {
                let t = row.transaction;
                (
                    t.id,
                    t.category_id,
                    t.category,
                    t.set_by,
                    t.reviewed,
                    t.nickname,
                    t.note,
                )
            })
            .collect();
        let s = |text: &str| Some(text.to_string());
        assert_eq!(
            got,
            [
                (
                    1,
                    Some(4),
                    s("Groceries"),
                    Some(SetBy::User),
                    true,
                    s("Morning Brew"),
                    s("Birthday Treat")
                ),
                (
                    2,
                    Some(19),
                    s("Paycheck"),
                    Some(SetBy::Model),
                    false,
                    None,
                    None
                ),
                (
                    3,
                    Some(1),
                    s("Housing"),
                    Some(SetBy::Nickname),
                    true,
                    s("Rent Co"),
                    s("shared 100%")
                ),
                (
                    4,
                    Some(5),
                    s("Dining out"),
                    Some(SetBy::Model),
                    true,
                    None,
                    None
                ),
                (5, None, None, None, false, None, None),
                (6, None, None, None, false, None, None),
            ]
        );
    }

    #[test]
    fn maps_every_field_and_the_prompt_row() {
        let f = fixture("fields");
        let row = read(&f, &LedgerFilter::default(), LedgerOrder::Id)
            .into_iter()
            .nth(2)
            .unwrap();
        let t = &row.transaction;
        assert_eq!(
            (t.id, t.import_id, t.posted_date.as_str(), t.amount_cents),
            (3, 1, "2026-10-02", Cents::new(-1299))
        );
        assert_eq!(
            (t.description.as_str(), t.memo.as_deref()),
            ("grocery store", Some("50% off_sale"))
        );
        assert_eq!(
            (t.transaction_type.clone(), t.running_balance_cents),
            (None, None)
        );
        assert_eq!(row.bank_category.as_deref(), Some("Food"));
        let prompt = prompt_row(row);
        assert_eq!(
            (
                prompt.id,
                prompt.nickname.as_deref(),
                prompt.description.as_str(),
                prompt.memo.as_deref(),
                prompt.amount_cents,
                prompt.bank_category.as_deref()
            ),
            (
                3,
                Some("Rent Co"),
                "grocery store",
                Some("50% off_sale"),
                Cents::new(-1299),
                Some("Food")
            )
        );
    }

    #[test]
    fn date_bounds_are_inclusive() {
        let f = fixture("dates");
        let range = |from: Option<&str>, to: Option<&str>| {
            ids(
                &f,
                LedgerFilter {
                    from: from.map(Into::into),
                    to: to.map(Into::into),
                    ..LedgerFilter::default()
                },
            )
        };
        assert_eq!(range(Some("2026-10-02"), Some("2026-10-05")), [2, 3, 4, 5]);
        assert_eq!(range(Some("2026-10-02"), Some("2026-10-02")), [2, 3]);
        assert_eq!(range(Some("2026-10-05"), None), [5, 6]);
        assert_eq!(range(None, Some("2026-10-01")), [1]);
        assert_eq!(range(Some("2026-11-01"), None), Vec::<i64>::new());
    }

    #[test]
    fn filters_by_category_set_by_reviewed_and_import() {
        let f = fixture("filters");
        let base = LedgerFilter::default;
        for (filter, expected) in [
            (
                LedgerFilter {
                    category: Some(CategoryFilter::Id(5)),
                    ..base()
                },
                vec![4],
            ),
            (
                LedgerFilter {
                    category: Some(CategoryFilter::Id(1)),
                    ..base()
                },
                vec![3],
            ),
            (
                LedgerFilter {
                    category: Some(CategoryFilter::Id(9)),
                    ..base()
                },
                vec![],
            ),
            (
                LedgerFilter {
                    category: Some(CategoryFilter::Uncategorized),
                    ..base()
                },
                vec![5, 6],
            ),
            (
                LedgerFilter {
                    set_by: Some(SetByFilter::Model),
                    ..base()
                },
                vec![2, 4],
            ),
            (
                LedgerFilter {
                    set_by: Some(SetByFilter::ModelOrUnset),
                    ..base()
                },
                vec![2, 4, 5, 6],
            ),
            (
                LedgerFilter {
                    reviewed: Some(true),
                    ..base()
                },
                vec![1, 3, 4],
            ),
            (
                LedgerFilter {
                    reviewed: Some(false),
                    ..base()
                },
                vec![2, 5, 6],
            ),
            (
                LedgerFilter {
                    import_id: Some(2),
                    ..base()
                },
                vec![6],
            ),
            (
                LedgerFilter {
                    set_by: Some(SetByFilter::Model),
                    reviewed: Some(false),
                    ..base()
                },
                vec![2],
            ),
        ] {
            assert_eq!(ids(&f, filter.clone()), expected, "{filter:?}");
        }
    }

    #[test]
    fn search_matches_nickname_description_memo_and_note_literally() {
        let f = fixture("search");
        let search = |text: &str| {
            ids(
                &f,
                LedgerFilter {
                    search: Some(text.into()),
                    ..LedgerFilter::default()
                },
            )
        };
        for (text, expected) in [
            ("brew", vec![1]),
            ("coffee", vec![1, 4]),
            ("SALARY", vec![2]),
            ("birthday treat", vec![1]),
            ("rent", vec![3]),
            ("hidden", vec![]),
            ("%", vec![3, 5]),
            ("0%", vec![3, 5]),
            ("_", vec![3]),
            ("off_s", vec![3]),
            ("o_f", vec![]),
            ("\\", vec![6]),
            ("a\\b", vec![6]),
            ("nothing", vec![]),
        ] {
            assert_eq!(search(text), expected, "{text}");
        }
    }

    #[test]
    fn orders_with_id_as_tie_breaker_and_pages() {
        let f = fixture("order");
        use SortDirection::{Asc, Desc};
        use TransactionSort::{Amount, Date, Description};
        let order = |order: LedgerOrder| -> Vec<i64> {
            read(&f, &LedgerFilter::default(), order)
                .iter()
                .map(|row| row.transaction.id)
                .collect()
        };
        for (sort, direction, expected) in [
            (Date, Asc, [1, 2, 3, 4, 5, 6]),
            (Date, Desc, [6, 5, 4, 3, 2, 1]),
            (Amount, Asc, [5, 6, 3, 1, 4, 2]),
            (Amount, Desc, [2, 4, 1, 3, 6, 5]),
            // Sorted by the shown name: row 1 is "Morning Brew", row 3 "Rent Co".
            (Description, Asc, [6, 4, 1, 2, 3, 5]),
            (Description, Desc, [5, 3, 2, 1, 4, 6]),
        ] {
            assert_eq!(
                order(LedgerOrder::Sort(sort, direction)),
                expected,
                "{sort:?} {direction:?}"
            );
        }
        // Uncategorized (no sort order) first, then category order, newest first inside one.
        assert_eq!(order(LedgerOrder::CategoryNewestFirst), [6, 5, 3, 1, 4, 2]);
        assert_eq!(order(LedgerOrder::Id), [1, 2, 3, 4, 5, 6]);
        let page = |number: u32| -> Vec<i64> {
            let page = Some(LedgerPage { size: 4, number });
            read_page(
                &f,
                &LedgerFilter::default(),
                LedgerOrder::Sort(Date, Asc),
                page,
            )
            .iter()
            .map(|row| row.transaction.id)
            .collect()
        };
        assert_eq!(page(0), [1, 2, 3, 4]);
        assert_eq!(page(1), [5, 6]);
        assert_eq!(page(u32::MAX), Vec::<i64>::new());
    }

    #[test]
    fn totals_group_by_effective_category_in_category_order() {
        let f = fixture("totals");
        let total = |id: Option<i64>, name: Option<&str>, kind, count, cents| LedgerTotal {
            category_id: id,
            name: name.map(Into::into),
            kind,
            count,
            total: Cents::new(cents),
        };
        use CategoryKind::{Income, Spending};
        assert_eq!(
            all_totals(&f, LedgerFilter::default()),
            [
                total(None, None, None, 2, -10000),
                total(Some(1), Some("Housing"), Some(Spending), 1, -1299),
                total(Some(4), Some("Groceries"), Some(Spending), 1, -450),
                total(Some(5), Some("Dining out"), Some(Spending), 1, -450),
                total(Some(19), Some("Paycheck"), Some(Income), 1, 250000),
            ]
        );
        let october_third_on = LedgerFilter {
            from: Some("2026-10-03".into()),
            ..LedgerFilter::default()
        };
        assert_eq!(
            all_totals(&f, october_third_on),
            [
                total(None, None, None, 2, -10000),
                total(Some(5), Some("Dining out"), Some(Spending), 1, -450),
            ]
        );
        // Kind is read live from categories.
        f.exec("UPDATE categories SET kind = 'income' WHERE name = 'Groceries'");
        let groceries = all_totals(&f, LedgerFilter::default())
            .into_iter()
            .find(|t| t.category_id == Some(4))
            .unwrap();
        assert_eq!(groceries.kind, Some(Income));
    }

    #[test]
    fn group_totals_add_up_to_the_sum_of_amounts() {
        use crate::testkit::{MAX_PROPERTY_ROWS, PROPERTY_CENTS, proptest_config};
        use proptest::prelude::*;

        let f = TestDb::new("totals-property");
        // Each row: its amount and an optional user category (Housing, Groceries, Dining out).
        let rows = prop::collection::vec(
            (
                PROPERTY_CENTS,
                prop::option::of(prop::sample::select(vec![1i64, 4, 5])),
            ),
            0..=MAX_PROPERTY_ROWS,
        );
        proptest!(proptest_config(32), |(rows in rows)| {
            f.exec("DELETE FROM transaction_categories; DELETE FROM raw_transactions");
            let pool = f.pool();
            run(async {
                for &(cents, category) in &rows {
                    let id = f.row().amount(Cents::new(cents)).add().await;
                    if let Some(category) = category {
                        sqlx::query(
                            "INSERT INTO transaction_categories \
                             (raw_transaction_id, user_category_id) VALUES (?, ?)",
                        )
                        .bind(id)
                        .bind(category)
                        .execute(&pool)
                        .await
                        .unwrap();
                    }
                }
            });
            let totals = all_totals(&f, LedgerFilter::default());
            let summed = Cents::checked_sum(totals.iter().map(|t| t.total));
            let expected = Cents::checked_sum(rows.iter().map(|&(cents, _)| Cents::new(cents)));
            prop_assert_eq!(summed, expected);
            prop_assert_eq!(totals.iter().map(|t| t.count as usize).sum::<usize>(), rows.len());
        });
    }
}
