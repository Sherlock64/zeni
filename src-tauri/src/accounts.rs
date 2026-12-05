use sqlx::{SqliteConnection, SqlitePool};

use crate::crypto::{self, ACCOUNT_NUMBER_AAD, ROUTING_NUMBER_AAD};
use crate::security;
use crate::types::{
    Account, AccountKind, AccountNumbers, AppError, AppState, DataKey, NewAccount,
    RevealAccountNumbersRequest, UpdateAccountRequest,
};

const MAX_TEXT_CHARS: usize = 100;

/// Trims the text fields and strips spaces from the numbers; rejects anything out of range.
pub fn validate(account: NewAccount) -> Result<NewAccount, AppError> {
    Ok(NewAccount {
        name: text("name", &account.name)?,
        kind: account.kind,
        owner: owner(&account.owner)?,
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

/// Like `text`, but blank means no owner and is kept as "".
fn owner(value: &str) -> Result<String, AppError> {
    if value.trim().is_empty() {
        return Ok(String::new());
    }
    text("owner", value)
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

/// Inserts a validated account, encrypting its numbers with `key`, and returns its id.
pub async fn insert(
    connection: &mut SqliteConnection,
    key: &DataKey,
    account: &NewAccount,
) -> Result<i64, AppError> {
    let account_number =
        crypto::encrypt(key, ACCOUNT_NUMBER_AAD, account.account_number.as_bytes())?;
    let routing_number =
        crypto::encrypt(key, ROUTING_NUMBER_AAD, account.routing_number.as_bytes())?;
    let id = sqlx::query_scalar!(
        "INSERT INTO accounts (name, kind, owner, bank_name, account_number, routing_number)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
        account.name,
        account.kind,
        account.owner,
        account.bank_name,
        account_number,
        routing_number,
    )
    .fetch_one(connection)
    .await?;
    Ok(id)
}

/// The plain-text fields of every account, by id. Works locked or unlocked.
pub async fn list(state: &AppState) -> Result<Vec<Account>, AppError> {
    let pool: &SqlitePool = &security::pool(state)?;
    Ok(sqlx::query_as!(
        Account,
        r#"SELECT id, name, kind AS "kind: AccountKind", owner, bank_name FROM accounts ORDER BY id"#
    )
    .fetch_all(pool)
    .await?)
}

/// Validates and adds an account, encrypting its numbers. Needs the data key in memory.
pub async fn add(state: &AppState, account: NewAccount) -> Result<Account, AppError> {
    let account = validate(account)?;
    let pool = security::pool(state)?;
    let key = security::session_key(state)?;
    let id = insert(&mut *pool.acquire().await?, &key, &account).await?;
    Ok(Account {
        id,
        name: account.name,
        kind: account.kind,
        owner: account.owner,
        bank_name: account.bank_name,
    })
}

/// Changes an account's name, type, owner and bank; its numbers can't be edited.
pub async fn update(state: &AppState, request: UpdateAccountRequest) -> Result<Account, AppError> {
    let account = Account {
        id: request.account_id,
        name: text("name", &request.name)?,
        kind: request.kind,
        owner: owner(&request.owner)?,
        bank_name: text("bankName", &request.bank_name)?,
    };
    let pool = security::pool(state)?;
    let updated = sqlx::query!(
        "UPDATE accounts SET name = ?, kind = ?, owner = ?, bank_name = ? WHERE id = ?",
        account.name,
        account.kind,
        account.owner,
        account.bank_name,
        account.id,
    )
    .execute(&pool)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(AppError::NotFound("That account doesn't exist.".into()));
    }
    Ok(account)
}

/// Decrypts one account's numbers. Needs the data key in memory.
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
    let (account_number, routing_number) =
        row.ok_or_else(|| AppError::NotFound("That account doesn't exist.".into()))?;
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

    #[test]
    fn add_needs_the_data_key() {
        let db = TestDb::new("accounts-add-locked");
        assert!(matches!(
            run(add(&db.state, savings("Alex"))),
            Err(AppError::Locked(_))
        ));
    }

    #[test]
    fn blank_owner_is_no_owner() {
        let db = TestDb::unlocked("accounts-blank-owner");
        let added = run(add(&db.state, savings("   "))).unwrap();
        assert_eq!(added.owner, "");
        let edited = run(update(
            &db.state,
            UpdateAccountRequest {
                account_id: 1,
                name: "Checking".into(),
                kind: AccountKind::Checking,
                owner: " ".into(),
                bank_name: "First Bank".into(),
            },
        ))
        .unwrap();
        assert_eq!(edited.owner, "");
        assert!(
            run(list(&db.state))
                .unwrap()
                .iter()
                .all(|a| a.owner.is_empty())
        );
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
            owner: String::new(),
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
    fn text_fields_are_at_most_100_chars_and_only_owner_may_be_blank() {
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
        assert!(with(|a| a.owner = "   ".into()).is_ok());
        for (field, set) in [
            ("name", (|a, v| a.name = v) as fn(&mut NewAccount, String)),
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
