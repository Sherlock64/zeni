//! The ledger: every read of transactions with their effective categories (rows, totals, count),
//! under one filter and one account scope.
//!
//! Each read is fixed SQL checked at compile time against `.sqlx`. `rows`, `count` and `totals`
//! repeat one FROM and WHERE block (`query!` takes one literal): change all three together.
//! Every filter is a nullable bind: `?n IS NULL` turns it off.

#[cfg(test)]
use sqlx::Sqlite;
use sqlx::SqliteConnection;

use crate::types::{
    AccountKind, AccountScope, AppError, CategoryFilter, CategoryKind, Cents, LedgerFilter,
    LedgerGroup, LedgerOrder, LedgerPage, LedgerRow, LedgerTotal, PromptRow, SetBy, SetByFilter,
    SortDirection, Transaction, TransactionSort,
};

/// The account every import goes into: the first one added; `None` before any.
pub async fn import_account(conn: &mut SqliteConnection) -> Result<Option<i64>, AppError> {
    Ok(
        sqlx::query_scalar!(r#"SELECT MIN(id) AS "id?: i64" FROM accounts"#)
            .fetch_one(conn)
            .await?,
    )
}

/// The filter as bind values, in the `?1`-`?11` order every ledger query uses.
struct Binds {
    /// `None` reads every account.
    account: Option<i64>,
    from: Option<String>,
    to: Option<String>,
    category_id: Option<i64>,
    uncategorized: bool,
    /// `'model'` or `'modelOrUnset'`.
    set_by: Option<&'static str>,
    reviewed: Option<bool>,
    import_id: Option<i64>,
    /// A LIKE pattern matching the search text literally.
    search: Option<String>,
    kind: Option<AccountKind>,
    owner: Option<String>,
}

fn binds(filter: &LedgerFilter) -> Binds {
    let (category_id, uncategorized) = match filter.category {
        Some(CategoryFilter::Id(id)) => (Some(id), false),
        Some(CategoryFilter::Uncategorized) => (None, true),
        None => (None, false),
    };
    Binds {
        account: match filter.scope {
            AccountScope::All => None,
            AccountScope::One(id) => Some(id),
        },
        from: filter.from.clone(),
        to: filter.to.clone(),
        category_id,
        uncategorized,
        set_by: filter.set_by.map(|set_by| match set_by {
            SetByFilter::Model => "model",
            SetByFilter::ModelOrUnset => "modelOrUnset",
        }),
        reviewed: filter.reviewed,
        import_id: filter.import_id,
        search: filter.search.as_ref().map(|search| {
            let escaped = search
                .replace('\\', "\\\\")
                .replace('%', "\\%")
                .replace('_', "\\_");
            format!("%{escaped}%")
        }),
        kind: filter.kind,
        owner: filter.owner.clone(),
    }
}

/// The `?12` value that picks the ORDER BY terms in `rows`.
fn order_key(order: LedgerOrder) -> &'static str {
    use SortDirection::{Asc, Desc};
    use TransactionSort::{AccountKind, AccountName, Amount, Date, Description, Owner};
    match order {
        LedgerOrder::Id => "id",
        LedgerOrder::CategoryNewestFirst => "category",
        LedgerOrder::Sort(Date, Asc) => "dateAsc",
        LedgerOrder::Sort(Date, Desc) => "dateDesc",
        LedgerOrder::Sort(Amount, Asc) => "amountAsc",
        LedgerOrder::Sort(Amount, Desc) => "amountDesc",
        LedgerOrder::Sort(Description, Asc) => "descriptionAsc",
        LedgerOrder::Sort(Description, Desc) => "descriptionDesc",
        LedgerOrder::Sort(AccountName, Asc) => "accountNameAsc",
        LedgerOrder::Sort(AccountName, Desc) => "accountNameDesc",
        LedgerOrder::Sort(AccountKind, Asc) => "accountKindAsc",
        LedgerOrder::Sort(AccountKind, Desc) => "accountKindDesc",
        LedgerOrder::Sort(Owner, Asc) => "ownerAsc",
        LedgerOrder::Sort(Owner, Desc) => "ownerDesc",
    }
}

/// The rows `filter` takes, in `order`, all or one `page`.
pub async fn rows(
    conn: &mut SqliteConnection,
    filter: &LedgerFilter,
    order: LedgerOrder,
    page: Option<LedgerPage>,
) -> Result<Vec<LedgerRow>, AppError> {
    let b = binds(filter);
    // u32 * u32 always fits in i64. No page reads every row: i64::MAX is SQLite's largest LIMIT.
    let (limit, offset) = page.map_or((i64::MAX, 0), |page| {
        (
            i64::from(page.size),
            i64::from(page.number) * i64::from(page.size),
        )
    });
    // Inactive CASE terms are NULL for every row, so only the chosen order's terms sort.
    // LIKE is case-insensitive for ASCII only (SQLite without ICU).
    let rows = sqlx::query!(
        r#"SELECT r.id, r.import_id, r.account_id, a.name AS account_name, r.posted_date, r.amount_cents AS "amount_cents: Cents",
             r.raw_description, r.memo, r.transaction_type,
             r.running_balance_cents AS "running_balance_cents: Cents", r.bank_category,
             e.nickname AS "nickname?: String", e.category_id AS "category_id?: i64",
             c.name AS "category?: String", e.set_by AS "set_by?: SetBy",
             e.reviewed AS "reviewed!: bool", e.note AS "note?: String"
           FROM raw_transactions r
           JOIN accounts a ON a.id = r.account_id
           JOIN effective_categories e ON e.raw_transaction_id = r.id
           LEFT JOIN categories c ON c.id = e.category_id
           WHERE (?1 IS NULL OR r.account_id = ?1)
             AND (?2 IS NULL OR r.posted_date >= ?2)
             AND (?3 IS NULL OR r.posted_date <= ?3)
             AND (?4 IS NULL OR e.category_id = ?4)
             AND (NOT ?5 OR e.category_id IS NULL)
             AND (?6 IS NULL OR e.set_by = 'model' OR (?6 = 'modelOrUnset' AND e.set_by IS NULL))
             AND (?7 IS NULL OR e.reviewed = ?7)
             AND (?8 IS NULL OR r.import_id = ?8)
             AND (?9 IS NULL OR e.nickname LIKE ?9 ESCAPE '\' OR r.raw_description LIKE ?9 ESCAPE '\'
                  OR r.memo LIKE ?9 ESCAPE '\' OR e.note LIKE ?9 ESCAPE '\')
             AND (?10 IS NULL OR a.kind = ?10)
             AND (?11 IS NULL OR a.owner = ?11)
           ORDER BY
             CASE WHEN ?12 = 'accountNameAsc' THEN a.name END COLLATE NOCASE,
             CASE WHEN ?12 = 'accountNameDesc' THEN a.name END COLLATE NOCASE DESC,
             CASE WHEN ?12 = 'accountKindAsc' THEN a.kind END,
             CASE WHEN ?12 = 'accountKindDesc' THEN a.kind END DESC,
             CASE WHEN ?12 = 'ownerAsc' THEN a.owner END COLLATE NOCASE,
             CASE WHEN ?12 = 'ownerDesc' THEN a.owner END COLLATE NOCASE DESC,
             CASE WHEN ?12 = 'category' THEN c.sort_order END,
             CASE WHEN ?12 = 'category' THEN c.id END,
             CASE WHEN ?12 IN ('category', 'dateDesc', 'accountNameAsc', 'accountNameDesc',
               'accountKindAsc', 'accountKindDesc', 'ownerAsc', 'ownerDesc') THEN r.posted_date END DESC,
             CASE WHEN ?12 = 'dateAsc' THEN r.posted_date END,
             CASE WHEN ?12 = 'amountAsc' THEN r.amount_cents END,
             CASE WHEN ?12 = 'amountDesc' THEN r.amount_cents END DESC,
             CASE WHEN ?12 = 'descriptionAsc' THEN COALESCE(e.nickname, r.raw_description) END
               COLLATE NOCASE,
             CASE WHEN ?12 = 'descriptionDesc' THEN COALESCE(e.nickname, r.raw_description) END
               COLLATE NOCASE DESC,
             CASE WHEN ?12 IN ('category', 'dateDesc', 'amountDesc', 'descriptionDesc') THEN r.id END
               DESC,
             r.id
           LIMIT ?13 OFFSET ?14"#,
        b.account,
        b.from,
        b.to,
        b.category_id,
        b.uncategorized,
        b.set_by,
        b.reviewed,
        b.import_id,
        b.search,
        b.kind,
        b.owner,
        order_key(order),
        limit,
        offset,
    )
    .fetch_all(conn)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| LedgerRow {
            transaction: Transaction {
                id: row.id,
                import_id: row.import_id,
                account_id: row.account_id,
                account_name: row.account_name,
                posted_date: row.posted_date,
                amount_cents: row.amount_cents,
                description: row.raw_description,
                memo: row.memo,
                transaction_type: row.transaction_type,
                running_balance_cents: row.running_balance_cents,
                nickname: row.nickname,
                category_id: row.category_id,
                category: row.category,
                set_by: row.set_by,
                reviewed: row.reviewed,
                note: row.note,
            },
            bank_category: row.bank_category,
        })
        .collect())
}

/// How many rows `filter` takes.
pub async fn count(conn: &mut SqliteConnection, filter: &LedgerFilter) -> Result<u32, AppError> {
    let b = binds(filter);
    Ok(sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "count!: u32"
           FROM raw_transactions r
           JOIN accounts a ON a.id = r.account_id
           JOIN effective_categories e ON e.raw_transaction_id = r.id
           LEFT JOIN categories c ON c.id = e.category_id
           WHERE (?1 IS NULL OR r.account_id = ?1)
             AND (?2 IS NULL OR r.posted_date >= ?2)
             AND (?3 IS NULL OR r.posted_date <= ?3)
             AND (?4 IS NULL OR e.category_id = ?4)
             AND (NOT ?5 OR e.category_id IS NULL)
             AND (?6 IS NULL OR e.set_by = 'model' OR (?6 = 'modelOrUnset' AND e.set_by IS NULL))
             AND (?7 IS NULL OR e.reviewed = ?7)
             AND (?8 IS NULL OR r.import_id = ?8)
             AND (?9 IS NULL OR e.nickname LIKE ?9 ESCAPE '\' OR r.raw_description LIKE ?9 ESCAPE '\'
                  OR r.memo LIKE ?9 ESCAPE '\' OR e.note LIKE ?9 ESCAPE '\')
             AND (?10 IS NULL OR a.kind = ?10)
             AND (?11 IS NULL OR a.owner = ?11)"#,
        b.account,
        b.from,
        b.to,
        b.category_id,
        b.uncategorized,
        b.set_by,
        b.reviewed,
        b.import_id,
        b.search,
        b.kind,
        b.owner,
    )
    .fetch_one(conn)
    .await?)
}

/// Row count and summed amount of the rows `filter` takes, per `group`.
pub async fn totals(
    conn: &mut SqliteConnection,
    filter: &LedgerFilter,
    group: LedgerGroup,
) -> Result<Vec<LedgerTotal>, AppError> {
    let b = binds(filter);
    match group {
        // A NULL category id is the uncategorized group; kind is read live from categories.
        LedgerGroup::Category => Ok(sqlx::query_as!(
            LedgerTotal,
            r#"SELECT c.id AS "category_id?: i64", c.name AS "name?: String",
                 c.kind AS "kind?: CategoryKind", COUNT(*) AS "count!: u32",
                 SUM(r.amount_cents) AS "total!: Cents"
               FROM raw_transactions r
               JOIN accounts a ON a.id = r.account_id
               JOIN effective_categories e ON e.raw_transaction_id = r.id
               LEFT JOIN categories c ON c.id = e.category_id
               WHERE (?1 IS NULL OR r.account_id = ?1)
                 AND (?2 IS NULL OR r.posted_date >= ?2)
                 AND (?3 IS NULL OR r.posted_date <= ?3)
                 AND (?4 IS NULL OR e.category_id = ?4)
                 AND (NOT ?5 OR e.category_id IS NULL)
                 AND (?6 IS NULL OR e.set_by = 'model' OR (?6 = 'modelOrUnset' AND e.set_by IS NULL))
                 AND (?7 IS NULL OR e.reviewed = ?7)
                 AND (?8 IS NULL OR r.import_id = ?8)
                 AND (?9 IS NULL OR e.nickname LIKE ?9 ESCAPE '\' OR r.raw_description LIKE ?9 ESCAPE '\'
                      OR r.memo LIKE ?9 ESCAPE '\' OR e.note LIKE ?9 ESCAPE '\')
                 AND (?10 IS NULL OR a.kind = ?10)
                 AND (?11 IS NULL OR a.owner = ?11)
               GROUP BY c.id
               ORDER BY c.sort_order"#,
            b.account,
            b.from,
            b.to,
            b.category_id,
            b.uncategorized,
            b.set_by,
            b.reviewed,
            b.import_id,
            b.search,
            b.kind,
            b.owner,
        )
        .fetch_all(conn)
        .await?),
    }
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{TestDb, run};
    use std::future::Future;

    use sqlx::pool::PoolConnection;

    use crate::types::{AccountKind, CategoryKind, Cents, SetBy};

    /// Rows 1-6 in the first account (row 6 in its second import); the second account is empty.
    /// Row 1: user Groceries (4) over a model answer, note, nickname "Morning Brew" (no default).
    /// Row 2: model Paycheck (19), unreviewed; its nickname is disabled.
    /// Row 3: nickname "Rent Co" default Housing (1) over a model answer; a note with no user category.
    /// Row 4: model Dining out (5), reviewed. Rows 5 and 6: uncategorized.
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
             (4, NULL, 5, 1, NULL);",
        );
        f
    }

    /// The fixture plus row 7 in the second account, user Groceries.
    fn two_accounts(name: &str) -> TestDb {
        let f = fixture(name);
        f.row()
            .id(7)
            .account(2)
            .date("2026-10-04")
            .amount(Cents::new(-1))
            .desc("Coffee elsewhere")
            .insert();
        f.exec("INSERT INTO transaction_categories (raw_transaction_id, user_category_id) VALUES (7, 4)");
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
    fn import_account_is_the_lowest_account_id() {
        let f = TestDb::empty("scope");
        let first =
            |f: &TestDb| with_conn(f, |mut conn| async move { import_account(&mut conn).await });
        assert_eq!(first(&f), None);
        f.account("Checking");
        f.account("Savings");
        assert_eq!(first(&f), Some(1));
        // Before any account, every read is empty.
        let empty = TestDb::empty("scope-empty");
        assert!(ids(&empty, LedgerFilter::default()).is_empty());
        assert!(all_totals(&empty, LedgerFilter::default()).is_empty());
    }

    #[test]
    fn default_scope_reads_every_account() {
        let f = two_accounts("accounts");
        assert_eq!(ids(&f, LedgerFilter::default()), [1, 2, 3, 4, 5, 6, 7]);
        let groceries = all_totals(&f, LedgerFilter::default())
            .into_iter()
            .find(|t| t.category_id == Some(4))
            .unwrap();
        assert_eq!((groceries.count, groceries.total), (2, Cents::new(-451)));
    }

    #[test]
    fn one_account_scope_reads_only_that_account() {
        let f = two_accounts("one-account");
        let one = |id| LedgerFilter {
            scope: AccountScope::One(id),
            ..LedgerFilter::default()
        };
        assert_eq!(ids(&f, one(1)), [1, 2, 3, 4, 5, 6]);
        assert_eq!(ids(&f, one(2)), [7]);
        assert!(ids(&f, one(99)).is_empty());
        let groceries = all_totals(&f, one(1))
            .into_iter()
            .find(|t| t.category_id == Some(4))
            .unwrap();
        assert_eq!((groceries.count, groceries.total), (1, Cents::new(-450)));
    }

    #[test]
    fn ledger_filters_by_kind_and_owner_in_rows_count_and_totals() {
        let f = two_accounts("kind-owner");
        f.exec("UPDATE accounts SET kind = 'savings', owner = '' WHERE id = 2");
        let filter = |kind: Option<AccountKind>, owner: Option<&str>| LedgerFilter {
            kind,
            owner: owner.map(Into::into),
            ..LedgerFilter::default()
        };
        // `ids` checks rows and count together.
        let first = vec![1, 2, 3, 4, 5, 6];
        for (kind, owner, expected) in [
            (Some(AccountKind::Checking), None, first.clone()),
            (Some(AccountKind::Savings), None, vec![7]),
            (None, Some("Me"), first),
            (None, Some(""), vec![7]),
            (Some(AccountKind::Savings), Some("Me"), vec![]),
        ] {
            assert_eq!(ids(&f, filter(kind, owner)), expected, "{kind:?} {owner:?}");
        }
        for only_second in [
            filter(Some(AccountKind::Savings), None),
            filter(None, Some("")),
        ] {
            let totals: Vec<_> = all_totals(&f, only_second)
                .into_iter()
                .map(|t| (t.category_id, t.count, t.total))
                .collect();
            assert_eq!(totals, [(Some(4), 1, Cents::new(-1))]);
        }
    }

    #[test]
    fn rows_carry_their_account_id_and_name() {
        let f = two_accounts("row-account");
        let got: Vec<_> = read(&f, &LedgerFilter::default(), LedgerOrder::Id)
            .into_iter()
            .map(|row| (row.transaction.account_id, row.transaction.account_name))
            .collect();
        let mut expected = vec![(1, "Checking".to_string()); 6];
        expected.push((2, "Savings".to_string()));
        assert_eq!(got, expected);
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
