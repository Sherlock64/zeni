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
