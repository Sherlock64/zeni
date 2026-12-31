use sqlx::{SqliteConnection, SqlitePool};
use zeroize::Zeroizing;

use crate::crypto::{self, ACCOUNT_NUMBER_AAD, ROUTING_NUMBER_AAD};
use crate::types::{
    Account, AccountDeleteCounts, AccountKind, AccountNumbers, AccountScope, AppError, AppState,
    DataKey, DeleteAccountRequest, LedgerFilter, NewAccount, RevealAccountNumbersRequest,
    UpdateAccountRequest,
};
use crate::{attachments, backup, budget, ledger, security};

const MAX_TEXT_CHARS: usize = 100;

pub fn validate(account: NewAccount) -> Result<NewAccount, AppError> {
    Ok(NewAccount {
        name: text("name", &account.name)?,
        kind: account.kind,
        owner: text("owner", &account.owner)?,
        bank_name: text("bankName", &account.bank_name)?,
        account_number: digits("accountNumber", &account.account_number, 4, 17)?,
        routing_number: routing_number(&account.routing_number)?,
    })
}

fn text(field: &str, value: &str) -> Result<String, AppError> {
    let value = value.trim();
    if value.is_empty() {
        return Err(AppError::Validation(format!("{field} must not be empty")));
    }
    if value.chars().count() > MAX_TEXT_CHARS {
        return Err(AppError::Validation(format!(
            "{field} must be at most {MAX_TEXT_CHARS} characters"
        )));
    }
    Ok(value.to_owned())
}

pub fn same(a: &str, b: &str) -> bool {
    a.trim().to_lowercase() == b.trim().to_lowercase()
}

async fn owner_beside_others(
    connection: &mut SqliteConnection,
    id: Option<i64>,
    name: &str,
    owner: String,
) -> Result<String, AppError> {
    let others = sqlx::query!(
        "SELECT name, owner FROM accounts WHERE id IS NOT ? ORDER BY id",
        id
    )
    .fetch_all(connection)
    .await?;
    if others.iter().any(|other| same(&other.name, name)) {
        return Err(AppError::Validation(
            "You already have an account with this name. Choose another.".into(),
        ));
    }
    Ok(others
        .into_iter()
        .map(|other| other.owner)
        .find(|other| same(other, &owner))
        .unwrap_or(owner))
}

fn digits(field: &str, value: &str, min: usize, max: usize) -> Result<String, AppError> {
    let digits: String = value.chars().filter(|c| !c.is_whitespace()).collect();
    if digits.bytes().all(|b| b.is_ascii_digit()) && (min..=max).contains(&digits.len()) {
        return Ok(digits);
    }
    Err(AppError::Validation(if min == max {
        format!("{field} must be exactly {min} digits")
    } else {
        format!("{field} must be {min} to {max} digits")
    }))
}

fn routing_number(value: &str) -> Result<String, AppError> {
    let number = digits("routingNumber", value, 9, 9)?;
    let checksum: u32 = number
        .bytes()
        .zip([3, 7, 1].iter().cycle())
        .map(|(digit, weight)| u32::from(digit - b'0') * weight)
        .sum();
    if !checksum.is_multiple_of(10) {
        return Err(AppError::Validation(
            "routingNumber must be a valid ABA routing number".into(),
        ));
    }
    Ok(number)
}

pub async fn insert(
    connection: &mut SqliteConnection,
    key: &DataKey,
    account: NewAccount,
) -> Result<Account, AppError> {
    let owner = owner_beside_others(connection, None, &account.name, account.owner).await?;
    let account_number =
        crypto::encrypt(key, ACCOUNT_NUMBER_AAD, account.account_number.as_bytes())?;
    let routing_number =
        crypto::encrypt(key, ROUTING_NUMBER_AAD, account.routing_number.as_bytes())?;
    let id = sqlx::query_scalar!(
        "INSERT INTO accounts (name, kind, owner, bank_name, account_number, routing_number)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
        account.name,
        account.kind,
        owner,
        account.bank_name,
        account_number,
        routing_number,
    )
    .fetch_one(connection)
    .await?;
    Ok(Account {
        id,
        name: account.name,
        kind: account.kind,
        owner,
        bank_name: account.bank_name,
    })
}

pub async fn find_by_number(
    connection: &mut SqliteConnection,
    key: &DataKey,
    number: &str,
    routing: Option<&str>,
) -> Result<Option<i64>, AppError> {
    let bare = |value: &str| -> Zeroizing<String> {
        Zeroizing::new(value.chars().filter(|c| !c.is_whitespace()).collect())
    };
    let (number, routing) = (bare(number), routing.map(bare));
    let rows: Vec<(i64, Vec<u8>, Vec<u8>)> =
        sqlx::query_as("SELECT id, account_number, routing_number FROM accounts ORDER BY id")
            .fetch_all(connection)
            .await?;
    for (id, account_number, routing_number) in rows {
        let stored =
            |aad, blob: &[u8]| decrypt_text(key, aad, blob).map(|text| bare(&Zeroizing::new(text)));
        if stored(ACCOUNT_NUMBER_AAD, &account_number)? != number {
            continue;
        }
        match &routing {
            Some(routing) if stored(ROUTING_NUMBER_AAD, &routing_number)? != *routing => {}
            _ => return Ok(Some(id)),
        }
    }
    Ok(None)
}

pub async fn list(state: &AppState) -> Result<Vec<Account>, AppError> {
    let pool: &SqlitePool = &security::pool(state)?;
    Ok(sqlx::query_as!(
        Account,
        r#"SELECT id, name, kind AS "kind: AccountKind", owner, bank_name FROM accounts ORDER BY id"#
    )
    .fetch_all(pool)
    .await?)
}

pub async fn add(state: &AppState, account: NewAccount) -> Result<Account, AppError> {
    let account = validate(account)?;
    let pool = security::pool(state)?;
    let key = security::session_key(state)?;
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    let existing = find_by_number(
        &mut tx,
        &key,
        &account.account_number,
        Some(&account.routing_number),
    )
    .await?;
    if let Some(id) = existing {
        drop(tx);
        return list(state)
            .await?
            .into_iter()
            .find(|a| a.id == id)
            .ok_or_else(|| AppError::NotFound("That account doesn't exist.".into()));
    }
    let added = insert(&mut tx, &key, account).await?;
    tx.commit().await?;
    Ok(added)
}

pub async fn update(state: &AppState, request: UpdateAccountRequest) -> Result<Account, AppError> {
    let mut account = Account {
        id: request.account_id,
        name: text("name", &request.name)?,
        kind: request.kind,
        owner: text("owner", &request.owner)?,
        bank_name: text("bankName", &request.bank_name)?,
    };
    let mut tx = security::pool(state)?.begin_with("BEGIN IMMEDIATE").await?;
    account.owner =
        owner_beside_others(&mut tx, Some(account.id), &account.name, account.owner).await?;
    let stored = sqlx::query!("SELECT id, owner FROM accounts")
        .fetch_all(&mut *tx)
        .await?;
    let before = stored.iter().find(|row| row.id == account.id);
    let updated = sqlx::query!(
        "UPDATE accounts SET name = ?, kind = ?, owner = ?, bank_name = ? WHERE id = ?",
        account.name,
        account.kind,
        account.owner,
        account.bank_name,
        account.id,
    )
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(no_account());
    }
    if let Some(before) = before
        && !before.owner.trim().is_empty()
        && before.owner != account.owner
        && !stored
            .iter()
            .any(|row| row.id != account.id && same(&row.owner, &before.owner))
    {
        budget::rename_owner(&mut tx, &before.owner, &account.owner).await?;
    }
    tx.commit().await?;
    Ok(account)
}

pub async fn delete_counts(
    state: &AppState,
    request: DeleteAccountRequest,
) -> Result<AccountDeleteCounts, AppError> {
    let mut conn = security::pool(state)?.acquire().await?;
    let import_count = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "count!: u32" FROM imports WHERE account_id = ?"#,
        request.account_id,
    )
    .fetch_one(&mut *conn)
    .await?;
    let filter = LedgerFilter {
        scope: AccountScope::One(request.account_id),
        ..LedgerFilter::default()
    };
    Ok(AccountDeleteCounts {
        import_count,
        transaction_count: ledger::count(&mut conn, &filter).await?,
    })
}

fn last_account() -> AppError {
    AppError::Validation("You can't delete your only account.".into())
}

fn no_account() -> AppError {
    AppError::NotFound("That account doesn't exist.".into())
}

pub async fn delete(state: &AppState, request: DeleteAccountRequest) -> Result<(), AppError> {
    let id = request.account_id;
    let row = sqlx::query!(
        r#"SELECT COUNT(*) AS "total!: u32", COUNT(CASE WHEN id = ? THEN 1 END) AS "found!: u32"
           FROM accounts"#,
        id,
    )
    .fetch_one(&security::pool(state)?)
    .await?;
    if row.found == 0 {
        return Err(no_account());
    }
    if row.total == 1 {
        return Err(last_account());
    }
    backup::before_delete(state).await?;
    let mut tx = security::pool(state)?.begin().await?;
    let files = attachments::files_of_account(&mut tx, id).await?;
    sqlx::query!("DELETE FROM raw_transactions WHERE account_id = ?", id)
        .execute(&mut *tx)
        .await?;
    sqlx::query!("DELETE FROM imports WHERE account_id = ?", id)
        .execute(&mut *tx)
        .await?;
    let deleted = sqlx::query!("DELETE FROM accounts WHERE id = ?", id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if deleted == 0 {
        return Err(no_account());
    }
    let left = sqlx::query_scalar!(r#"SELECT COUNT(*) AS "count!: u32" FROM accounts"#)
        .fetch_one(&mut *tx)
        .await?;
    if left == 0 {
        return Err(last_account());
    }
    tx.commit().await?;
    attachments::delete_files(state, &files);
    Ok(())
}

pub async fn reveal(
    state: &AppState,
    request: RevealAccountNumbersRequest,
) -> Result<AccountNumbers, AppError> {
    let pool = &security::pool(state)?;
    let key = security::session_key(state)?;
    let row: Option<(Vec<u8>, Vec<u8>)> =
        sqlx::query_as("SELECT account_number, routing_number FROM accounts WHERE id = ?")
            .bind(request.account_id)
            .fetch_optional(pool)
            .await?;
    let (account_number, routing_number) = row.ok_or_else(no_account)?;
    Ok(AccountNumbers {
        account_number: decrypt_text(&key, ACCOUNT_NUMBER_AAD, &account_number)?,
        routing_number: decrypt_text(&key, ROUTING_NUMBER_AAD, &routing_number)?,
    })
}

fn decrypt_text(key: &DataKey, aad: &[u8], blob: &[u8]) -> Result<String, AppError> {
    String::from_utf8(crypto::decrypt(key, aad, blob)?.to_vec())
        .map_err(|_| AppError::Crypto("A stored value isn't valid text.".into()))
}

#[cfg(test)]
pub fn sample_account() -> NewAccount {
    NewAccount {
        name: " Checking ".into(),
        kind: AccountKind::Checking,
        owner: "Sherlock".into(),
        bank_name: "First Bank".into(),
        account_number: "1234 5678 9012".into(),
        routing_number: "011 000 015".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{TestDb, run};
    use crate::types::{
        MatchField, MatchMode, RuleInput, SaveNicknameRuleRequest, SetTransactionCategoryRequest,
    };

    fn savings(owner: &str) -> NewAccount {
        NewAccount {
            name: " Rainy day ".into(),
            kind: AccountKind::Savings,
            owner: owner.into(),
            bank_name: " Second Bank ".into(),
            account_number: "9876 5432".into(),
            routing_number: "021000021".into(),
        }
    }

    fn reveal_numbers(db: &TestDb, account_id: i64) -> (String, String) {
        let numbers = run(reveal(
            &db.state,
            RevealAccountNumbersRequest { account_id },
        ))
        .unwrap();
        (numbers.account_number, numbers.routing_number)
    }

    #[test]
    fn add_stores_kind_and_encrypted_numbers() {
        let db = TestDb::unlocked("accounts-add");
        let added = run(add(&db.state, savings("Alex"))).unwrap();
        assert_eq!(added.name, "Rainy day");
        assert_eq!(added.kind, AccountKind::Savings);
        assert_eq!(added.owner, "Alex");
        assert_eq!(added.bank_name, "Second Bank");

        let listed = run(list(&db.state)).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].kind, AccountKind::Checking);
        assert_eq!(listed[1].id, added.id);
        assert_eq!(listed[1].kind, AccountKind::Savings);
        assert_eq!(
            reveal_numbers(&db, added.id),
            ("98765432".into(), "021000021".into())
        );
        let blob: Vec<u8> = run(sqlx::query_scalar(
            "SELECT account_number FROM accounts WHERE id = ?",
        )
        .bind(added.id)
        .fetch_one(&db.pool()))
        .unwrap();
        assert!(!blob.windows(8).any(|w| w == b"98765432"));
    }

    fn find(db: &TestDb, number: &str, routing: Option<&str>) -> Option<i64> {
        let key = security::session_key(&db.state).unwrap();
        let pool = db.pool();
        run(async {
            find_by_number(&mut pool.acquire().await.unwrap(), &key, number, routing).await
        })
        .unwrap()
    }

    #[test]
    fn find_by_number_matches_decrypted_numbers_ignoring_spaces() {
        let db = TestDb::unlocked("accounts-find-by-number");
        let savings = run(add(&db.state, savings("Alex"))).unwrap();

        assert_eq!(find(&db, "123456789012", None), Some(1));
        assert_eq!(find(&db, " 1234 5678 9012 ", Some("011000015")), Some(1));
        assert_eq!(find(&db, "98765432", None), Some(savings.id));
        assert_eq!(find(&db, "98765432", Some("021 000 021")), Some(savings.id));

        assert_eq!(find(&db, "98765432", Some("011000015")), None);
        assert_eq!(find(&db, "5432", None), None);
        assert_eq!(find(&db, "11112222", None), None);
    }

    #[test]
    fn adding_existing_numbers_returns_that_account() {
        let db = TestDb::unlocked("accounts-add-existing");
        let again = NewAccount {
            name: "Duplicate".into(),
            kind: AccountKind::Savings,
            ..sample_account()
        };
        let returned = run(add(&db.state, again)).unwrap();
        assert_eq!(
            (returned.id, returned.name.as_str(), returned.kind),
            (1, "Checking", AccountKind::Checking)
        );
        assert_eq!(run(list(&db.state)).unwrap().len(), 1);

        let other_bank = NewAccount {
            name: "Other bank".into(),
            routing_number: "021000021".into(),
            ..sample_account()
        };
        let added = run(add(&db.state, other_bank)).unwrap();
        assert_ne!(added.id, 1);
        assert_eq!(run(list(&db.state)).unwrap().len(), 2);
    }

    #[test]
    fn add_needs_the_data_key() {
        let db = TestDb::new("accounts-add-locked");
        assert!(matches!(
            run(add(&db.state, savings("Alex"))),
            Err(AppError::Locked(_))
        ));
    }

    fn edit(db: &TestDb, account_id: i64, name: &str, owner: &str) -> Result<Account, AppError> {
        run(update(
            &db.state,
            UpdateAccountRequest {
                account_id,
                name: name.into(),
                kind: AccountKind::Checking,
                owner: owner.into(),
                bank_name: "First Bank".into(),
            },
        ))
    }

    fn message<T>(result: Result<T, AppError>) -> String {
        match result {
            Err(AppError::Validation(message)) => message,
            Err(other) => panic!("expected a validation error, got {other:?}"),
            Ok(_) => panic!("expected a validation error, got a saved account"),
        }
    }

    #[test]
    fn an_account_needs_an_owner() {
        let db = TestDb::unlocked("accounts-owner-required");
        let blank = "owner must not be empty";
        assert_eq!(message(run(add(&db.state, savings("   ")))), blank);
        assert_eq!(message(edit(&db, 1, "Checking", " ")), blank);

        db.exec("UPDATE accounts SET owner = '' WHERE id = 1");
        assert_eq!(run(list(&db.state)).unwrap()[0].owner, "");
        assert_eq!(message(edit(&db, 1, "Bills", "")), blank);
        assert_eq!(edit(&db, 1, "Bills", "Jo").unwrap().owner, "Jo");
    }

    #[test]
    fn a_name_another_account_has_is_refused() {
        let db = TestDb::unlocked("accounts-name-taken");
        let taken = "You already have an account with this name. Choose another.";
        let named = |name: &str| NewAccount {
            name: name.into(),
            ..savings("Alex")
        };
        for name in ["Checking", " cHECKING "] {
            assert_eq!(message(run(add(&db.state, named(name)))), taken);
        }
        let added = run(add(&db.state, named("Épargne"))).unwrap();
        assert_eq!(message(edit(&db, added.id, " checking", "Alex")), taken);
        assert_eq!(message(edit(&db, 1, "éPARGNE", "Alex")), taken);
        assert_eq!(edit(&db, 1, "CHECKING", "Alex").unwrap().name, "CHECKING");
        assert_eq!(run(list(&db.state)).unwrap().len(), 2);
    }

    #[test]
    fn the_form_knows_the_taken_name_message() {
        let db = TestDb::unlocked("accounts-name-message");
        let again = NewAccount {
            name: "Checking".into(),
            ..savings("Alex")
        };
        let message = message(run(add(&db.state, again)));
        assert!(include_str!("../../src/lib/validation.ts").contains(&format!("\"{message}\"")));
    }

    #[test]
    fn saves_at_the_same_time_let_one_take_the_name() {
        let taken = "You already have an account with this name. Choose another.";
        let one_wins = |results: Vec<Result<Account, AppError>>| {
            let (saved, refused): (Vec<_>, Vec<_>) = results.into_iter().partition(Result::is_ok);
            assert_eq!(saved.len(), 1);
            for result in refused {
                assert_eq!(message(result), taken);
            }
        };
        for round in 0..5 {
            let db = TestDb::unlocked("accounts-same-time");
            let added = std::thread::scope(|scope| {
                let threads: Vec<_> = (0..8)
                    .map(|n| {
                        let account = NewAccount {
                            account_number: format!("{round}{n}5555"),
                            ..savings("Alex")
                        };
                        let state = &db.state;
                        scope.spawn(move || run(add(state, account)))
                    })
                    .collect();
                threads.into_iter().map(|t| t.join().unwrap()).collect()
            });
            one_wins(added);

            let ids: Vec<i64> = (0..8).map(|n| db.account(&format!("Spare {n}"))).collect();
            let edited = std::thread::scope(|scope| {
                let threads: Vec<_> = ids
                    .iter()
                    .map(|&id| {
                        let db = &db;
                        scope.spawn(move || edit(db, id, "Shared", "Alex"))
                    })
                    .collect();
                threads.into_iter().map(|t| t.join().unwrap()).collect()
            });
            one_wins(edited);
        }
    }

    #[test]
    fn an_owner_takes_the_spelling_another_account_uses() {
        let db = TestDb::unlocked("accounts-owner-spelling");
        assert_eq!(
            edit(&db, 1, "Checking", "SHERLOCK").unwrap().owner,
            "SHERLOCK"
        );
        assert_eq!(edit(&db, 1, "Checking", "Sam").unwrap().owner, "Sam");

        let added = run(add(&db.state, savings(" sam "))).unwrap();
        assert_eq!(added.owner, "Sam");
        assert_eq!(
            edit(&db, added.id, "Rainy day", "SAM").unwrap().owner,
            "Sam"
        );
        let owners: Vec<_> = run(list(&db.state))
            .unwrap()
            .into_iter()
            .map(|a| a.owner)
            .collect();
        assert_eq!(owners, ["Sam", "Sam"]);
    }

    #[test]
    fn update_changes_name_type_owner_bank_and_keeps_numbers() {
        let db = TestDb::unlocked("accounts-update");
        let before = reveal_numbers(&db, 1);
        let request = UpdateAccountRequest {
            account_id: 1,
            name: " Bills ".into(),
            kind: AccountKind::Savings,
            owner: " Jo ".into(),
            bank_name: " Third Bank ".into(),
        };
        let edited = run(update(&db.state, request)).unwrap();
        assert_eq!(
            (
                edited.id,
                edited.name.as_str(),
                edited.kind,
                edited.owner.as_str()
            ),
            (1, "Bills", AccountKind::Savings, "Jo")
        );
        assert_eq!(edited.bank_name, "Third Bank");
        let listed = run(list(&db.state)).unwrap();
        assert_eq!(listed[0].name, "Bills");
        assert_eq!(listed[0].kind, AccountKind::Savings);
        assert_eq!(reveal_numbers(&db, 1), before);
    }

    #[test]
    fn update_rejects_bad_text_and_unknown_accounts() {
        let db = TestDb::unlocked("accounts-update-bad");
        let request = |account_id, name: &str| UpdateAccountRequest {
            account_id,
            name: name.into(),
            kind: AccountKind::Checking,
            owner: "Jo".into(),
            bank_name: "Bank".into(),
        };
        assert!(matches!(
            run(update(&db.state, request(1, "  "))),
            Err(AppError::Validation(m)) if m == "name must not be empty"
        ));
        assert!(matches!(
            run(update(&db.state, request(99, "Ok"))),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn errors_never_contain_the_numbers() {
        let db = TestDb::unlocked("accounts-error-numbers");
        for (account_number, routing_number) in [
            ("98765", "021000022"),
            ("987654321098765432", "021000021"),
            ("98765x", "021000021"),
            ("98765", "02100002"),
        ] {
            let account = NewAccount {
                account_number: account_number.into(),
                routing_number: routing_number.into(),
                ..savings("Alex")
            };
            let Err(AppError::Validation(message)) = run(add(&db.state, account)) else {
                panic!("expected a validation error");
            };
            assert!(!message.contains("98765"), "{message}");
            assert!(!message.contains("0210000"), "{message}");
        }
    }

    fn delete_account(db: &TestDb, account_id: i64) -> Result<(), AppError> {
        run(delete(&db.state, DeleteAccountRequest { account_id }))
    }

    fn backup_files(db: &TestDb) -> Vec<String> {
        std::fs::read_dir(db.dir.join("backups"))
            .map(|entries| {
                entries
                    .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                    .collect()
            })
            .unwrap_or_default()
    }

    fn texts(db: &TestDb, sql: &'static str) -> Vec<String> {
        run(sqlx::query_scalar(sql).fetch_all(&db.pool())).unwrap()
    }

    fn owned_rows(db: &TestDb) -> Vec<String> {
        texts(
            db,
            "SELECT 'account ' || id || ' ' || name FROM accounts
             UNION ALL SELECT 'import ' || account_id || ' ' || id FROM imports
             UNION ALL SELECT 'row ' || account_id || ' ' || id FROM raw_transactions
             UNION ALL SELECT 'overlay ' || r.account_id || ' ' || r.id || ' '
                 || t.user_category_id || ' ' || t.note
                 FROM transaction_categories t
                 JOIN raw_transactions r ON r.id = t.raw_transaction_id
             UNION ALL SELECT 'match ' || r.account_id || ' ' || r.id
                 FROM nickname_matches m
                 JOIN raw_transactions r ON r.id = m.raw_transaction_id
             ORDER BY 1",
        )
    }

    fn unplug_backups(db: &TestDb) {
        run(crate::db::set_meta(
            &db.pool(),
            "backup_folder",
            db.dir.join("unplugged").to_str().unwrap(),
        ))
        .unwrap();
    }

    #[test]
    fn delete_counts_report_imports_and_transactions() {
        let db = TestDb::new("accounts-delete-counts");
        let savings = db.account("Savings");
        db.row().insert();
        db.row().account(savings).insert();
        db.row().account(savings).insert();
        db.exec(
            "INSERT INTO imports (id, account_id, file_name, format, balance_check) \
             VALUES (10, 2, 'b.ofx', 'ofx', 'notChecked')",
        );
        db.row().account(savings).import(10).insert();

        let counts = run(delete_counts(
            &db.state,
            DeleteAccountRequest {
                account_id: savings,
            },
        ))
        .unwrap();
        assert_eq!((counts.import_count, counts.transaction_count), (2, 3));
    }

    #[test]
    fn delete_removes_the_account_its_rows_and_overlays_and_keeps_others() {
        let db = TestDb::new("accounts-delete");
        let savings = db.account("Savings");
        let kept = db.row().desc("COFFEE").insert();
        let gone = db.row().account(savings).desc("COFFEE").insert();
        run(crate::nicknames::save_rule(
            &db.state,
            SaveNicknameRuleRequest {
                name: "Coffee".into(),
                rule: RuleInput {
                    mode: MatchMode::Contains,
                    field: MatchField::Description,
                    pattern: "coffee".into(),
                },
                default_category_id: None,
            },
        ))
        .unwrap();
        for transaction_id in [kept, gone] {
            run(crate::overlay::set_category(
                &db.state,
                SetTransactionCategoryRequest {
                    transaction_id,
                    category_id: Some(1),
                    note: Some("mine".into()),
                },
            ))
            .unwrap();
        }
        let categories = || {
            texts(
                &db,
                "SELECT id || '|' || name || '|' || description || '|' || kind || '|' \
                 || sort_order FROM categories ORDER BY id",
            )
        };
        let categories_before = categories();
        let before = owned_rows(&db);
        assert_eq!(before.len(), 10, "{before:?}");

        delete_account(&db, savings).unwrap();

        let expected: Vec<_> = before
            .into_iter()
            .filter(|row| row.split(' ').nth(1) != Some("2"))
            .collect();
        assert_eq!(owned_rows(&db), expected);
        assert_eq!(
            texts(
                &db,
                "SELECT CAST(raw_transaction_id AS TEXT) FROM transaction_categories
                 UNION ALL SELECT CAST(raw_transaction_id AS TEXT) FROM nickname_matches"
            ),
            [kept.to_string(), kept.to_string()]
        );
        assert_eq!(categories(), categories_before);
        let backups = backup_files(&db);
        assert_eq!(backups.len(), 1, "{backups:?}");
        assert!(backups[0].ends_with("-pre-delete.zip"), "{backups:?}");
    }

    #[test]
    fn a_failed_pre_delete_backup_deletes_nothing() {
        let db = TestDb::new("accounts-delete-no-backup");
        let savings = db.account("Savings");
        db.row().account(savings).insert();
        unplug_backups(&db);
        let before = owned_rows(&db);
        match delete_account(&db, savings) {
            Err(AppError::Backup(message)) => assert!(
                message.starts_with(
                    "Couldn't back up before deleting the account, so nothing was deleted: "
                ),
                "{message}"
            ),
            other => panic!("expected a Backup error, got {other:?}"),
        }
        assert_eq!(owned_rows(&db), before);
    }

    #[test]
    fn the_last_account_cannot_be_deleted() {
        let db = TestDb::new("accounts-delete-last");
        db.row().insert();
        let before = owned_rows(&db);
        match delete_account(&db, 1) {
            Err(AppError::Validation(message)) => {
                assert_eq!(message, "You can't delete your only account.")
            }
            other => panic!("expected a Validation error, got {other:?}"),
        }
        assert_eq!(owned_rows(&db), before);
        assert!(backup_files(&db).is_empty());
    }

    #[test]
    fn delete_errors_never_contain_the_numbers() {
        let db = TestDb::unlocked("accounts-delete-error-numbers");
        let check = |error: AppError| {
            let message = format!("{error} {error:?}");
            for number in ["123456789012", "011000015"] {
                assert!(!message.contains(number), "{message}");
            }
        };
        check(delete_account(&db, 1).unwrap_err());
        let savings = run(add(&db.state, savings("Alex"))).unwrap().id;
        let unknown = delete_account(&db, 99).unwrap_err();
        assert!(matches!(unknown, AppError::NotFound(_)));
        assert!(backup_files(&db).is_empty());
        check(unknown);
        unplug_backups(&db);
        for account_id in [1, savings] {
            let error = delete_account(&db, account_id).unwrap_err();
            let message = format!("{error} {error:?}");
            assert!(!message.contains("98765432"), "{message}");
            assert!(!message.contains("021000021"), "{message}");
            check(error);
        }
    }

    fn with(change: impl FnOnce(&mut NewAccount)) -> Result<NewAccount, String> {
        let mut account = sample_account();
        change(&mut account);
        validate(account).map_err(|error| match error {
            AppError::Validation(message) => message,
            _ => panic!("expected a validation error"),
        })
    }

    #[test]
    fn validate_trims_text_and_strips_spaces_from_numbers() {
        let account = with(|_| {}).unwrap();
        assert_eq!(account.name, "Checking");
        assert_eq!(account.account_number, "123456789012");
        assert_eq!(account.routing_number, "011000015");
    }

    #[test]
    fn text_fields_are_1_to_100_chars() {
        for (field, set) in [
            ("name", (|a, v| a.name = v) as fn(&mut NewAccount, String)),
            ("owner", |a, v| a.owner = v),
            ("bankName", |a, v| a.bank_name = v),
        ] {
            assert!(with(|a| set(a, "é".repeat(100))).is_ok());
            assert!(with(|a| set(a, format!("  {}  ", "a".repeat(100)))).is_ok());
            assert!(with(|a| set(a, "a".into())).is_ok());
            assert_eq!(
                with(|a| set(a, "a".repeat(101))).err().unwrap(),
                format!("{field} must be at most 100 characters")
            );
        }
        for (field, set) in [
            ("name", (|a, v| a.name = v) as fn(&mut NewAccount, String)),
            ("owner", |a, v| a.owner = v),
            ("bankName", |a, v| a.bank_name = v),
        ] {
            assert_eq!(
                with(|a| set(a, "   ".into())).err().unwrap(),
                format!("{field} must not be empty")
            );
        }
    }

    #[test]
    fn account_number_is_4_to_17_digits() {
        let error = "accountNumber must be 4 to 17 digits";
        assert!(with(|a| a.account_number = "1234".into()).is_ok());
        assert!(with(|a| a.account_number = "1".repeat(17)).is_ok());
        assert_eq!(
            with(|a| a.account_number = "123".into()).err().unwrap(),
            error
        );
        assert_eq!(
            with(|a| a.account_number = "1".repeat(18)).err().unwrap(),
            error
        );
        assert_eq!(
            with(|a| a.account_number = "1234a".into()).err().unwrap(),
            error
        );
        assert_eq!(
            with(|a| a.account_number = "12-34".into()).err().unwrap(),
            error
        );
    }

    #[test]
    fn routing_number_is_9_digits_with_aba_checksum() {
        let length = "routingNumber must be exactly 9 digits";
        assert!(with(|a| a.routing_number = "021000021".into()).is_ok());
        assert_eq!(
            with(|a| a.routing_number = "011000016".into())
                .err()
                .unwrap(),
            "routingNumber must be a valid ABA routing number"
        );
        assert_eq!(
            with(|a| a.routing_number = "01100001".into())
                .err()
                .unwrap(),
            length
        );
        assert_eq!(
            with(|a| a.routing_number = "0110000150".into())
                .err()
                .unwrap(),
            length
        );
        assert_eq!(
            with(|a| a.routing_number = "01100001x".into())
                .err()
                .unwrap(),
            length
        );
    }
}

#[cfg(test)]
mod line_tests {
    use super::*;
    use crate::lines;
    use crate::testkit::{TestDb, run};
    use crate::types::{Cents, LineInput, SaveTransactionLinesRequest};

    #[test]
    fn deleting_an_account_removes_its_lines() {
        let db = TestDb::new("accounts-delete-lines");
        db.account("Savings");
        let kept = db.row().amount(Cents::new(-1000)).insert();
        let gone = db.row().account(2).amount(Cents::new(-2000)).insert();
        for id in [kept, gone] {
            let line = LineInput {
                name: "Part".into(),
                amount: "1.00".into(),
                category_id: None,
            };
            run(lines::save(
                &db.state,
                SaveTransactionLinesRequest {
                    transaction_id: id,
                    lines: vec![line],
                },
            ))
            .unwrap();
        }

        run(delete(&db.state, DeleteAccountRequest { account_id: 2 })).unwrap();

        let left: Vec<i64> = run(sqlx::query_scalar(
            "SELECT raw_transaction_id FROM transaction_lines",
        )
        .fetch_all(&db.pool()))
        .unwrap();
        assert_eq!(left, [kept]);
    }
}
