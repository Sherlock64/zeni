#[cfg(test)]
use sqlx::Sqlite;
use sqlx::SqliteConnection;

use crate::types::{
    AccountKind, AccountScope, AppError, CategoryFilter, CategoryKind, Cents, LedgerFilter,
    LedgerGroup, LedgerOrder, LedgerPage, LedgerRow, LedgerTotal, LinkStatus, PromptRow, SetBy,
    SetByFilter, SortDirection, Transaction, TransactionFlow, TransactionLine, TransactionSort,
    TransferLinkRow, TransferRow, TransferSide,
};

struct Binds {
    account: Option<i64>,
    from: Option<String>,
    to: Option<String>,
    category_id: Option<i64>,
    uncategorized: Option<&'static str>,
    set_by: Option<&'static str>,
    reviewed: Option<bool>,
    import_id: Option<i64>,
    search: Option<String>,
    kind: Option<AccountKind>,
    owner: Option<String>,
    flow: Option<&'static str>,
    amount: Option<String>,
    description: Option<String>,
}

fn like(text: &str) -> String {
    let escaped = text
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

fn binds(filter: &LedgerFilter) -> Binds {
    let (category_id, uncategorized) = match filter.category {
        Some(CategoryFilter::Id(id)) => (Some(id), None),
        Some(CategoryFilter::MissingCategory) => (None, Some("rowOrLine")),
        Some(CategoryFilter::Uncategorized) => (None, Some("part")),
        None => (None, None),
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
        search: filter.search.as_deref().map(like),
        kind: filter.kind,
        owner: filter.owner.clone(),
        flow: filter.flow.map(|flow| match flow {
            TransactionFlow::Out => "out",
            TransactionFlow::In => "in",
        }),
        amount: filter.amount.clone(),
        description: filter.description.as_deref().map(like),
    }
}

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

pub async fn rows(
    conn: &mut SqliteConnection,
    filter: &LedgerFilter,
    order: LedgerOrder,
    page: Option<LedgerPage>,
) -> Result<Vec<LedgerRow>, AppError> {
    let b = binds(filter);
    let (limit, offset) = page.map_or((i64::MAX, 0), |page| {
        (
            i64::from(page.size),
            i64::from(page.number) * i64::from(page.size),
        )
    });
    let rows = sqlx::query!(
        r#"SELECT r.id AS "id!: i64", r.import_id, r.account_id, a.name AS account_name, r.posted_date, r.amount_cents AS "amount_cents: Cents",
             r.raw_description, r.memo, r.transaction_type,
             r.running_balance_cents AS "running_balance_cents: Cents", r.bank_category,
             e.nickname AS "nickname?: String", e.category_id AS "category_id?: i64",
             c.name AS "category?: String", e.set_by AS "set_by?: SetBy",
             e.reviewed AS "reviewed!: bool", e.note AS "note?: String",
             la.name AS "linked_account?: String",
             (SELECT COUNT(*) FROM transaction_lines l WHERE l.raw_transaction_id = r.id) AS "line_count!: u32",
             (SELECT COUNT(*) FROM attachments t WHERE t.raw_transaction_id = r.id) AS "attachment_count!: u32",
             (SELECT CASE WHEN COUNT(*) = 0 THEN 0 ELSE abs(r.amount_cents) - SUM(l.amount_cents) END
              FROM transaction_lines l WHERE l.raw_transaction_id = r.id) AS "discrepancy_cents!: Cents"
           FROM raw_transactions r
           JOIN accounts a ON a.id = r.account_id
           JOIN effective_categories e ON e.raw_transaction_id = r.id
           LEFT JOIN categories c ON c.id = e.category_id
           LEFT JOIN raw_transactions lr ON lr.id = e.linked_with
           LEFT JOIN accounts la ON la.id = lr.account_id
           WHERE (?1 IS NULL OR r.account_id = ?1)
             AND (?2 IS NULL OR r.posted_date >= ?2)
             AND (?3 IS NULL OR r.posted_date <= ?3)
             AND (?4 IS NULL OR e.category_id = ?4
                  OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.category_id = ?4))
             AND (?5 IS NULL
                  OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.category_id IS NULL)
                  OR (e.category_id IS NULL AND (?5 = 'rowOrLine' OR abs(r.amount_cents) IS NOT
                    (SELECT SUM(l.amount_cents) FROM transaction_lines l WHERE l.raw_transaction_id = r.id))))
             AND (?6 IS NULL OR e.set_by = 'model' OR (?6 = 'modelOrUnset' AND e.set_by IS NULL))
             AND (?7 IS NULL OR e.reviewed = ?7)
             AND (?8 IS NULL OR r.import_id = ?8)
             AND (?9 IS NULL OR e.nickname LIKE ?9 ESCAPE '\' OR r.raw_description LIKE ?9 ESCAPE '\'
                  OR r.memo LIKE ?9 ESCAPE '\' OR e.note LIKE ?9 ESCAPE '\'
                  OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.name LIKE ?9 ESCAPE '\'))
             AND (?10 IS NULL OR a.kind = ?10)
             AND (?11 IS NULL OR a.owner = ?11)
             AND (?12 IS NULL OR (?12 = 'out' AND r.amount_cents < 0) OR (?12 = 'in' AND r.amount_cents > 0))
             AND (?13 IS NULL OR instr(printf('%d.%02d', abs(r.amount_cents) / 100, abs(r.amount_cents) % 100), ?13) > 0)
             AND (?14 IS NULL OR e.nickname LIKE ?14 ESCAPE '\' OR r.raw_description LIKE ?14 ESCAPE '\')
           ORDER BY
             CASE WHEN ?15 = 'accountNameAsc' THEN a.name END COLLATE NOCASE,
             CASE WHEN ?15 = 'accountNameDesc' THEN a.name END COLLATE NOCASE DESC,
             CASE WHEN ?15 = 'accountKindAsc' THEN a.kind END,
             CASE WHEN ?15 = 'accountKindDesc' THEN a.kind END DESC,
             CASE WHEN ?15 = 'ownerAsc' THEN a.owner END COLLATE NOCASE,
             CASE WHEN ?15 = 'ownerDesc' THEN a.owner END COLLATE NOCASE DESC,
             CASE WHEN ?15 = 'category' THEN c.sort_order END,
             CASE WHEN ?15 = 'category' THEN c.id END,
             CASE WHEN ?15 IN ('category', 'dateDesc', 'accountNameAsc', 'accountNameDesc',
               'accountKindAsc', 'accountKindDesc', 'ownerAsc', 'ownerDesc') THEN r.posted_date END DESC,
             CASE WHEN ?15 = 'dateAsc' THEN r.posted_date END,
             CASE WHEN ?15 = 'amountAsc' THEN r.amount_cents END,
             CASE WHEN ?15 = 'amountDesc' THEN r.amount_cents END DESC,
             CASE WHEN ?15 = 'descriptionAsc' THEN COALESCE(e.nickname, r.raw_description) END
               COLLATE NOCASE,
             CASE WHEN ?15 = 'descriptionDesc' THEN COALESCE(e.nickname, r.raw_description) END
               COLLATE NOCASE DESC,
             CASE WHEN ?15 IN ('category', 'dateDesc', 'amountDesc', 'descriptionDesc') THEN r.id END
               DESC,
             r.id
           LIMIT ?16 OFFSET ?17"#,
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
        b.flow,
        b.amount,
        b.description,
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
                linked_account: row.linked_account,
                line_count: row.line_count,
                attachment_count: row.attachment_count,
                discrepancy_cents: row.discrepancy_cents,
            },
            bank_category: row.bank_category,
        })
        .collect())
}

pub async fn lines(
    conn: &mut SqliteConnection,
    transaction_id: i64,
) -> Result<Vec<TransactionLine>, AppError> {
    Ok(sqlx::query_as!(
        TransactionLine,
        r#"SELECT name, amount_cents AS "amount_cents: Cents", category_id
           FROM transaction_lines WHERE raw_transaction_id = ? ORDER BY position"#,
        transaction_id,
    )
    .fetch_all(conn)
    .await?)
}

pub async fn transfer_row(
    conn: &mut SqliteConnection,
    id: i64,
) -> Result<Option<TransferRow>, AppError> {
    Ok(sqlx::query_as!(
        TransferRow,
        r#"SELECT id, account_id, posted_date, amount_cents AS "amount: Cents"
           FROM raw_transactions WHERE id = ?"#,
        id,
    )
    .fetch_optional(conn)
    .await?)
}

pub async fn transfer_pool(
    conn: &mut SqliteConnection,
    first_id: i64,
    last_id: i64,
) -> Result<Vec<TransferRow>, AppError> {
    Ok(sqlx::query_as!(
        TransferRow,
        r#"SELECT DISTINCT r.id AS "id!", r.account_id AS "account_id!", r.posted_date AS "posted_date!",
             r.amount_cents AS "amount!: Cents"
           FROM raw_transactions n
           JOIN raw_transactions r ON r.amount_cents IN (n.amount_cents, -n.amount_cents)
             AND r.posted_date BETWEEN date(n.posted_date, '-2 days') AND date(n.posted_date, '+2 days')
           WHERE n.id BETWEEN ?1 AND ?2 AND n.amount_cents <> 0
             AND NOT EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = n.id)
             AND NOT EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id)
           ORDER BY r.id"#,
        first_id,
        last_id,
    )
    .fetch_all(conn)
    .await?)
}

pub async fn transfer_links(
    conn: &mut SqliteConnection,
    status: LinkStatus,
    page: LedgerPage,
) -> Result<Vec<TransferLinkRow>, AppError> {
    let limit = i64::from(page.size);
    let offset = i64::from(page.number) * limit;
    let rows = sqlx::query!(
        r#"SELECT l.id AS "id!: i64", i.amount_cents AS "amount_cents: Cents",
             oa.name AS from_account, o.posted_date AS from_date,
             COALESCE(oe.nickname, o.raw_description) AS "from_description!: String",
             ia.name AS to_account, i.posted_date AS to_date,
             COALESCE(ie.nickname, i.raw_description) AS "to_description!: String"
           FROM transfer_links l
           JOIN raw_transactions o ON o.id = l.outflow_id
           JOIN accounts oa ON oa.id = o.account_id
           JOIN effective_categories oe ON oe.raw_transaction_id = o.id
           JOIN raw_transactions i ON i.id = l.inflow_id
           JOIN accounts ia ON ia.id = i.account_id
           JOIN effective_categories ie ON ie.raw_transaction_id = i.id
           WHERE l.status = ?1
           ORDER BY o.posted_date DESC, o.id DESC, l.id DESC
           LIMIT ?2 OFFSET ?3"#,
        status,
        limit,
        offset,
    )
    .fetch_all(conn)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| TransferLinkRow {
            id: row.id,
            amount_cents: row.amount_cents,
            from: TransferSide {
                account_name: row.from_account,
                posted_date: row.from_date,
                description: row.from_description,
            },
            to: TransferSide {
                account_name: row.to_account,
                posted_date: row.to_date,
                description: row.to_description,
            },
        })
        .collect())
}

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
             AND (?4 IS NULL OR e.category_id = ?4
                  OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.category_id = ?4))
             AND (?5 IS NULL
                  OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.category_id IS NULL)
                  OR (e.category_id IS NULL AND (?5 = 'rowOrLine' OR abs(r.amount_cents) IS NOT
                    (SELECT SUM(l.amount_cents) FROM transaction_lines l WHERE l.raw_transaction_id = r.id))))
             AND (?6 IS NULL OR e.set_by = 'model' OR (?6 = 'modelOrUnset' AND e.set_by IS NULL))
             AND (?7 IS NULL OR e.reviewed = ?7)
             AND (?8 IS NULL OR r.import_id = ?8)
             AND (?9 IS NULL OR e.nickname LIKE ?9 ESCAPE '\' OR r.raw_description LIKE ?9 ESCAPE '\'
                  OR r.memo LIKE ?9 ESCAPE '\' OR e.note LIKE ?9 ESCAPE '\'
                  OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.name LIKE ?9 ESCAPE '\'))
             AND (?10 IS NULL OR a.kind = ?10)
             AND (?11 IS NULL OR a.owner = ?11)
             AND (?12 IS NULL OR (?12 = 'out' AND r.amount_cents < 0) OR (?12 = 'in' AND r.amount_cents > 0))
             AND (?13 IS NULL OR instr(printf('%d.%02d', abs(r.amount_cents) / 100, abs(r.amount_cents) % 100), ?13) > 0)
             AND (?14 IS NULL OR e.nickname LIKE ?14 ESCAPE '\' OR r.raw_description LIKE ?14 ESCAPE '\')"#,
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
        b.flow,
        b.amount,
        b.description,
    )
    .fetch_one(conn)
    .await?)
}

pub async fn totals(
    conn: &mut SqliteConnection,
    filter: &LedgerFilter,
    group: LedgerGroup,
) -> Result<Vec<LedgerTotal>, AppError> {
    let b = binds(filter);
    let by_account = group == LedgerGroup::AccountAndCategory;
    Ok(sqlx::query_as!(
        LedgerTotal,
        r#"SELECT CASE WHEN ?15 THEN r.account_id END AS "account_id?: i64", c.id AS "category_id?: i64", c.name AS "name?: String",
             c.kind AS "kind?: CategoryKind", COUNT(DISTINCT r.id) AS "count!: u32",
             SUM(x.amount_cents) AS "total!: Cents"
           FROM raw_transactions r
           JOIN accounts a ON a.id = r.account_id
           JOIN effective_categories e ON e.raw_transaction_id = r.id
           JOIN (
             SELECT r2.id AS rid, r2.amount_cents AS amount_cents, e2.category_id AS category_id
             FROM raw_transactions r2
             JOIN effective_categories e2 ON e2.raw_transaction_id = r2.id
             WHERE NOT EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r2.id)
             UNION ALL
             SELECT l.raw_transaction_id, l.amount_cents * (CASE WHEN r2.amount_cents < 0 THEN -1 ELSE 1 END), l.category_id
             FROM transaction_lines l JOIN raw_transactions r2 ON r2.id = l.raw_transaction_id
             UNION ALL
             SELECT r2.id, r2.amount_cents - SUM(l.amount_cents) * (CASE WHEN r2.amount_cents < 0 THEN -1 ELSE 1 END), e2.category_id
             FROM raw_transactions r2
             JOIN effective_categories e2 ON e2.raw_transaction_id = r2.id
             JOIN transaction_lines l ON l.raw_transaction_id = r2.id
             GROUP BY r2.id
             HAVING abs(r2.amount_cents) <> SUM(l.amount_cents)
           ) x ON x.rid = r.id
           LEFT JOIN categories c ON c.id = x.category_id
           WHERE (?1 IS NULL OR r.account_id = ?1)
             AND (?2 IS NULL OR r.posted_date >= ?2)
             AND (?3 IS NULL OR r.posted_date <= ?3)
             AND (?4 IS NULL OR e.category_id = ?4
              OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.category_id = ?4))
             AND (?5 IS NULL
              OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.category_id IS NULL)
              OR (e.category_id IS NULL AND (?5 = 'rowOrLine' OR abs(r.amount_cents) IS NOT
                (SELECT SUM(l.amount_cents) FROM transaction_lines l WHERE l.raw_transaction_id = r.id))))
             AND (?6 IS NULL OR e.set_by = 'model' OR (?6 = 'modelOrUnset' AND e.set_by IS NULL))
             AND (?7 IS NULL OR e.reviewed = ?7)
             AND (?8 IS NULL OR r.import_id = ?8)
             AND (?9 IS NULL OR e.nickname LIKE ?9 ESCAPE '\' OR r.raw_description LIKE ?9 ESCAPE '\'
                  OR r.memo LIKE ?9 ESCAPE '\' OR e.note LIKE ?9 ESCAPE '\'
              OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.raw_transaction_id = r.id AND l.name LIKE ?9 ESCAPE '\'))
             AND (?10 IS NULL OR a.kind = ?10)
             AND (?11 IS NULL OR a.owner = ?11)
             AND (?12 IS NULL OR (?12 = 'out' AND r.amount_cents < 0) OR (?12 = 'in' AND r.amount_cents > 0))
             AND (?13 IS NULL OR instr(printf('%d.%02d', abs(r.amount_cents) / 100, abs(r.amount_cents) % 100), ?13) > 0)
             AND (?14 IS NULL OR e.nickname LIKE ?14 ESCAPE '\' OR r.raw_description LIKE ?14 ESCAPE '\')
           GROUP BY CASE WHEN ?15 THEN r.account_id END, c.id
           ORDER BY 1, c.sort_order"#,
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
        b.flow,
        b.amount,
        b.description,
        by_account,
    )
    .fetch_all(conn)
    .await?)
}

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

    #[test]
    fn transfer_matching_looks_amounts_up_by_index() {
        let f = TestDb::new("transfer-amount-index");
        let plan: Vec<(i64, i64, i64, String)> = run(sqlx::query_as(
            "EXPLAIN QUERY PLAN SELECT r.id FROM raw_transactions n JOIN raw_transactions r
             ON r.amount_cents IN (n.amount_cents, -n.amount_cents)
             AND r.posted_date BETWEEN date(n.posted_date, '-2 days') AND date(n.posted_date, '+2 days')
             WHERE n.id BETWEEN 1 AND 500",
        )
        .fetch_all(&f.pool()))
        .unwrap();
        assert!(
            plan.iter()
                .any(|step| step.3.contains("raw_transactions_amount")),
            "{plan:?}"
        );
    }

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
            (Description, Asc, [6, 4, 1, 2, 3, 5]),
            (Description, Desc, [5, 3, 2, 1, 4, 6]),
        ] {
            assert_eq!(
                order(LedgerOrder::Sort(sort, direction)),
                expected,
                "{sort:?} {direction:?}"
            );
        }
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
    fn a_covered_split_is_missing_a_category_but_not_uncategorized_in_rows_count_and_totals() {
        let f = fixture("covered-split-filters");
        f.exec(
            "INSERT INTO transaction_lines \
             (raw_transaction_id, position, name, amount_cents, category_id) \
             VALUES (5, 0, 'All', 8000, 4)",
        );
        let category = |category: CategoryFilter| LedgerFilter {
            category: Some(category),
            ..LedgerFilter::default()
        };
        let summed = |filter: LedgerFilter| -> Vec<_> {
            all_totals(&f, filter)
                .into_iter()
                .map(|t| (t.category_id, t.count, t.total.get()))
                .collect()
        };

        assert_eq!(ids(&f, category(CategoryFilter::Uncategorized)), [6]);
        assert_eq!(
            summed(category(CategoryFilter::Uncategorized)),
            [(None, 1, -2000)]
        );
        assert_eq!(ids(&f, category(CategoryFilter::MissingCategory)), [5, 6]);
        assert_eq!(
            summed(category(CategoryFilter::MissingCategory)),
            [(None, 1, -2000), (Some(4), 1, -8000)]
        );
    }

    #[test]
    fn totals_group_by_effective_category_in_category_order() {
        let f = fixture("totals");
        let total = |id: Option<i64>, name: Option<&str>, kind, count, cents| LedgerTotal {
            category_id: id,
            account_id: None,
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
        f.exec("UPDATE categories SET kind = 'income' WHERE name = 'Groceries'");
        let groceries = all_totals(&f, LedgerFilter::default())
            .into_iter()
            .find(|t| t.category_id == Some(4))
            .unwrap();
        assert_eq!(groceries.kind, Some(Income));
    }

    #[test]
    fn totals_by_account_and_category_follow_the_filter_and_split_lines() {
        let f = two_accounts("account-category");
        f.exec(
            "INSERT INTO transaction_lines \
             (raw_transaction_id, position, name, amount_cents, category_id) \
             VALUES (1, 0, 'Part', 100, 5)",
        );
        let by_account = |filter: LedgerFilter| {
            let mut got: Vec<_> = with_conn(&f, |mut conn| async move {
                totals(&mut conn, &filter, LedgerGroup::AccountAndCategory).await
            })
            .into_iter()
            .map(|t| (t.account_id, t.category_id, t.count, t.total.get()))
            .collect();
            got.sort();
            got
        };
        assert_eq!(
            by_account(LedgerFilter::default()),
            [
                (Some(1), None, 2, -10000),
                (Some(1), Some(1), 1, -1299),
                (Some(1), Some(4), 1, -350),
                (Some(1), Some(5), 2, -550),
                (Some(1), Some(19), 1, 250000),
                (Some(2), Some(4), 1, -1),
            ]
        );
        let october_third_on = LedgerFilter {
            from: Some("2026-10-03".into()),
            ..LedgerFilter::default()
        };
        assert_eq!(
            by_account(october_third_on),
            [
                (Some(1), None, 2, -10000),
                (Some(1), Some(5), 1, -450),
                (Some(2), Some(4), 1, -1),
            ]
        );
    }

    #[test]
    fn group_totals_add_up_to_the_sum_of_amounts() {
        use crate::testkit::{MAX_PROPERTY_ROWS, PROPERTY_CENTS, proptest_config};
        use proptest::prelude::*;

        let f = TestDb::new("totals-property");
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
