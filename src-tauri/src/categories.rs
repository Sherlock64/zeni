use sqlx::sqlite::SqliteRow;
use sqlx::{Row, SqliteConnection};

use crate::types::{
    AppError, AppState, Category, CategoryKind, DeleteCategoryRequest, NewCategory,
    ReorderCategoriesRequest, UpdateCategoryRequest,
};
use crate::{jobs, security};

const MAX_NAME_CHARS: usize = 40;
const MAX_DESCRIPTION_CHARS: usize = 200;

macro_rules! select {
    ($clause:literal) => {
        concat!(
            "SELECT c.id, c.name, c.description, c.kind, c.sort_order, c.built_in, c.card_payment, \
             COALESCE(r.n, 0) AS row_count, \
             (SELECT COUNT(*) FROM nicknames WHERE default_category_id = c.id) AS nickname_count, \
             (SELECT COUNT(DISTINCT month) FROM budget_bills WHERE category_id = c.id) AS budget_month_count \
             FROM categories c LEFT JOIN (SELECT category_id, COUNT(*) AS n \
             FROM (SELECT raw_transaction_id, category_id FROM effective_categories UNION SELECT raw_transaction_id, category_id FROM transaction_lines) GROUP BY category_id) r ON r.category_id = c.id ",
            $clause
        )
    };
}

fn category(row: SqliteRow) -> Result<Category, AppError> {
    Ok(Category {
        id: row.try_get("id")?,
        name: row.try_get("name")?,
        description: row.try_get("description")?,
        kind: row.try_get("kind")?,
        sort_order: row.try_get("sort_order")?,
        row_count: row.try_get("row_count")?,
        nickname_count: row.try_get("nickname_count")?,
        budget_month_count: row.try_get("budget_month_count")?,
        built_in: row.try_get("built_in")?,
        card_payment: row.try_get("card_payment")?,
    })
}

fn not_found() -> AppError {
    AppError::NotFound("That category no longer exists.".into())
}

async fn validate<'a>(
    conn: &mut SqliteConnection,
    id: Option<i64>,
    name: &'a str,
    description: &'a str,
) -> Result<(&'a str, &'a str), AppError> {
    let (name, description) = (name.trim(), description.trim());
    if name.is_empty() {
        return Err(AppError::Validation("Enter a category name.".into()));
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(AppError::Validation(format!(
            "Use at most {MAX_NAME_CHARS} characters."
        )));
    }
    if description.chars().count() > MAX_DESCRIPTION_CHARS {
        return Err(AppError::Validation(format!(
            "Use at most {MAX_DESCRIPTION_CHARS} characters."
        )));
    }
    let taken: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM categories WHERE name = ? AND id IS NOT ?)",
    )
    .bind(name)
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    if taken {
        return Err(AppError::Validation(format!(
            "A category named {name} already exists."
        )));
    }
    Ok((name, description))
}

async fn by_id(conn: &mut SqliteConnection, id: i64) -> Result<Category, AppError> {
    let row = sqlx::query(select!("WHERE c.id = ?"))
        .bind(id)
        .fetch_optional(conn)
        .await?
        .ok_or_else(not_found)?;
    category(row)
}

async fn exists(conn: &mut SqliteConnection, id: i64) -> Result<(), AppError> {
    let found: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM categories WHERE id = ?)")
        .bind(id)
        .fetch_one(conn)
        .await?;
    if found { Ok(()) } else { Err(not_found()) }
}

pub async fn list(state: &AppState) -> Result<Vec<Category>, AppError> {
    sqlx::query(select!("ORDER BY c.sort_order, c.id"))
        .fetch_all(&security::pool(state)?)
        .await?
        .into_iter()
        .map(category)
        .collect()
}

pub async fn add(state: &AppState, request: NewCategory) -> Result<Category, AppError> {
    jobs::refuse_while_categorizing(&state.jobs)?;
    let mut tx = security::pool(state)?.begin().await?;
    let (name, description) = validate(&mut tx, None, &request.name, &request.description).await?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO categories (name, description, kind, card_payment, sort_order) \
         VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories)) RETURNING id",
    )
    .bind(name)
    .bind(description)
    .bind(request.kind)
    .bind(request.card_payment && request.kind == CategoryKind::Transfer)
    .fetch_one(&mut *tx)
    .await?;
    let added = by_id(&mut tx, id).await?;
    tx.commit().await?;
    Ok(added)
}

pub async fn update(
    state: &AppState,
    request: UpdateCategoryRequest,
) -> Result<Category, AppError> {
    jobs::refuse_while_categorizing(&state.jobs)?;
    let mut tx = security::pool(state)?.begin().await?;
    refuse_built_in(&mut tx, request.id).await?;
    let (name, description) = validate(
        &mut tx,
        Some(request.id),
        &request.name,
        &request.description,
    )
    .await?;
    let updated = sqlx::query(
        "UPDATE categories SET name = ?, description = ?, kind = ?, card_payment = ? WHERE id = ?",
    )
    .bind(name)
    .bind(description)
    .bind(request.kind)
    .bind(request.card_payment && request.kind == CategoryKind::Transfer)
    .bind(request.id)
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(not_found());
    }
    let category = by_id(&mut tx, request.id).await?;
    tx.commit().await?;
    Ok(category)
}

async fn refuse_built_in(conn: &mut SqliteConnection, id: i64) -> Result<(), AppError> {
    let built_in: Option<String> =
        sqlx::query_scalar("SELECT name FROM categories WHERE id = ? AND built_in = 1")
            .bind(id)
            .fetch_optional(conn)
            .await?;
    match built_in {
        Some(name) => Err(AppError::Validation(format!(
            "{name} is built in and cannot be changed."
        ))),
        None => Ok(()),
    }
}

async fn refuse_transfer(conn: &mut SqliteConnection, id: i64) -> Result<(), AppError> {
    let transfer: Option<String> = sqlx::query_scalar(
        "SELECT name FROM categories WHERE id = ? AND built_in = 1 AND kind = 'transfer'",
    )
    .bind(id)
    .fetch_optional(conn)
    .await?;
    match transfer {
        Some(name) => Err(AppError::Validation(format!(
            "{name} is built in and cannot be changed."
        ))),
        None => Ok(()),
    }
}

pub async fn reorder(
    state: &AppState,
    request: ReorderCategoriesRequest,
) -> Result<Vec<Category>, AppError> {
    jobs::refuse_while_categorizing(&state.jobs)?;
    let pool = security::pool(state)?;
    let mut tx = pool.begin().await?;
    let stored: Vec<i64> = sqlx::query_scalar("SELECT id FROM categories ORDER BY id")
        .fetch_all(&mut *tx)
        .await?;
    let mut given = request.ids.clone();
    given.sort_unstable();
    if given != stored {
        return Err(AppError::Validation(
            "Reorder must list every category once.".into(),
        ));
    }
    for (position, id) in (1_u32..).zip(&request.ids) {
        sqlx::query("UPDATE categories SET sort_order = ? WHERE id = ?")
            .bind(position)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    list(state).await
}

pub async fn delete(state: &AppState, request: DeleteCategoryRequest) -> Result<(), AppError> {
    jobs::refuse_while_categorizing(&state.jobs)?;
    if request.replacement_id == Some(request.id) {
        return Err(AppError::Validation(
            "Pick a different category to move them to.".into(),
        ));
    }
    let mut tx = security::pool(state)?.begin().await?;
    exists(&mut tx, request.id).await?;
    refuse_built_in(&mut tx, request.id).await?;
    match request.replacement_id {
        Some(replacement) => {
            exists(&mut tx, replacement).await?;
            refuse_transfer(&mut tx, replacement).await?;
            for sql in [
                "UPDATE transaction_categories SET user_category_id = ?1 WHERE user_category_id = ?2",
                "UPDATE transaction_categories SET model_category_id = ?1 WHERE model_category_id = ?2",
                "UPDATE nicknames SET default_category_id = ?1 WHERE default_category_id = ?2",
                "UPDATE transaction_lines SET category_id = ?1 WHERE category_id = ?2",
                "UPDATE budget_bills SET category_id = ?1 WHERE category_id = ?2",
            ] {
                sqlx::query(sql)
                    .bind(replacement)
                    .bind(request.id)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        None => {
            sqlx::query(
                "UPDATE transaction_categories \
                 SET model_category_id = NULL, model_build_id = NULL, model_reviewed = 0 \
                 WHERE raw_transaction_id IN \
                 (SELECT raw_transaction_id FROM effective_categories WHERE category_id = ?)",
            )
            .bind(request.id)
            .execute(&mut *tx)
            .await?;
        }
    }
    sqlx::query("DELETE FROM categories WHERE id = ?")
        .bind(request.id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use sqlx::SqlitePool;

    use super::*;
    use crate::testkit::{TestDb, missing_db, raw_row};
    use crate::types::{Cents, JobKind, JobOutcome};

    fn run<T>(name: &str, test: impl AsyncFnOnce(&AppState, &SqlitePool) -> T) -> T {
        let db = TestDb::empty(name);
        tauri::async_runtime::block_on(async {
            let pool = db.pool();
            test(&db.state, &pool).await
        })
    }

    fn new(name: &str, description: &str) -> NewCategory {
        NewCategory {
            name: name.into(),
            description: description.into(),
            kind: CategoryKind::Spending,
            card_payment: false,
        }
    }

    fn validation<T: std::fmt::Debug>(result: Result<T, AppError>) -> String {
        match result {
            Err(AppError::Validation(message)) => message,
            other => panic!("expected Validation, got {other:?}"),
        }
    }

    fn not_found<T: std::fmt::Debug>(result: Result<T, AppError>) -> String {
        match result {
            Err(AppError::NotFound(message)) => message,
            other => panic!("expected NotFound, got {other:?}"),
        }
    }

    async fn id_of(state: &AppState, name: &str) -> i64 {
        list(state)
            .await
            .unwrap()
            .into_iter()
            .find(|category| category.name == name)
            .unwrap()
            .id
    }

    async fn count(pool: &SqlitePool, sql: &'static str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
    }

    async fn seed_rows(state: &AppState, pool: &SqlitePool) -> i64 {
        let groceries = id_of(state, "Groceries").await;
        for sql in [
            "INSERT INTO accounts (name, owner, bank_name, account_number, routing_number) \
             VALUES ('Checking', 'Sam', 'Bank', x'00', x'00')",
            "INSERT INTO imports (account_id, file_name, format, balance_check) \
             VALUES (1, 'oct.csv', 'csv', 'notChecked')",
        ] {
            sqlx::query(sql).execute(pool).await.unwrap();
        }
        for id in 1..=5 {
            raw_row(pool)
                .id(id)
                .import(1)
                .amount(Cents::new(-500))
                .desc("Shop")
                .original("line")
                .add()
                .await;
        }
        for (row, user, model, reviewed) in [
            (1, Some(groceries), None, 0),
            (2, None, Some(groceries), 1),
            (3, None, Some(groceries), 0),
        ] {
            sqlx::query(
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id, \
                 model_category_id, model_reviewed) VALUES (?, ?, ?, ?)",
            )
            .bind(row)
            .bind(user)
            .bind(model)
            .bind(reviewed)
            .execute(pool)
            .await
            .unwrap();
        }
        sqlx::query(
            "INSERT INTO nicknames (id, name, default_category_id) VALUES (1, 'Fresh Mart', ?)",
        )
        .bind(groceries)
        .execute(pool)
        .await
        .unwrap();
        for sql in [
            "INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern) \
             VALUES (1, 1, 'contains', 'description', 'Shop')",
            "INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (4, 1)",
        ] {
            sqlx::query(sql).execute(pool).await.unwrap();
        }
        groceries
    }

    async fn effective(pool: &SqlitePool) -> Vec<(i64, Option<i64>, Option<String>, i64)> {
        sqlx::query_as(
            "SELECT raw_transaction_id, category_id, set_by, reviewed FROM effective_categories \
             ORDER BY raw_transaction_id",
        )
        .fetch_all(pool)
        .await
        .unwrap()
    }

    #[test]
    fn only_a_transfer_category_keeps_the_card_payment_mark() {
        run("card-payment", async |state, _| {
            let listed = list(state).await.unwrap();
            let marked: Vec<&str> = listed
                .iter()
                .filter(|c| c.card_payment)
                .map(|c| c.name.as_str())
                .collect();
            assert_eq!(marked, ["Credit card payment"]);
            let request = |name: &str, kind| NewCategory {
                name: name.into(),
                description: String::new(),
                kind,
                card_payment: true,
            };
            let card = add(state, request("Visa", CategoryKind::Transfer))
                .await
                .unwrap();
            assert!(card.card_payment);
            let food = add(state, request("Pets", CategoryKind::Spending))
                .await
                .unwrap();
            assert!(!food.card_payment);
            let changed = update(
                state,
                UpdateCategoryRequest {
                    id: card.id,
                    name: "Visa".into(),
                    description: String::new(),
                    kind: CategoryKind::Income,
                    card_payment: true,
                },
            )
            .await
            .unwrap();
            assert!(!changed.card_payment);
        });
    }

    #[test]
    fn a_fresh_database_lists_the_starter_categories_in_order() {
        run("categories-starter", async |state, _| {
            let categories = list(state).await.unwrap();
            assert_eq!(categories.len(), 26);
            let orders: Vec<u32> = categories.iter().map(|c| c.sort_order).collect();
            assert_eq!(orders, (1..=26).collect::<Vec<u32>>());
            assert_eq!(categories[0].name, "Housing");
            assert!(categories.iter().all(|c| !c.description.is_empty()));
            assert!(
                categories
                    .iter()
                    .all(|c| c.row_count == 0 && c.nickname_count == 0)
            );
            let kind = |name: &str| categories.iter().find(|c| c.name == name).unwrap().kind;
            assert_eq!(kind("Paycheck"), CategoryKind::Income);
            assert_eq!(kind("Other income"), CategoryKind::Income);
            assert_eq!(kind("Savings transfer"), CategoryKind::Transfer);
            let last: Vec<&str> = categories[22..].iter().map(|c| c.name.as_str()).collect();
            assert_eq!(last, ["Account transfer", "Sales tax", "Tip", "Discount"]);
            assert_eq!(kind("Sales tax"), CategoryKind::Spending);
            assert_eq!(kind("Tip"), CategoryKind::Spending);
            assert_eq!(kind("Discount"), CategoryKind::Spending);
        });
    }

    #[test]
    fn add_trims_and_appends_last() {
        run("categories-add", async |state, _| {
            let added = add(
                state,
                NewCategory {
                    kind: CategoryKind::Income,
                    card_payment: false,
                    ..new("  Side gig ", "  Freelance work  ")
                },
            )
            .await
            .unwrap();
            assert_eq!(added.name, "Side gig");
            assert_eq!(added.description, "Freelance work");
            assert_eq!(added.kind, CategoryKind::Income);
            assert_eq!(added.sort_order, 27);
            let last = list(state).await.unwrap().pop().unwrap();
            assert_eq!((last.id, last.name.as_str()), (added.id, "Side gig"));
        });
    }

    #[test]
    fn add_refuses_bad_names_and_descriptions_and_stores_nothing() {
        run("categories-add-invalid", async |state, pool| {
            let cases = [
                (new("   ", ""), "Enter a category name."),
                (new(&"a".repeat(41), ""), "Use at most 40 characters."),
                (
                    new(" groceries ", ""),
                    "A category named groceries already exists.",
                ),
                (new("Pets", &"d".repeat(201)), "Use at most 200 characters."),
            ];
            for (request, message) in cases {
                assert_eq!(validation(add(state, request).await), message);
            }
            assert_eq!(count(pool, "SELECT COUNT(*) FROM categories").await, 26);
            add(
                state,
                new(&format!(" {} ", "é".repeat(40)), &"d".repeat(200)),
            )
            .await
            .unwrap();
        });
    }

    #[test]
    fn update_changes_fields_and_allows_a_case_only_rename() {
        run("categories-update", async |state, pool| {
            let groceries = seed_rows(state, pool).await;
            let updated = update(
                state,
                UpdateCategoryRequest {
                    id: groceries,
                    name: " GROCERIES ".into(),
                    description: " Food ".into(),
                    kind: CategoryKind::Spending,
                    card_payment: false,
                },
            )
            .await
            .unwrap();
            assert_eq!(updated.name, "GROCERIES");
            assert_eq!(updated.description, "Food");
            assert_eq!(updated.sort_order, 4);
            assert_eq!((updated.row_count, updated.nickname_count), (4, 1));
        });
    }

    #[test]
    fn update_refuses_bad_fields_and_unknown_ids_and_stores_nothing() {
        run("categories-update-invalid", async |state, pool| {
            let groceries = id_of(state, "Groceries").await;
            let request = |name: &str, description: &str| UpdateCategoryRequest {
                id: groceries,
                name: name.into(),
                description: description.into(),
                kind: CategoryKind::Income,
                card_payment: false,
            };
            let cases = [
                (request("", ""), "Enter a category name."),
                (request(&"a".repeat(41), ""), "Use at most 40 characters."),
                (
                    request("dining OUT", ""),
                    "A category named dining OUT already exists.",
                ),
                (
                    request("Food", &"d".repeat(201)),
                    "Use at most 200 characters.",
                ),
            ];
            for (request, message) in cases {
                assert_eq!(validation(update(state, request).await), message);
            }
            assert_eq!(
                not_found(
                    update(
                        state,
                        UpdateCategoryRequest {
                            id: 999,
                            ..request("Food", "")
                        }
                    )
                    .await
                ),
                "That category no longer exists."
            );
            let stored: (String, String) =
                sqlx::query_as("SELECT name, kind FROM categories WHERE id = ?")
                    .bind(groceries)
                    .fetch_one(pool)
                    .await
                    .unwrap();
            assert_eq!(stored, ("Groceries".into(), "spending".into()));
        });
    }

    #[test]
    fn a_kind_change_keeps_the_rows_on_the_category() {
        run("categories-kind", async |state, pool| {
            let groceries = seed_rows(state, pool).await;
            let before = effective(pool).await;
            let updated = update(
                state,
                UpdateCategoryRequest {
                    id: groceries,
                    name: "Groceries".into(),
                    description: "Food".into(),
                    kind: CategoryKind::Transfer,
                    card_payment: false,
                },
            )
            .await
            .unwrap();
            assert_eq!(updated.kind, CategoryKind::Transfer);
            assert_eq!(effective(pool).await, before);
            let kinds: Vec<String> = sqlx::query_scalar(
                "SELECT c.kind FROM effective_categories e JOIN categories c ON c.id = e.category_id",
            )
            .fetch_all(pool)
            .await
            .unwrap();
            assert_eq!(kinds, vec!["transfer"; 4]);
        });
    }

    #[test]
    fn reorder_stores_the_new_order() {
        run("categories-reorder", async |state, _| {
            let mut ids: Vec<i64> = list(state).await.unwrap().iter().map(|c| c.id).collect();
            ids.reverse();
            let reordered = reorder(state, ReorderCategoriesRequest { ids: ids.clone() })
                .await
                .unwrap();
            let listed: Vec<i64> = list(state).await.unwrap().iter().map(|c| c.id).collect();
            assert_eq!(listed, ids);
            assert_eq!(reordered.iter().map(|c| c.id).collect::<Vec<_>>(), ids);
            assert_eq!(reordered[0].sort_order, 1);
            assert_eq!(reordered[0].name, "Discount");
        });
    }

    #[test]
    fn reorder_refuses_lists_that_are_not_every_category_once() {
        run("categories-reorder-invalid", async |state, _| {
            let ids: Vec<i64> = list(state).await.unwrap().iter().map(|c| c.id).collect();
            let mut duplicate = ids.clone();
            duplicate[1] = duplicate[0];
            let mut unknown = ids.clone();
            unknown[0] = 999;
            let mut extra = ids.clone();
            extra.push(ids[0]);
            for bad in [vec![], ids[1..].to_vec(), duplicate, unknown, extra] {
                assert_eq!(
                    validation(reorder(state, ReorderCategoriesRequest { ids: bad }).await),
                    "Reorder must list every category once."
                );
            }
            let listed: Vec<i64> = list(state).await.unwrap().iter().map(|c| c.id).collect();
            assert_eq!(listed, ids);
        });
    }

    #[test]
    fn delete_with_a_replacement_moves_rows_and_nicknames_keeping_set_by_and_reviewed() {
        run("categories-delete-move", async |state, pool| {
            let groceries = seed_rows(state, pool).await;
            let used = list(state)
                .await
                .unwrap()
                .into_iter()
                .find(|c| c.id == groceries)
                .unwrap();
            assert_eq!((used.row_count, used.nickname_count), (4, 1));
            let dining = id_of(state, "Dining out").await;
            delete(
                state,
                DeleteCategoryRequest {
                    id: groceries,
                    replacement_id: Some(dining),
                },
            )
            .await
            .unwrap();
            let some = |s: &str| Some(s.to_string());
            assert_eq!(
                effective(pool).await,
                vec![
                    (1, Some(dining), some("user"), 1),
                    (2, Some(dining), some("model"), 1),
                    (3, Some(dining), some("model"), 0),
                    (4, Some(dining), some("nickname"), 1),
                    (5, None, None, 0),
                ]
            );
            let categories = list(state).await.unwrap();
            assert_eq!(categories.len(), 25);
            assert!(categories.iter().all(|c| c.id != groceries));
            let moved = categories.iter().find(|c| c.id == dining).unwrap();
            assert_eq!((moved.row_count, moved.nickname_count), (4, 1));
        });
    }

    #[test]
    fn delete_without_a_replacement_leaves_rows_uncategorized_and_clears_defaults() {
        run("categories-delete-clear", async |state, pool| {
            let groceries = seed_rows(state, pool).await;
            let dining = id_of(state, "Dining out").await;
            sqlx::query("UPDATE transaction_categories SET model_category_id = ? WHERE raw_transaction_id = 1")
                .bind(dining)
                .execute(pool)
                .await
                .unwrap();
            delete(
                state,
                DeleteCategoryRequest {
                    id: groceries,
                    replacement_id: None,
                },
            )
            .await
            .unwrap();
            assert!(
                effective(pool)
                    .await
                    .iter()
                    .all(|(_, category, _, _)| category.is_none())
            );
            assert_eq!(
                count(
                    pool,
                    "SELECT COUNT(*) FROM nicknames WHERE default_category_id IS NULL"
                )
                .await,
                1
            );
            assert_eq!(
                count(pool, "SELECT COUNT(*) FROM raw_transactions").await,
                5
            );
            assert_eq!(count(pool, "SELECT COUNT(*) FROM categories").await, 25);
        });
    }

    #[test]
    fn delete_refuses_a_bad_replacement_or_unknown_id_and_changes_nothing() {
        run("categories-delete-invalid", async |state, pool| {
            let groceries = seed_rows(state, pool).await;
            let before = effective(pool).await;
            assert_eq!(
                validation(
                    delete(
                        state,
                        DeleteCategoryRequest {
                            id: groceries,
                            replacement_id: Some(groceries)
                        }
                    )
                    .await
                ),
                "Pick a different category to move them to."
            );
            for request in [
                DeleteCategoryRequest {
                    id: 999,
                    replacement_id: None,
                },
                DeleteCategoryRequest {
                    id: groceries,
                    replacement_id: Some(999),
                },
            ] {
                assert_eq!(
                    not_found(delete(state, request).await),
                    "That category no longer exists."
                );
            }
            assert_eq!(effective(pool).await, before);
            assert_eq!(count(pool, "SELECT COUNT(*) FROM categories").await, 26);
        });
    }

    #[test]
    fn edits_are_refused_while_categorizing() {
        run("categories-busy", async |state, pool| {
            let groceries = id_of(state, "Groceries").await;
            let ids: Vec<i64> = list(state).await.unwrap().iter().map(|c| c.id).collect();
            jobs::start(
                &state.jobs,
                JobKind::CategorizeNow,
                "Categorize now".into(),
                |ctx| async move {
                    while !ctx.cancelled() {
                        std::thread::sleep(Duration::from_millis(2));
                    }
                    JobOutcome {
                        kind: JobKind::CategorizeNow,
                        label: "Categorize now".into(),
                        cancelled: true,
                        error: None,
                        summary: None,
                    }
                },
            )
            .unwrap();
            let busy = |result: Result<(), AppError>| match result {
                Err(AppError::Busy(message)) => {
                    assert_eq!(message, "Wait for categorizing to finish.")
                }
                other => panic!("expected Busy, got {other:?}"),
            };
            busy(add(state, new("Pets", "")).await.map(drop));
            busy(
                update(
                    state,
                    UpdateCategoryRequest {
                        id: groceries,
                        name: "Food".into(),
                        description: String::new(),
                        kind: CategoryKind::Spending,
                        card_payment: false,
                    },
                )
                .await
                .map(drop),
            );
            busy(
                reorder(state, ReorderCategoriesRequest { ids })
                    .await
                    .map(drop),
            );
            busy(
                delete(
                    state,
                    DeleteCategoryRequest {
                        id: groceries,
                        replacement_id: None,
                    },
                )
                .await,
            );
            jobs::stop_and_wait(&state.jobs).await;
            assert_eq!(
                count(
                    pool,
                    "SELECT COUNT(*) FROM categories WHERE name = 'Groceries'"
                )
                .await,
                1
            );
            assert_eq!(count(pool, "SELECT COUNT(*) FROM categories").await, 26);
        });
    }

    #[test]
    fn reports_a_missing_database() {
        let state = missing_db();
        tauri::async_runtime::block_on(async {
            assert!(matches!(list(&state).await, Err(AppError::Database(_))));
            assert!(matches!(
                add(&state, new("Pets", "")).await,
                Err(AppError::Database(_))
            ));
            let update_request = UpdateCategoryRequest {
                id: 1,
                name: "Pets".into(),
                description: String::new(),
                kind: CategoryKind::Spending,
                card_payment: false,
            };
            assert!(matches!(
                update(&state, update_request).await,
                Err(AppError::Database(_))
            ));
            let reorder_request = ReorderCategoriesRequest { ids: vec![1] };
            assert!(matches!(
                reorder(&state, reorder_request).await,
                Err(AppError::Database(_))
            ));
            let delete_request = DeleteCategoryRequest {
                id: 1,
                replacement_id: None,
            };
            assert!(matches!(
                delete(&state, delete_request).await,
                Err(AppError::Database(_))
            ));
        });
    }

    #[test]
    fn the_list_shows_the_built_in_categories() {
        run("categories-built-in-list", async |state, _| {
            let built_in: Vec<String> = list(state)
                .await
                .unwrap()
                .into_iter()
                .filter(|c| c.built_in)
                .map(|c| c.name)
                .collect();
            assert_eq!(
                built_in,
                ["Account transfer", "Sales tax", "Tip", "Discount"]
            );
        });
    }

    #[test]
    fn the_account_transfer_cannot_be_updated_or_deleted() {
        run("categories-built-in-guard", async |state, pool| {
            let id = id_of(state, "Account transfer").await;
            let update = update(
                state,
                UpdateCategoryRequest {
                    id,
                    name: "Moves".into(),
                    description: "x".into(),
                    kind: CategoryKind::Spending,
                    card_payment: false,
                },
            )
            .await;
            assert!(matches!(update, Err(AppError::Validation(_))), "{update:?}");
            for replacement_id in [None, Some(id_of(state, "Groceries").await)] {
                let delete = delete(state, DeleteCategoryRequest { id, replacement_id }).await;
                assert!(matches!(delete, Err(AppError::Validation(_))), "{delete:?}");
            }
            assert_eq!(
                count(
                    pool,
                    "SELECT COUNT(*) FROM categories WHERE name = 'Account transfer' \
                     AND kind = 'transfer'"
                )
                .await,
                1
            );
        });
    }

    #[test]
    fn tip_and_sales_tax_cannot_be_updated_or_deleted() {
        run("categories-tax-tip-guard", async |state, pool| {
            for name in ["Tip", "Sales tax", "Discount"] {
                let id = id_of(state, name).await;
                let update = update(
                    state,
                    UpdateCategoryRequest {
                        id,
                        name: "Renamed".into(),
                        description: "x".into(),
                        kind: CategoryKind::Income,
                        card_payment: false,
                    },
                )
                .await;
                assert!(validation(update).contains(name), "the error names {name}");
                for replacement_id in [None, Some(id_of(state, "Groceries").await)] {
                    let delete = delete(state, DeleteCategoryRequest { id, replacement_id }).await;
                    assert!(validation(delete).contains(name), "the error names {name}");
                }
                assert_eq!(
                    count(
                        pool,
                        "SELECT COUNT(*) FROM categories WHERE built_in = 1 AND kind = 'spending'"
                    )
                    .await,
                    3
                );
            }
        });
    }

    #[test]
    fn tip_and_sales_tax_can_be_reordered() {
        run("categories-tax-tip-reorder", async |state, _| {
            let mut ids: Vec<i64> = list(state).await.unwrap().iter().map(|c| c.id).collect();
            ids.reverse();
            reorder(state, ReorderCategoriesRequest { ids: ids.clone() })
                .await
                .unwrap();
            let listed = list(state).await.unwrap();
            assert_eq!(listed.iter().map(|c| c.id).collect::<Vec<_>>(), ids);
            assert_eq!(listed[0].name, "Discount");
            assert_eq!(listed[1].name, "Tip");
            assert_eq!(listed[2].name, "Sales tax");
        });
    }

    #[test]
    fn the_account_transfer_still_cannot_replace_a_deleted_one() {
        run("categories-built-in-replacement", async |state, pool| {
            let groceries = seed_rows(state, pool).await;
            let built_in = id_of(state, "Account transfer").await;
            let delete = delete(
                state,
                DeleteCategoryRequest {
                    id: groceries,
                    replacement_id: Some(built_in),
                },
            )
            .await;
            assert!(matches!(delete, Err(AppError::Validation(_))), "{delete:?}");
            assert_eq!(
                count(
                    pool,
                    "SELECT COUNT(*) FROM categories WHERE name = 'Groceries'"
                )
                .await,
                1
            );
        });
    }

    #[test]
    fn tip_and_sales_tax_can_replace_a_deleted_category() {
        for name in ["Tip", "Sales tax", "Discount"] {
            run("categories-tax-tip-replacement", async |state, pool| {
                let groceries = seed_rows(state, pool).await;
                let replacement_id = id_of(state, name).await;
                delete(
                    state,
                    DeleteCategoryRequest {
                        id: groceries,
                        replacement_id: Some(replacement_id),
                    },
                )
                .await
                .unwrap();
                assert_eq!(
                    count(
                        pool,
                        "SELECT COUNT(*) FROM categories WHERE name = 'Groceries'"
                    )
                    .await,
                    0
                );
                let moved: Vec<i64> = sqlx::query_scalar(
                    "SELECT raw_transaction_id FROM effective_categories \
                     WHERE category_id = ? ORDER BY raw_transaction_id",
                )
                .bind(replacement_id)
                .fetch_all(pool)
                .await
                .unwrap();
                assert_eq!(moved, [1, 2, 3, 4]);
            });
        }
    }
}

#[cfg(test)]
mod line_tests {
    use super::*;
    use crate::lines;
    use crate::testkit::{TestDb, run};
    use crate::types::{
        Cents, LineInput, ListTransactionLinesRequest, SaveTransactionLinesRequest,
    };

    struct Fixture {
        db: TestDb,
        row: i64,
        groceries: i64,
        shopping: i64,
        dining: i64,
    }

    fn fixture(name: &str, row_category: Option<&str>) -> Fixture {
        let db = TestDb::new(name);
        let row = db.row().amount(Cents::new(-1000)).insert();
        let (groceries, shopping, dining) = (
            db.category_id("Groceries"),
            db.category_id("Shopping"),
            db.category_id("Dining out"),
        );
        if let Some(category) = row_category {
            run(sqlx::query(
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) VALUES (?, ?)",
            )
            .bind(row)
            .bind(db.category_id(category))
            .execute(&db.pool()))
            .unwrap();
        }
        let part = |name: &str, category_id| LineInput {
            name: name.into(),
            amount: "1.00".into(),
            category_id: Some(category_id),
        };
        run(lines::save(
            &db.state,
            SaveTransactionLinesRequest {
                transaction_id: row,
                lines: vec![part("A", groceries), part("B", shopping)],
            },
        ))
        .unwrap();
        Fixture {
            db,
            row,
            groceries,
            shopping,
            dining,
        }
    }

    impl Fixture {
        fn delete(&self, replacement_id: Option<i64>) {
            run(delete(
                &self.db.state,
                DeleteCategoryRequest {
                    id: self.groceries,
                    replacement_id,
                },
            ))
            .unwrap();
        }
        fn line_categories(&self) -> Vec<Option<i64>> {
            run(lines::list(
                &self.db.state,
                ListTransactionLinesRequest {
                    transaction_id: self.row,
                },
            ))
            .unwrap()
            .into_iter()
            .map(|line| line.category_id)
            .collect()
        }
        fn row_category(&self) -> Option<i64> {
            run(sqlx::query_scalar(
                "SELECT category_id FROM effective_categories WHERE raw_transaction_id = ?",
            )
            .bind(self.row)
            .fetch_one(&self.db.pool()))
            .unwrap()
        }
    }

    #[test]
    fn deleting_a_category_without_replacement_leaves_its_lines_uncategorized() {
        let f = fixture("categories-lines-none", None);
        f.delete(None);
        assert_eq!(f.line_categories(), [None, Some(f.shopping)]);
    }

    #[test]
    fn deleting_a_category_with_replacement_moves_its_lines() {
        let f = fixture("categories-lines-move", None);
        f.delete(Some(f.dining));
        assert_eq!(f.line_categories(), [Some(f.dining), Some(f.shopping)]);
    }

    #[test]
    fn deleting_a_category_moves_line_and_row_together() {
        let f = fixture("categories-lines-both", Some("Groceries"));
        assert_eq!(f.row_category(), Some(f.groceries));
        f.delete(Some(f.dining));
        assert_eq!(f.row_category(), Some(f.dining));
        assert_eq!(f.line_categories(), [Some(f.dining), Some(f.shopping)]);
    }

    #[test]
    fn a_category_used_only_by_a_line_reports_as_used() {
        let f = fixture("categories-lines-count", None);
        let categories = run(list(&f.db.state)).unwrap();
        let groceries = categories.iter().find(|c| c.id == f.groceries).unwrap();
        assert!(groceries.row_count > 0);
    }
}
