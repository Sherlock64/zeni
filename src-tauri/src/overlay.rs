use sqlx::SqliteConnection;

use crate::security;
use crate::types::{
    AppError, AppState, SetTransactionCategoryRequest, SetTransactionsCategoryRequest,
};

const MAX_NOTE_CHARS: usize = 500;

pub async fn set_category(
    state: &AppState,
    request: SetTransactionCategoryRequest,
) -> Result<(), AppError> {
    let note = request.note.as_deref().map(str::trim).unwrap_or("");
    if note.chars().count() > MAX_NOTE_CHARS {
        return Err(AppError::Validation(format!(
            "Use at most {MAX_NOTE_CHARS} characters."
        )));
    }
    let note = (!note.is_empty()).then_some(note);
    let mut tx = security::pool(state)?.begin().await?;
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM raw_transactions WHERE id = ?)")
            .bind(request.transaction_id)
            .fetch_one(&mut *tx)
            .await?;
    if !exists {
        return Err(AppError::NotFound(
            "That transaction no longer exists.".into(),
        ));
    }
    check_category(&mut tx, request.category_id).await?;
    let linked: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM effective_categories WHERE raw_transaction_id = ? AND set_by = 'transfer')",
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
        "INSERT INTO transaction_categories (raw_transaction_id, user_category_id, note) \
         VALUES (?, ?, ?) \
         ON CONFLICT (raw_transaction_id) DO UPDATE SET \
         user_category_id = excluded.user_category_id, model_category_id = NULL, \
         model_build_id = NULL, model_reviewed = 0, note = excluded.note, \
         updated_at = CURRENT_TIMESTAMP",
    )
    .bind(request.transaction_id)
    .bind(request.category_id)
    .bind(note)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

pub async fn set_many(
    state: &AppState,
    request: SetTransactionsCategoryRequest,
) -> Result<u32, AppError> {
    if request.transaction_ids.is_empty() {
        return Ok(0);
    }
    let ids = serde_json::Value::from(request.transaction_ids).to_string();
    let mut tx = security::pool(state)?.begin().await?;
    let missing: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM json_each(?) j \
         WHERE NOT EXISTS (SELECT 1 FROM raw_transactions r WHERE r.id = j.value))",
    )
    .bind(&ids)
    .fetch_one(&mut *tx)
    .await?;
    if missing {
        return Err(AppError::NotFound(
            "That transaction no longer exists.".into(),
        ));
    }
    check_category(&mut tx, request.category_id).await?;
    let changed = sqlx::query(
        "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) \
         SELECT r.id, ? FROM raw_transactions r WHERE r.id IN (SELECT value FROM json_each(?)) \
         AND NOT EXISTS (SELECT 1 FROM effective_categories e WHERE e.raw_transaction_id = r.id AND e.set_by = 'transfer') \
         ON CONFLICT (raw_transaction_id) DO UPDATE SET \
         user_category_id = excluded.user_category_id, model_category_id = NULL, \
         model_build_id = NULL, model_reviewed = 0, updated_at = CURRENT_TIMESTAMP",
    )
    .bind(request.category_id)
    .bind(&ids)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    tx.commit().await?;
    Ok(changed as u32)
}

pub(crate) async fn check_category(
    conn: &mut SqliteConnection,
    category_id: Option<i64>,
) -> Result<(), AppError> {
    let Some(category_id) = category_id else {
        return Ok(());
    };
    let built_in: Option<bool> = sqlx::query_scalar(
        "SELECT built_in = 1 AND kind = 'transfer' FROM categories WHERE id = ?",
    )
    .bind(category_id)
    .fetch_optional(conn)
    .await?;
    match built_in {
        None => Err(AppError::NotFound("That category no longer exists.".into())),
        Some(true) => Err(AppError::Validation(
            "Account transfer is set by linking transfers.".into(),
        )),
        Some(false) => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::imports;
    use crate::testkit::{TestDb, missing_db, run};
    use crate::types::Cents;
    use crate::types::{JobKind, JobOutcome, RevertImportRequest};

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    fn fixture(name: &str) -> Fixture {
        let f = Fixture(TestDb::new(name));
        f.exec(
            "INSERT INTO imports (account_id, file_name, format, balance_check)
             VALUES (1, 'a.ofx', 'ofx', 'notChecked'), (1, 'b.ofx', 'ofx', 'notChecked');
             INSERT INTO model_builds (id, name, base_model, example_count, sent)
             VALUES (1, 'zeni-1', 'base', 0, '{}');",
        );
        for (import, date, amount, description) in [
            (1, "2026-10-01", -450, "Coffee"),
            (1, "2026-10-02", -900, "Store"),
            (2, "2026-10-03", -100, "Other"),
        ] {
            f.row()
                .import(import)
                .date(date)
                .amount(Cents::new(amount))
                .desc(description)
                .insert();
        }
        f
    }

    fn set(
        f: &Fixture,
        transaction_id: i64,
        category_id: Option<i64>,
        note: Option<&str>,
    ) -> Result<(), AppError> {
        run(set_category(
            &f.state,
            SetTransactionCategoryRequest {
                transaction_id,
                category_id,
                note: note.map(Into::into),
            },
        ))
    }

    type Overlay = (Option<i64>, Option<i64>, Option<i64>, bool, Option<String>);

    fn overlay(f: &Fixture, id: i64) -> Option<Overlay> {
        run(sqlx::query_as(
            "SELECT user_category_id, model_category_id, model_build_id, model_reviewed, note \
             FROM transaction_categories WHERE raw_transaction_id = ?",
        )
        .bind(id)
        .fetch_optional(&security::pool(&f.state).unwrap()))
        .unwrap()
    }

    fn effective(f: &Fixture, id: i64) -> (Option<i64>, Option<String>, bool) {
        run(sqlx::query_as(
            "SELECT category_id, set_by, reviewed FROM effective_categories WHERE raw_transaction_id = ?",
        )
        .bind(id)
        .fetch_one(&security::pool(&f.state).unwrap()))
        .unwrap()
    }

    fn model_answer(f: &Fixture, id: i64, category_id: i64) {
        run(sqlx::query(
            "INSERT INTO transaction_categories (raw_transaction_id, model_category_id, model_build_id, model_reviewed)
             VALUES (?, ?, 1, 0)",
        )
        .bind(id)
        .bind(category_id)
        .execute(&security::pool(&f.state).unwrap()))
        .unwrap();
    }

    #[test]
    fn saving_a_category_marks_it_user_set_and_reviewed() {
        let f = fixture("save");
        set(&f, 1, Some(4), Some("  weekly shop  ")).unwrap();
        assert_eq!(
            overlay(&f, 1),
            Some((Some(4), None, None, false, Some("weekly shop".into())))
        );
        assert_eq!(effective(&f, 1), (Some(4), Some("user".into()), true));
    }

    #[test]
    fn saving_the_models_answer_still_marks_it_user_set() {
        let f = fixture("same-as-model");
        model_answer(&f, 1, 5);
        assert_eq!(effective(&f, 1), (Some(5), Some("model".into()), false));
        set(&f, 1, Some(5), None).unwrap();
        assert_eq!(overlay(&f, 1), Some((Some(5), None, None, false, None)));
        assert_eq!(effective(&f, 1), (Some(5), Some("user".into()), true));
    }

    #[test]
    fn clearing_keeps_the_note_and_leaves_the_row_open_to_the_model() {
        let f = fixture("clear");
        model_answer(&f, 1, 5);
        set(&f, 1, Some(4), Some("keep me")).unwrap();
        set(&f, 1, None, Some("keep me")).unwrap();
        assert_eq!(
            overlay(&f, 1),
            Some((None, None, None, false, Some("keep me".into())))
        );
        assert_eq!(effective(&f, 1), (None, None, false));
        model_answer(&f, 2, 5);
        set(&f, 2, None, None).unwrap();
        assert_eq!(overlay(&f, 2), Some((None, None, None, false, None)));
    }

    #[test]
    fn notes_are_trimmed_and_limited_to_500_characters() {
        let f = fixture("notes");
        set(&f, 1, None, Some("   ")).unwrap();
        assert_eq!(overlay(&f, 1).unwrap().4, None);
        let longest = format!(" {} ", "é".repeat(500));
        set(&f, 1, None, Some(&longest)).unwrap();
        assert_eq!(overlay(&f, 1).unwrap().4, Some("é".repeat(500)));
        set(&f, 1, None, Some("")).unwrap();
        assert_eq!(overlay(&f, 1).unwrap().4, None);
        match set(&f, 2, Some(4), Some(&"a".repeat(501))) {
            Err(AppError::Validation(message)) => {
                assert_eq!(message, "Use at most 500 characters.")
            }
            other => panic!("expected a validation error, got {other:?}"),
        }
        assert_eq!(overlay(&f, 2), None);
    }

    #[test]
    fn rejects_unknown_transactions_and_categories() {
        let f = fixture("unknown");
        match set(&f, 99, Some(4), None) {
            Err(AppError::NotFound(message)) => {
                assert_eq!(message, "That transaction no longer exists.")
            }
            other => panic!("expected not found, got {other:?}"),
        }
        match set(&f, 1, Some(999), None) {
            Err(AppError::NotFound(message)) => {
                assert_eq!(message, "That category no longer exists.")
            }
            other => panic!("expected not found, got {other:?}"),
        }
        assert_eq!(overlay(&f, 1), None);
    }

    #[test]
    fn never_updates_raw_rows() {
        let f = fixture("raw");
        let pool = &security::pool(&f.state).unwrap();
        let update =
            run(sqlx::query("UPDATE raw_transactions SET memo = 'x' WHERE id = 1").execute(pool));
        assert!(update.is_err());
        set(&f, 1, Some(4), Some("note")).unwrap();
        set(&f, 1, None, None).unwrap();
        let memo: Option<String> = run(sqlx::query_scalar(
            "SELECT memo FROM raw_transactions WHERE id = 1",
        )
        .fetch_one(pool))
        .unwrap();
        assert_eq!(memo, None);
    }

    #[test]
    fn reverting_an_import_deletes_its_overlay_rows() {
        let f = fixture("revert");
        for id in [1, 2, 3] {
            set(&f, id, Some(4), Some("note")).unwrap();
        }
        run(imports::revert(
            &f.state,
            RevertImportRequest { import_id: 1 },
        ))
        .unwrap();
        assert_eq!((overlay(&f, 1), overlay(&f, 2)), (None, None));
        assert!(overlay(&f, 3).is_some());
    }

    fn set_many_rows(f: &Fixture, ids: &[i64], category_id: Option<i64>) -> Result<u32, AppError> {
        run(set_many(
            &f.state,
            SetTransactionsCategoryRequest {
                transaction_ids: ids.to_vec(),
                category_id,
            },
        ))
    }

    #[test]
    fn set_many_sets_every_row_and_keeps_notes() {
        let f = fixture("many");
        set(&f, 1, Some(5), Some("keep me")).unwrap();
        model_answer(&f, 2, 5);
        assert_eq!(set_many_rows(&f, &[1, 2, 3, 2], Some(4)).unwrap(), 3);
        assert_eq!(
            overlay(&f, 1),
            Some((Some(4), None, None, false, Some("keep me".into())))
        );
        for id in [2, 3] {
            assert_eq!(overlay(&f, id), Some((Some(4), None, None, false, None)));
        }
        for id in [1, 2, 3] {
            assert_eq!(effective(&f, id), (Some(4), Some("user".into()), true));
        }
        assert_eq!(set_many_rows(&f, &[1, 2], None).unwrap(), 2);
        assert_eq!(
            overlay(&f, 1),
            Some((None, None, None, false, Some("keep me".into())))
        );
        assert_eq!(effective(&f, 2), (None, None, false));
    }

    #[test]
    fn set_many_with_no_rows_changes_nothing() {
        let f = fixture("many-empty");
        assert_eq!(set_many_rows(&f, &[], Some(999)).unwrap(), 0);
        assert_eq!(overlay(&f, 1), None);
    }

    #[test]
    fn set_many_rejects_unknown_categories_and_transactions_and_changes_nothing() {
        let f = fixture("many-unknown");
        match set_many_rows(&f, &[1, 2], Some(999)) {
            Err(AppError::NotFound(message)) => {
                assert_eq!(message, "That category no longer exists.")
            }
            other => panic!("expected not found, got {other:?}"),
        }
        match set_many_rows(&f, &[1, 99], Some(4)) {
            Err(AppError::NotFound(message)) => {
                assert_eq!(message, "That transaction no longer exists.")
            }
            other => panic!("expected not found, got {other:?}"),
        }
        assert_eq!((overlay(&f, 1), overlay(&f, 2)), (None, None));
    }

    #[test]
    fn set_many_works_during_a_categorize_run_as_the_single_set_does() {
        let f = fixture("many-busy");
        crate::jobs::start(
            &f.state.jobs,
            JobKind::CategorizeNow,
            "Categorize now".into(),
            |ctx| async move {
                ctx.until_cancelled().await;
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
        assert!(crate::jobs::refuse_while_categorizing(&f.state.jobs).is_err());
        set(&f, 1, Some(4), None).unwrap();
        assert_eq!(set_many_rows(&f, &[2, 3], Some(4)).unwrap(), 2);
        assert_eq!(effective(&f, 3), (Some(4), Some("user".into()), true));
        run(crate::jobs::stop_and_wait(&f.state.jobs));
    }

    #[test]
    fn set_many_keeps_user_over_nickname_over_model() {
        let f = fixture("many-precedence");
        let pool = &security::pool(&f.state).unwrap();
        run(sqlx::raw_sql(
            "INSERT INTO nicknames (id, name, default_category_id) VALUES (1, 'Coffee', 6);
             INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern)
               VALUES (1, 1, 'contains', 'description', 'Coffee');
             INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (1, 1);",
        )
        .execute(pool))
        .unwrap();
        model_answer(&f, 1, 5);
        assert_eq!(effective(&f, 1), (Some(6), Some("nickname".into()), true));
        set_many_rows(&f, &[1], Some(4)).unwrap();
        assert_eq!(effective(&f, 1), (Some(4), Some("user".into()), true));
        set_many_rows(&f, &[1], None).unwrap();
        assert_eq!(effective(&f, 1), (Some(6), Some("nickname".into()), true));
    }

    #[test]
    fn reports_a_missing_database() {
        let state = missing_db();
        let request = SetTransactionCategoryRequest {
            transaction_id: 1,
            category_id: None,
            note: None,
        };
        assert!(matches!(
            run(set_category(&state, request)),
            Err(AppError::Database(_))
        ));
        let request = SetTransactionsCategoryRequest {
            transaction_ids: vec![1],
            category_id: None,
        };
        assert!(matches!(
            run(set_many(&state, request)),
            Err(AppError::Database(_))
        ));
    }

    fn linked_rows(f: &Fixture) -> (i64, i64) {
        let other = f
            .row()
            .account(2)
            .date("2026-10-01")
            .amount(Cents::new(450))
            .desc("Coffee in")
            .insert();
        f.link(1, other);
        (1, other)
    }

    fn fixture_with_savings(name: &str) -> Fixture {
        let f = fixture(name);
        f.account("Savings");
        f
    }

    #[test]
    fn tip_can_be_picked_for_a_transaction_but_account_transfer_cannot() {
        let f = fixture("built-in-pick");
        let built_in = f.built_in_id();
        let single = set(&f, 1, Some(built_in), None);
        assert!(matches!(single, Err(AppError::Validation(_))), "{single:?}");
        let many = run(set_many(
            &f.state,
            SetTransactionsCategoryRequest {
                transaction_ids: vec![1, 2],
                category_id: Some(built_in),
            },
        ));
        assert!(matches!(many, Err(AppError::Validation(_))), "{many:?}");
        assert_eq!(overlay(&f, 1), None);
        assert_eq!(overlay(&f, 2), None);
        for name in ["Tip", "Sales tax", "Discount"] {
            let id = f.category_id(name);
            set(&f, 1, Some(id), None).unwrap();
            assert_eq!(effective(&f, 1).0, Some(id));
            let changed = run(set_many(
                &f.state,
                SetTransactionsCategoryRequest {
                    transaction_ids: vec![2, 3],
                    category_id: Some(id),
                },
            ))
            .unwrap();
            assert_eq!(changed, 2);
        }
    }

    #[test]
    fn a_linked_rows_category_cannot_be_set_even_to_none_or_a_note() {
        let f = fixture_with_savings("linked-single");
        let (outflow, inflow) = linked_rows(&f);
        for id in [outflow, inflow] {
            for (category, note) in [(Some(4), None), (None, None), (None, Some("n"))] {
                let result = set(&f, id, category, note);
                assert!(matches!(result, Err(AppError::Validation(_))), "{result:?}");
            }
            assert_eq!(overlay(&f, id), None);
        }
    }

    #[test]
    fn set_many_skips_linked_rows_and_counts_only_the_others() {
        let f = fixture_with_savings("linked-many");
        let (outflow, inflow) = linked_rows(&f);
        let changed = run(set_many(
            &f.state,
            SetTransactionsCategoryRequest {
                transaction_ids: vec![outflow, inflow, 2, 3],
                category_id: Some(4),
            },
        ))
        .unwrap();
        assert_eq!(changed, 2);
        assert_eq!(overlay(&f, outflow), None);
        assert_eq!(overlay(&f, inflow), None);
        assert_eq!(effective(&f, 2).0, Some(4));
        assert_eq!(effective(&f, 3).0, Some(4));
    }
}
