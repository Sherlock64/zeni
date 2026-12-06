//! OFX/QFX/CSV import into `imports` and `raw_transactions` (preview, review, commit), import
//! history and revert.

use std::collections::HashSet;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::{MutexGuard, PoisonError};

use sqlx::{SqliteConnection, SqlitePool};

use crate::types::{
    AccountNeeded, AppError, AppState, BalanceCheck, Cents, ChooseImportAccountRequest,
    CommitImportRequest, CsvMapping, CsvMappingNeeded, CsvPreviewRow, ExistingRows, ImportFormat,
    ImportRecord, ImportReview, ImportStep, ImportSummary, ParsedStatement, ParsedTransaction,
    PendingImport, PendingStep, PriorBalance, RevertImportRequest, ReviewRow, RowPlan,
    SaveCsvLayoutRequest, SuspectedDuplicate,
};
use crate::{accounts, backup, csv_import, csv_layouts, nicknames, ofx, security};

const MAX_FILE_BYTES: u64 = 10 * 1024 * 1024;
/// Data rows shown while mapping a CSV.
const PREVIEW_ROWS: usize = 5;

fn pending(state: &AppState) -> MutexGuard<'_, Option<PendingImport>> {
    state
        .pending_import
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
}

fn nothing_pending() -> AppError {
    AppError::NotFound("There is no import waiting. Choose the file again.".into())
}

/// The pending CSV's file name, account and text, while it waits for a mapping.
fn mapping_file(pending: &Option<PendingImport>) -> Result<(&str, i64, &str), AppError> {
    match pending {
        Some(PendingImport {
            file_name,
            step: PendingStep::Mapping { account_id, text },
        }) => Ok((file_name, *account_id, text)),
        _ => Err(nothing_pending()),
    }
}

/// Reads the file at `path`, then previews it into `account_id` (see `import_text`).
pub async fn import_path(
    state: &AppState,
    path: &Path,
    account_id: Option<i64>,
) -> Result<ImportStep, AppError> {
    security::pool(state)?;
    *pending(state) = None;
    let format = match path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("ofx") => ImportFormat::Ofx,
        Some("qfx") => ImportFormat::Qfx,
        Some("csv") => ImportFormat::Csv,
        _ => {
            return Err(AppError::Import(
                "Zeni imports .ofx, .qfx and .csv files only.".into(),
            ));
        }
    };
    // Reads at most one byte past the limit, so a huge file is never loaded.
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(MAX_FILE_BYTES + 1).read_to_end(&mut bytes))
        .map_err(|error| AppError::Import(format!("Couldn't read the file: {error}")))?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err(AppError::Import("This file is larger than 10 MiB.".into()));
    }
    // Not UTF-8: mapping each byte to a char decodes the file as Latin-1.
    let text = String::from_utf8(bytes)
        .unwrap_or_else(|error| error.into_bytes().into_iter().map(char::from).collect());
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let account_id = match format {
        ImportFormat::Csv => account_id,
        ImportFormat::Ofx | ImportFormat::Qfx => file_account(state, &text).await?,
    };
    import_text(state, file_name, format, text, account_id).await
}

/// The account whose number an OFX/QFX file carries; `None` when none does. A file without
/// an account number is rejected.
async fn file_account(state: &AppState, text: &str) -> Result<Option<i64>, AppError> {
    let Some(number) = ofx::account_id(text) else {
        return Err(AppError::Import(
            "This file doesn't say which account it is for, so Zeni can't import it.".into(),
        ));
    };
    let key = security::session_key(state)?;
    let mut conn = security::pool(state)?.acquire().await?;
    accounts::find_by_number(&mut conn, &key, &number, None).await
}

/// NotFound unless the account exists.
async fn check_account(pool: &SqlitePool, account_id: i64) -> Result<(), AppError> {
    let found: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM accounts WHERE id = ?)")
        .bind(account_id)
        .fetch_one(pool)
        .await?;
    if found {
        Ok(())
    } else {
        Err(AppError::NotFound("That account doesn't exist.".into()))
    }
}

/// Previews a file's text into `account_id`. An OFX/QFX file goes into the account its number
/// matches; a CSV with no account, or an OFX/QFX file matching none, waits for an account; a CSV
/// with an unknown header waits for a mapping.
pub async fn import_text(
    state: &AppState,
    file_name: String,
    format: ImportFormat,
    text: String,
    account_id: Option<i64>,
) -> Result<ImportStep, AppError> {
    let pool = &security::pool(state)?;
    let Some(account_id) = account_id else {
        let account_number = match format {
            ImportFormat::Csv => None,
            ImportFormat::Ofx | ImportFormat::Qfx => ofx::account_id(&text),
        };
        *pending(state) = Some(PendingImport {
            file_name: file_name.clone(),
            step: PendingStep::NeedsAccount { format, text },
        });
        return Ok(ImportStep::NeedsAccount(AccountNeeded {
            file_name,
            account_number,
        }));
    };
    check_account(pool, account_id).await?;
    *pending(state) = None;
    if format != ImportFormat::Csv {
        let statement = ofx::parse(&text)?;
        return import_or_review(state, file_name, format, None, account_id, statement).await;
    }
    let headers = csv_import::read_header(&text)?;
    if let Some(layout) = csv_layouts::find(pool, &csv_import::fingerprint(&headers)).await? {
        let statement = csv_import::parse(&text, &layout.mapping).map_err(|error| match error {
            AppError::Import(message) => AppError::Import(format!(
                "{message} If the saved layout is wrong, edit it in Settings > CSV layouts."
            )),
            other => other,
        })?;
        return import_or_review(
            state,
            file_name,
            format,
            Some(layout.id),
            account_id,
            statement,
        )
        .await;
    }
    let rows = csv_import::sample_rows(&text, PREVIEW_ROWS)?;
    *pending(state) = Some(PendingImport {
        file_name: file_name.clone(),
        step: PendingStep::Mapping { account_id, text },
    });
    Ok(ImportStep::NeedsMapping(CsvMappingNeeded {
        file_name,
        headers,
        rows,
    }))
}

/// The pending CSV's first rows parsed with a draft mapping.
pub fn preview_csv_mapping(
    state: &AppState,
    mapping: CsvMapping,
) -> Result<Vec<CsvPreviewRow>, AppError> {
    let pending = pending(state);
    let (_, _, text) = mapping_file(&pending)?;
    csv_layouts::validate_mapping(csv_import::read_header(text)?.len(), &mapping)?;
    csv_import::preview(text, &mapping, PREVIEW_ROWS)
}

/// Parses the whole pending CSV with the mapping, saves the layout and previews the file.
/// A file rejection saves nothing and keeps the file pending, so the mapping can be fixed.
pub async fn save_csv_layout(
    state: &AppState,
    request: SaveCsvLayoutRequest,
) -> Result<ImportStep, AppError> {
    let pool = &security::pool(state)?;
    let (file_name, account_id, fingerprint, statement) = {
        let pending = pending(state);
        let (file_name, account_id, text) = mapping_file(&pending)?;
        let headers = csv_import::read_header(text)?;
        csv_layouts::validate_mapping(headers.len(), &request.mapping)?;
        let statement = csv_import::parse(text, &request.mapping)?;
        (
            file_name.to_owned(),
            account_id,
            csv_import::fingerprint(&headers),
            statement,
        )
    };
    let layout = csv_layouts::insert(pool, &request.name, &fingerprint, &request.mapping).await?;
    import_or_review(
        state,
        file_name,
        ImportFormat::Csv,
        Some(layout.id),
        account_id,
        statement,
    )
    .await
}

/// Continues the import waiting for an account with `request.account_id`; an unknown account is NotFound.
pub async fn choose_import_account(
    state: &AppState,
    request: ChooseImportAccountRequest,
) -> Result<ImportStep, AppError> {
    let pool = &security::pool(state)?;
    // An unknown account keeps the file waiting, so another can be chosen.
    check_account(pool, request.account_id).await?;
    let taken = pending(state).take();
    let Some(PendingImport {
        file_name,
        step: PendingStep::NeedsAccount { format, text },
    }) = taken
    else {
        *pending(state) = taken;
        return Err(nothing_pending());
    };
    import_text(state, file_name, format, text, Some(request.account_id)).await
}

/// Stores the file under review, without the rows answered "Yes, duplicate".
pub async fn commit_import(
    state: &AppState,
    request: CommitImportRequest,
) -> Result<ImportSummary, AppError> {
    let pool = &security::pool(state)?;
    let taken = {
        let mut pending = pending(state);
        let Some(PendingImport {
            step: PendingStep::Review { suspect_rows, .. },
            ..
        }) = pending.as_ref()
        else {
            *pending = None;
            return Err(nothing_pending());
        };
        // A rejected list keeps the review pending, so it can be answered again.
        let mut seen = HashSet::new();
        for row in &request.skip_rows {
            if !suspect_rows.contains(row) {
                return Err(AppError::Validation(format!(
                    "Row {row} isn't a suspected duplicate in this review."
                )));
            }
            if !seen.insert(row) {
                return Err(AppError::Validation(format!(
                    "Row {row} is listed more than once."
                )));
            }
        }
        pending.take()
    };
    let Some(PendingImport {
        file_name,
        step:
            PendingStep::Review {
                account_id,
                format,
                csv_layout_id,
                statement,
                ..
            },
    }) = taken
    else {
        return Err(nothing_pending());
    };
    import_statement(
        pool,
        account_id,
        &file_name,
        format,
        csv_layout_id,
        &statement,
        &request.skip_rows,
    )
    .await
}

/// Drops the pending import; nothing is stored.
pub fn cancel_import(state: &AppState) {
    *pending(state) = None;
}

/// Finds suspected cross-format duplicates. None: imports straight away; some: holds the file for review.
async fn import_or_review(
    state: &AppState,
    file_name: String,
    format: ImportFormat,
    csv_layout_id: Option<i64>,
    account_id: i64,
    statement: ParsedStatement,
) -> Result<ImportStep, AppError> {
    *pending(state) = None;
    let pool = &security::pool(state)?;
    if !statement.currency.eq_ignore_ascii_case("USD") {
        return Err(AppError::Import(format!(
            "Zeni only imports US dollar statements; this file is in {}.",
            statement.currency
        )));
    }
    let pairs = {
        let mut conn = pool.acquire().await?;
        plan_suspects(
            format,
            &statement,
            &existing_rows(&mut conn, account_id, &statement).await?,
        )
    };
    if pairs.is_empty() {
        let summary = import_statement(
            pool,
            account_id,
            &file_name,
            format,
            csv_layout_id,
            &statement,
            &[],
        )
        .await?;
        return Ok(ImportStep::Imported(summary));
    }
    let review = ImportReview {
        file_name: file_name.clone(),
        account_id,
        format,
        pairs,
    };
    let suspect_rows = review.pairs.iter().map(|pair| pair.row_index).collect();
    *pending(state) = Some(PendingImport {
        file_name,
        step: PendingStep::Review {
            account_id,
            format,
            csv_layout_id,
            statement,
            suspect_rows,
        },
    });
    Ok(ImportStep::Review(review))
}

/// Most days between a new row and a stored row from the other format family for a suspect.
const SUSPECT_DAYS: i64 = 2;

/// Reads the account's stored rows that the import plan decides on.
async fn existing_rows(
    conn: &mut SqliteConnection,
    account_id: i64,
    statement: &ParsedStatement,
) -> Result<ExistingRows, AppError> {
    let fitids: Vec<String> = sqlx::query_scalar(
        "SELECT fitid FROM raw_transactions WHERE account_id = ? AND fitid IS NOT NULL",
    )
    .bind(account_id)
    .fetch_all(&mut *conn)
    .await?;
    let dates = statement
        .transactions
        .iter()
        .map(|row| row.posted_date.as_str());
    // An empty statement gives "" twice, which matches no stored row.
    let first = dates.clone().min().unwrap_or_default();
    let last = dates.max().unwrap_or_default();
    let keys: Vec<(String, Cents, String)> = sqlx::query_as(
        "SELECT posted_date, amount_cents, raw_description FROM raw_transactions \
         WHERE account_id = ? AND posted_date BETWEEN ? AND ?",
    )
    .bind(account_id)
    .bind(first)
    .bind(last)
    .fetch_all(&mut *conn)
    .await?;
    let candidates = sqlx::query_as(
        "SELECT r.id, r.posted_date, r.amount_cents, r.raw_description, i.file_name, i.format \
         FROM raw_transactions r JOIN imports i ON i.id = r.import_id WHERE r.account_id = ? \
         AND julianday(r.posted_date) BETWEEN julianday(?) - ? AND julianday(?) + ?",
    )
    .bind(account_id)
    .bind(first)
    .bind(SUSPECT_DAYS)
    .bind(last)
    .bind(SUSPECT_DAYS)
    .fetch_all(&mut *conn)
    .await?;
    let prior_balance = match (statement.ledger_balance_cents, &statement.balance_as_of) {
        (Some(_), Some(as_of)) => prior_balance(conn, account_id, as_of).await?,
        _ => None,
    };
    Ok(ExistingRows {
        fitids: fitids.into_iter().collect(),
        keys: keys.into_iter().collect(),
        candidates,
        prior_balance,
    })
}

/// The latest import's balance as of `as_of` or earlier, and the stored amounts dated after it up to `as_of`.
async fn prior_balance(
    conn: &mut SqliteConnection,
    account_id: i64,
    as_of: &str,
) -> Result<Option<PriorBalance>, AppError> {
    let previous: Option<(Cents, String)> = sqlx::query_as(
        "SELECT ledger_balance_cents, balance_as_of FROM imports WHERE account_id = ? \
         AND ledger_balance_cents IS NOT NULL AND balance_as_of <= ? \
         ORDER BY balance_as_of DESC, id DESC LIMIT 1",
    )
    .bind(account_id)
    .bind(as_of)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((ledger_balance_cents, previous_as_of)) = previous else {
        return Ok(None);
    };
    let amounts = sqlx::query_scalar(
        "SELECT amount_cents FROM raw_transactions \
         WHERE account_id = ? AND posted_date > ? AND posted_date <= ?",
    )
    .bind(account_id)
    .bind(&previous_as_of)
    .bind(as_of)
    .fetch_all(&mut *conn)
    .await?;
    Ok(Some(PriorBalance {
        ledger_balance_cents,
        as_of: previous_as_of,
        amounts,
    }))
}

/// V3 exact dedupe against stored rows: the same FITID, or, without one, the same
/// date + amount + description in an earlier import.
fn is_stored(row: &ParsedTransaction, existing: &ExistingRows) -> bool {
    match &row.fitid {
        Some(fitid) => existing.fitids.contains(fitid),
        None => existing.keys.contains(&(
            row.posted_date.clone(),
            row.amount_cents,
            row.description.clone(),
        )),
    }
}

/// Plan, R8: for each row that passes exact dedupe, the closest stored row (then lowest id) from
/// the other format family with the same amount, posted within `SUSPECT_DAYS`.
fn plan_suspects(
    format: ImportFormat,
    statement: &ParsedStatement,
    existing: &ExistingRows,
) -> Vec<SuspectedDuplicate> {
    let mut fitids = HashSet::new();
    let mut pairs = Vec::new();
    for (row_index, row) in (0u32..).zip(&statement.transactions) {
        let repeated_in_file = row
            .fitid
            .as_ref()
            .is_some_and(|fitid| !fitids.insert(fitid));
        if repeated_in_file || is_stored(row, existing) {
            continue;
        }
        let Some(day) = nicknames::days_from_iso(&row.posted_date) else {
            continue;
        };
        let closest = existing
            .candidates
            .iter()
            .filter(|stored| {
                stored.amount_cents == row.amount_cents
                    && (stored.format == ImportFormat::Csv) != (format == ImportFormat::Csv)
            })
            .filter_map(|stored| {
                let distance = (nicknames::days_from_iso(&stored.posted_date)? - day).abs();
                (distance <= SUSPECT_DAYS).then_some((distance, stored))
            })
            .min_by_key(|(distance, stored)| (*distance, stored.id));
        if let Some((_, stored)) = closest {
            pairs.push(SuspectedDuplicate {
                row_index,
                new_row: ReviewRow {
                    posted_date: row.posted_date.clone(),
                    amount_cents: row.amount_cents,
                    description: row.description.clone(),
                },
                existing: ReviewRow {
                    posted_date: stored.posted_date.clone(),
                    amount_cents: stored.amount_cents,
                    description: stored.description.clone(),
                },
                existing_file_name: stored.file_name.clone(),
                existing_format: stored.format,
            });
        }
    }
    pairs
}

/// Plan for a commit: the rows to store (not in `skip_rows`, not duplicates) and the balance check.
fn plan_rows(
    statement: &ParsedStatement,
    skip_rows: &[u32],
    existing: &ExistingRows,
) -> Result<RowPlan, AppError> {
    let skip_rows: HashSet<u32> = skip_rows.iter().copied().collect();
    let mut fitids = HashSet::new();
    let (mut new_rows, mut duplicates, mut review_skipped) = (Vec::new(), 0, 0);
    for (row_index, row) in (0u32..).zip(&statement.transactions) {
        if skip_rows.contains(&row_index) {
            review_skipped += 1;
            continue;
        }
        // Without a FITID, only rows from earlier imports count, so two equal rows in one file both stay.
        let repeated_in_file = row
            .fitid
            .as_ref()
            .is_some_and(|fitid| !fitids.insert(fitid));
        if repeated_in_file || is_stored(row, existing) {
            duplicates += 1;
        } else {
            new_rows.push(row_index);
        }
    }
    let new_amounts = new_rows
        .iter()
        .map(|&index| &statement.transactions[index as usize]);
    let (balance_check, expected_balance_cents) =
        plan_balance(statement, new_amounts, existing.prior_balance.as_ref())?;
    Ok(RowPlan {
        new_rows,
        duplicates,
        review_skipped,
        balance_check,
        expected_balance_cents,
    })
}

/// Compares the file's ledger balance with the prior import's balance plus the stored and new rows
/// dated after its as-of date, up to and including this file's as-of date.
fn plan_balance<'a>(
    statement: &ParsedStatement,
    new_rows: impl Iterator<Item = &'a ParsedTransaction>,
    prior: Option<&PriorBalance>,
) -> Result<(BalanceCheck, Option<Cents>), AppError> {
    let (Some(ledger), Some(as_of)) = (statement.ledger_balance_cents, &statement.balance_as_of)
    else {
        return Ok((BalanceCheck::NotChecked, None));
    };
    let Some(prior) = prior else {
        return Ok((BalanceCheck::Baseline, None));
    };
    let new_amounts = new_rows
        .filter(|row| row.posted_date > prior.as_of && row.posted_date <= *as_of)
        .map(|row| row.amount_cents);
    let too_large = || AppError::Import("The statement amounts are too large.".into());
    let expected = Cents::checked_sum(prior.amounts.iter().copied().chain(new_amounts))
        .and_then(|change| prior.ledger_balance_cents.checked_add(change))
        .ok_or_else(too_large)?;
    let check = if expected == ledger {
        BalanceCheck::Passed
    } else {
        BalanceCheck::Mismatch
    };
    Ok((check, Some(expected)))
}

/// Shell: plans the commit inside one transaction, then stores the import and its new rows and
/// matches nicknames. The unique FITID index is the last guard against a duplicate.
async fn import_statement(
    pool: &SqlitePool,
    account_id: i64,
    file_name: &str,
    format: ImportFormat,
    csv_layout_id: Option<i64>,
    statement: &ParsedStatement,
    skip_rows: &[u32],
) -> Result<ImportSummary, AppError> {
    let mut tx = pool.begin().await?;
    let existing = existing_rows(&mut tx, account_id, statement).await?;
    let plan = plan_rows(statement, skip_rows, &existing)?;
    let import_id = sqlx::query(
        "INSERT INTO imports (account_id, file_name, format, ledger_balance_cents, balance_as_of, balance_check, \
         csv_layout_id, file_balance_check, expected_balance_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(account_id)
    .bind(file_name)
    .bind(format)
    .bind(statement.ledger_balance_cents)
    .bind(&statement.balance_as_of)
    .bind(plan.balance_check)
    .bind(csv_layout_id)
    .bind(statement.file_balance_check)
    .bind(plan.expected_balance_cents)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();
    for &index in &plan.new_rows {
        let row = &statement.transactions[index as usize];
        sqlx::query(
            "INSERT INTO raw_transactions (import_id, account_id, fitid, posted_date, amount_cents, \
             raw_description, memo, transaction_type, running_balance_cents, bank_category, original_row) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(import_id)
        .bind(account_id)
        .bind(&row.fitid)
        .bind(&row.posted_date)
        .bind(row.amount_cents)
        .bind(&row.description)
        .bind(&row.memo)
        .bind(&row.transaction_type)
        .bind(row.running_balance_cents)
        .bind(&row.bank_category)
        .bind(&row.original)
        .execute(&mut *tx)
        .await?;
    }
    nicknames::match_import(&mut tx, import_id).await?;
    tx.commit().await?;

    Ok(ImportSummary {
        import_id,
        file_name: file_name.into(),
        account_id,
        format,
        added: plan.new_rows.len() as u32,
        duplicates: plan.duplicates,
        balance_check: plan.balance_check,
        ledger_balance_cents: statement.ledger_balance_cents,
        expected_balance_cents: plan.expected_balance_cents,
        not_posted: statement.not_posted,
        review_skipped: plan.review_skipped,
        file_balance_check: statement.file_balance_check,
        categorize_notice: None,
    })
}

/// Every import, newest first.
pub async fn list(state: &AppState) -> Result<Vec<ImportRecord>, AppError> {
    Ok(sqlx::query_as(
        "SELECT id, file_name, format, imported_at, account_id, \
         (SELECT COUNT(*) FROM raw_transactions r WHERE r.import_id = imports.id) AS row_count, \
         ledger_balance_cents, balance_as_of, expected_balance_cents, balance_check, file_balance_check \
         FROM imports ORDER BY id DESC",
    )
    .fetch_all(&security::pool(state)?)
    .await?)
}

/// Takes a pre-revert backup, then deletes one import and its raw rows in one transaction.
pub async fn revert(state: &AppState, request: RevertImportRequest) -> Result<(), AppError> {
    backup::before_revert(state).await?;
    let mut tx = security::pool(state)?.begin().await?;
    sqlx::query("DELETE FROM raw_transactions WHERE import_id = ?")
        .bind(request.import_id)
        .execute(&mut *tx)
        .await?;
    let deleted = sqlx::query("DELETE FROM imports WHERE id = ?")
        .bind(request.import_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if deleted == 0 {
        return Err(AppError::NotFound("That import no longer exists.".into()));
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use crate::testkit::{
        self, MAX_PROPERTY_ROWS, PROPERTY_CENTS, TestDb, fixture_path, fixture_savings, missing_db,
        proptest_config, run,
    };
    use crate::types::{AccountNeeded, FileBalanceCheck, ParsedTransaction, SuspectCandidate};
    use proptest::prelude::*;
    use std::path::PathBuf;

    /// A two-row CSV whose header no layout knows yet; `simple_mapping` reads it.
    fn simple_csv(dir: &Path) -> PathBuf {
        let path = dir.join("simple.csv");
        std::fs::write(
            &path,
            "Date,Description,Amount\n2026-10-01,Coffee,-5.00\n2026-10-02,Tea,-3.00\n",
        )
        .unwrap();
        path
    }

    fn simple_mapping() -> CsvMapping {
        CsvMapping {
            date_format: crate::types::DateFormat::YyyyMmDd,
            posted_date: 0,
            description: 1,
            amount: crate::types::AmountColumns::Signed { column: 2 },
            transaction_id: None,
            memo: None,
            transaction_type: None,
            running_balance: None,
            posting_status: None,
            bank_category: None,
        }
    }

    fn save_simple(state: &AppState) -> Result<ImportStep, AppError> {
        run(save_csv_layout(
            state,
            SaveCsvLayoutRequest {
                name: "Simple".into(),
                mapping: simple_mapping(),
            },
        ))
    }

    fn step(state: &AppState, file: &str, account_id: Option<i64>) -> Result<ImportStep, AppError> {
        run(import_path(state, &fixture_path(file), account_id))
    }

    fn choose(state: &AppState, account_id: i64) -> Result<ImportStep, AppError> {
        run(choose_import_account(
            state,
            ChooseImportAccountRequest { account_id },
        ))
    }

    fn needed(step: ImportStep) -> AccountNeeded {
        match step {
            ImportStep::NeedsAccount(needed) => needed,
            other => panic!("expected NeedsAccount, got {other:?}"),
        }
    }

    fn summary_of(step: ImportStep) -> ImportSummary {
        match step {
            ImportStep::Imported(summary) => summary,
            other => panic!("expected Imported, got {other:?}"),
        }
    }

    /// (account id, stored raw rows), by account.
    fn account_rows(pool: &SqlitePool) -> Vec<(i64, i64)> {
        run(sqlx::query_as(
            "SELECT account_id, COUNT(*) FROM raw_transactions GROUP BY account_id ORDER BY 1",
        )
        .fetch_all(pool))
        .unwrap()
    }

    fn row(
        fitid: Option<&str>,
        date: &str,
        amount_cents: i64,
        description: &str,
    ) -> ParsedTransaction {
        ParsedTransaction {
            fitid: fitid.map(Into::into),
            posted_date: date.into(),
            amount_cents: Cents::new(amount_cents),
            description: description.into(),
            memo: None,
            transaction_type: None,
            running_balance_cents: None,
            bank_category: None,
            original: "<STMTTRN></STMTTRN>".into(),
        }
    }

    fn statement(
        ledger: Option<(i64, &str)>,
        transactions: Vec<ParsedTransaction>,
    ) -> ParsedStatement {
        ParsedStatement {
            currency: "USD".into(),
            ledger_balance_cents: ledger.map(|(cents, _)| Cents::new(cents)),
            balance_as_of: ledger.map(|(_, date)| date.into()),
            transactions,
            not_posted: 0,
            file_balance_check: FileBalanceCheck::NotChecked,
        }
    }

    /// Previews `statement` as an OFX file named "a.ofx".
    async fn try_import(
        state: &AppState,
        statement: &ParsedStatement,
    ) -> Result<ImportStep, AppError> {
        import_or_review(
            state,
            "a.ofx".into(),
            ImportFormat::Ofx,
            None,
            1,
            statement.clone(),
        )
        .await
    }

    async fn import(state: &AppState, statement: &ParsedStatement) -> ImportSummary {
        match try_import(state, statement).await.unwrap() {
            ImportStep::Imported(summary) => summary,
            other => panic!("expected Imported, got {other:?}"),
        }
    }

    /// Stored rows for the plan: FITIDs, earlier keys, candidates and the prior balance.
    fn existing(
        fitids: &[&str],
        keys: &[(&str, i64, &str)],
        candidates: &[(i64, &str, i64, ImportFormat)],
        prior: Option<(i64, &str, &[i64])>,
    ) -> ExistingRows {
        ExistingRows {
            fitids: fitids.iter().map(|&fitid| fitid.into()).collect(),
            keys: keys
                .iter()
                .map(|&(date, cents, text)| (date.into(), Cents::new(cents), text.into()))
                .collect(),
            candidates: candidates
                .iter()
                .map(|&(id, date, cents, format)| SuspectCandidate {
                    id,
                    posted_date: date.into(),
                    amount_cents: Cents::new(cents),
                    description: format!("stored {id}"),
                    file_name: format!("{id}.file"),
                    format,
                })
                .collect(),
            prior_balance: prior.map(|(cents, as_of, amounts)| PriorBalance {
                ledger_balance_cents: Cents::new(cents),
                as_of: as_of.into(),
                amounts: amounts.iter().map(|&cents| Cents::new(cents)).collect(),
            }),
        }
    }

    fn plan(
        new_rows: &[u32],
        duplicates: u32,
        review_skipped: u32,
        balance_check: BalanceCheck,
        expected: Option<i64>,
    ) -> RowPlan {
        RowPlan {
            new_rows: new_rows.to_vec(),
            duplicates,
            review_skipped,
            balance_check,
            expected_balance_cents: expected.map(Cents::new),
        }
    }

    #[test]
    fn import_plan_decides_rows_suspects_and_balance() {
        use BalanceCheck::{Baseline, Mismatch, NotChecked, Passed};
        let none = existing(&[], &[], &[], None);
        let coffee = |fitid| row(fitid, "2024-01-05", -450, "Coffee");
        let rows: Vec<(&str, ParsedStatement, Vec<u32>, ExistingRows, RowPlan)> = vec![
            (
                "no FITID: equal to an earlier import is a duplicate",
                statement(
                    None,
                    vec![coffee(None), row(None, "2024-01-05", -450, "Tea")],
                ),
                vec![],
                existing(&[], &[("2024-01-05", -450, "Coffee")], &[], None),
                plan(&[1], 1, 0, NotChecked, None),
            ),
            (
                "no FITID: two equal rows in one file are both new",
                statement(None, vec![coffee(None), coffee(None)]),
                vec![],
                none,
                plan(&[0, 1], 0, 0, NotChecked, None),
            ),
            (
                "FITID repeated in one file counts once; a stored FITID is a duplicate",
                statement(
                    None,
                    vec![coffee(Some("A")), coffee(Some("A")), coffee(Some("B"))],
                ),
                vec![],
                existing(&["B"], &[("2024-01-05", -450, "Coffee")], &[], None),
                plan(&[0], 2, 0, NotChecked, None),
            ),
            (
                "a skipped row is not stored and does not take its FITID",
                statement(None, vec![coffee(Some("A")), coffee(Some("A"))]),
                vec![0],
                existing(&[], &[], &[], None),
                plan(&[1], 0, 1, NotChecked, None),
            ),
            (
                "first import with a balance is the baseline",
                statement(Some((1000, "2024-01-31")), vec![coffee(None)]),
                vec![],
                existing(&[], &[], &[], None),
                plan(&[0], 0, 0, Baseline, None),
            ),
            (
                "no ledger balance is not checked, even with a prior import",
                statement(None, vec![coffee(None)]),
                vec![],
                existing(&[], &[], &[], Some((1000, "2024-01-01", &[]))),
                plan(&[0], 0, 0, NotChecked, None),
            ),
            (
                "prior + stored + new rows after its date, up to this one, passes",
                statement(
                    Some((550, "2024-01-31")),
                    vec![
                        row(None, "2024-01-01", -7, "on the prior date"),
                        coffee(None),
                        row(None, "2024-02-01", -9, "after this date"),
                        row(Some("S"), "2024-01-31", -8, "stored"),
                    ],
                ),
                vec![],
                existing(&["S"], &[], &[], Some((1000, "2024-01-01", &[100, -100]))),
                plan(&[0, 1, 2], 1, 0, Passed, Some(550)),
            ),
            (
                "a different ledger balance is a mismatch",
                statement(Some((551, "2024-01-31")), vec![coffee(None)]),
                vec![],
                existing(&[], &[], &[], Some((1000, "2024-01-01", &[]))),
                plan(&[0], 0, 0, Mismatch, Some(550)),
            ),
        ];
        for (name, statement, skip, existing, expected) in rows {
            assert_eq!(
                plan_rows(&statement, &skip, &existing).unwrap(),
                expected,
                "{name}"
            );
        }

        let overflowing = statement(
            Some((0, "2024-01-31")),
            vec![row(None, "2024-01-05", 1, "a")],
        );
        let error = plan_rows(
            &overflowing,
            &[],
            &existing(&[], &[], &[], Some((i64::MAX, "2024-01-01", &[]))),
        )
        .unwrap_err();
        assert!(
            matches!(&error, AppError::Import(message) if message == "The statement amounts are too large."),
            "{error:?}"
        );

        use ImportFormat::{Csv, Ofx, Qfx};
        // Name, new file's format, its rows, stored rows, expected (row index, candidate id).
        type SuspectCase = (
            &'static str,
            ImportFormat,
            Vec<ParsedTransaction>,
            ExistingRows,
            Vec<(u32, i64)>,
        );
        let suspects: Vec<SuspectCase> = vec![
            (
                "other format, exact amount, 2 days away is a suspect; 3 days is not",
                Csv,
                vec![
                    row(None, "2024-01-05", -450, "a"),
                    row(None, "2024-01-06", -450, "b"),
                ],
                existing(&[], &[], &[(1, "2024-01-03", -450, Qfx)], None),
                vec![(0, 1)],
            ),
            (
                "same format family, another amount or a stored row is no suspect",
                Ofx,
                vec![
                    row(None, "2024-01-05", -450, "a"),
                    row(Some("S"), "2024-01-05", -9, "b"),
                    row(None, "2024-01-05", -1, "c"),
                ],
                existing(
                    &["S"],
                    &[],
                    &[
                        (1, "2024-01-05", -450, Qfx),
                        (2, "2024-01-05", -9, Csv),
                        (3, "2024-01-05", -2, Csv),
                    ],
                    None,
                ),
                vec![],
            ),
            (
                "the closest stored row wins, then the lowest id",
                Ofx,
                vec![
                    row(None, "2024-01-05", -450, "a"),
                    row(None, "2024-01-10", -5, "b"),
                ],
                existing(
                    &[],
                    &[],
                    &[
                        (3, "2024-01-06", -450, Csv),
                        (2, "2024-01-04", -450, Csv),
                        (1, "2024-01-07", -450, Csv),
                        (5, "2024-01-11", -5, Csv),
                        (4, "2024-01-12", -5, Csv),
                    ],
                    None,
                ),
                vec![(0, 2), (1, 5)],
            ),
            (
                "an earlier row with the same key or a repeated FITID is no suspect",
                Ofx,
                vec![
                    row(None, "2024-01-05", -450, "a"),
                    row(Some("F"), "2024-01-05", -9, "b"),
                    row(Some("F"), "2024-01-05", -9, "b"),
                ],
                existing(
                    &[],
                    &[("2024-01-05", -450, "a")],
                    &[(1, "2024-01-05", -450, Csv), (2, "2024-01-05", -9, Csv)],
                    None,
                ),
                vec![(1, 2)],
            ),
            (
                "days count across a leap day",
                Csv,
                vec![
                    row(None, "2024-03-01", -1, "a"),
                    row(None, "2023-03-01", -2, "b"),
                ],
                existing(
                    &[],
                    &[],
                    &[(1, "2024-02-28", -1, Ofx), (2, "2023-02-26", -2, Ofx)],
                    None,
                ),
                vec![(0, 1)],
            ),
        ];
        for (name, format, transactions, existing, expected) in suspects {
            let pairs = plan_suspects(format, &statement(None, transactions), &existing);
            let found: Vec<(u32, i64)> = pairs
                .iter()
                .map(|pair| {
                    let id = existing
                        .candidates
                        .iter()
                        .find(|stored| stored.description == pair.existing.description)
                        .unwrap()
                        .id;
                    (pair.row_index, id)
                })
                .collect();
            assert_eq!(found, expected, "{name}");
        }
    }

    fn counts(summary: &ImportSummary) -> (u32, u32) {
        (summary.added, summary.duplicates)
    }

    #[test]
    fn same_as_of_date_compares_with_the_earlier_import() {
        let TestDb {
            state, dir: _dir, ..
        } = TestDb::new("imports-same-as-of");
        tauri::async_runtime::block_on(async {
            let rows = || vec![row(Some("A"), "2026-10-01", -500, "COFFEE")];
            let first = import(&state, &statement(Some((100_000, "2026-10-01")), rows())).await;
            assert_eq!(first.balance_check, BalanceCheck::Baseline);

            let again = import(&state, &statement(Some((100_000, "2026-10-01")), rows())).await;
            assert_eq!(again.balance_check, BalanceCheck::Passed);
            assert_eq!(again.expected_balance_cents, Some(Cents::new(100_000)));

            let other = import(&state, &statement(Some((100_700, "2026-10-01")), vec![])).await;
            assert_eq!(other.balance_check, BalanceCheck::Mismatch);
            assert_eq!(other.ledger_balance_cents, Some(Cents::new(100_700)));
            assert_eq!(other.expected_balance_cents, Some(Cents::new(100_000)));
        });
    }

    #[test]
    fn revert_removes_exactly_one_import_and_its_rows() {
        let TestDb { state, dir, .. } = TestDb::new("imports-revert");
        tauri::async_runtime::block_on(async {
            let first = import(
                &state,
                &statement(None, vec![row(Some("A"), "2026-10-01", 1, "X")]),
            )
            .await;
            let second = import(
                &state,
                &statement(None, vec![row(Some("B"), "2026-10-02", 2, "Y")]),
            )
            .await;
            revert(
                &state,
                RevertImportRequest {
                    import_id: first.import_id,
                },
            )
            .await
            .unwrap();
            let backups: Vec<_> = std::fs::read_dir(dir.join("backups"))
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect();
            assert_eq!(backups.len(), 1);
            assert!(backups[0].ends_with("-pre-revert.db"), "{backups:?}");
            let records = list(&state).await.unwrap();
            assert_eq!(records.len(), 1);
            assert_eq!((records[0].id, records[0].row_count), (second.import_id, 1));
            let (rows,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM raw_transactions")
                .fetch_one(&security::pool(&state).unwrap())
                .await
                .unwrap();
            assert_eq!(rows, 1);
            // Reverting makes the rows importable again.
            let again = import(
                &state,
                &statement(None, vec![row(Some("A"), "2026-10-01", 1, "X")]),
            )
            .await;
            assert_eq!(counts(&again), (1, 0));

            for id in [first.import_id, 999] {
                let error = revert(&state, RevertImportRequest { import_id: id }).await;
                assert!(matches!(error, Err(AppError::NotFound(_))));
            }
        });
    }

    /// V5: commit fills the nickname lookup for its new rows; duplicates add none; revert cascades.
    #[test]
    fn nickname_matches_follow_commit_and_revert() {
        use crate::types::{MatchField, MatchMode, RuleInput, SaveNicknameRuleRequest};
        let TestDb {
            state, dir: _dir, ..
        } = TestDb::new("imports-nicknames");
        tauri::async_runtime::block_on(async {
            let pool = security::pool(&state).unwrap();
            let lookup = || async {
                let rows: Vec<(i64,)> =
                    sqlx::query_as("SELECT raw_transaction_id FROM nickname_matches ORDER BY 1")
                        .fetch_all(&pool)
                        .await
                        .unwrap();
                rows.into_iter().map(|(id,)| id).collect::<Vec<_>>()
            };
            nicknames::save_rule(
                &state,
                SaveNicknameRuleRequest {
                    name: "Coffee".into(),
                    rule: RuleInput {
                        mode: MatchMode::Contains,
                        field: MatchField::Description,
                        pattern: "coffee".into(),
                    },
                    default_category_id: None,
                },
            )
            .await
            .unwrap();
            let coffee = || nicknames::list(&state);
            let first = statement(
                None,
                vec![
                    row(Some("A"), "2026-10-01", -1, "COFFEE ONE"),
                    row(Some("B"), "2026-10-02", -1, "TEA"),
                ],
            );
            let first = import(&state, &first).await;
            assert_eq!(lookup().await, [1]);
            let second = statement(None, vec![row(Some("C"), "2026-10-05", -1, "coffee two")]);
            import(&state, &second).await;
            assert_eq!(lookup().await, [1, 3]);
            let n = &coffee().await.unwrap()[0];
            assert_eq!(
                (n.match_count, n.last_matched.as_deref()),
                (2, Some("2026-10-05"))
            );

            // An all-duplicate re-import adds no rows and no lookup rows.
            assert_eq!(counts(&import(&state, &second).await), (0, 1));
            assert_eq!(lookup().await, [1, 3]);

            // Revert cascades; count and last matched fall back to what remains.
            revert(&state, RevertImportRequest { import_id: 2 })
                .await
                .unwrap();
            assert_eq!(lookup().await, [1]);
            let n = &coffee().await.unwrap()[0];
            assert_eq!(
                (n.match_count, n.last_matched.as_deref()),
                (1, Some("2026-10-01"))
            );
            revert(
                &state,
                RevertImportRequest {
                    import_id: first.import_id,
                },
            )
            .await
            .unwrap();
            assert!(lookup().await.is_empty());
            let n = &coffee().await.unwrap()[0];
            assert_eq!((n.match_count, n.last_matched.as_deref()), (0, None));
            assert!(n.stale);
        });
    }

    #[test]
    fn a_failed_pre_revert_backup_reverts_nothing() {
        let TestDb { state, dir, .. } = TestDb::new("imports-revert-no-backup");
        tauri::async_runtime::block_on(async {
            let summary = import(
                &state,
                &statement(None, vec![row(Some("A"), "2026-10-01", 1, "X")]),
            )
            .await;
            let unplugged = dir.join("unplugged");
            sqlx::query("INSERT INTO app_meta (key, value) VALUES ('backup_folder', ?)")
                .bind(unplugged.to_str().unwrap())
                .execute(&security::pool(&state).unwrap())
                .await
                .unwrap();
            let request = RevertImportRequest {
                import_id: summary.import_id,
            };
            match revert(&state, request).await {
                Err(AppError::Backup(message)) => assert!(
                    message.starts_with(
                        "Couldn't back up before reverting, so nothing was reverted: "
                    ),
                    "{message}"
                ),
                other => panic!("expected a Backup error, got {other:?}"),
            }
            assert_eq!(list(&state).await.unwrap().len(), 1);
        });
    }

    #[test]
    fn import_needs_us_dollars() {
        let TestDb {
            state, dir: _dir, ..
        } = TestDb::new("imports-rejects");
        tauri::async_runtime::block_on(async {
            let usd = statement(None, vec![row(Some("A"), "2026-10-01", 1, "X")]);
            let euro = ParsedStatement {
                currency: "EUR".into(),
                ..usd
            };
            match try_import(&state, &euro).await {
                Err(AppError::Import(message)) => assert_eq!(
                    message,
                    "Zeni only imports US dollar statements; this file is in EUR."
                ),
                other => panic!("expected an import error, got {other:?}"),
            }
            assert!(list(&state).await.unwrap().is_empty());
        });
    }

    /// AC7: dedupe is per account, so one file goes into checking and savings in full.
    #[test]
    fn same_file_into_checking_and_savings_flags_no_duplicates() {
        let f = TestDb::new("imports-two-accounts");
        let savings = f.account("Savings");
        let csv = simple_csv(&f.dir);
        assert!(matches!(
            run(import_path(&f.state, &csv, Some(1))).unwrap(),
            ImportStep::NeedsMapping(_)
        ));
        let checking = summary_of(save_simple(&f.state).unwrap());
        assert_eq!(
            (checking.account_id, checking.added, checking.duplicates),
            (1, 2, 0)
        );

        let into_savings = summary_of(run(import_path(&f.state, &csv, Some(savings))).unwrap());
        assert_eq!(
            (
                into_savings.account_id,
                into_savings.added,
                into_savings.duplicates
            ),
            (savings, 2, 0)
        );
        assert_eq!(account_rows(&f.pool()), [(1, 2), (savings, 2)]);
        let records: Vec<i64> = run(list(&f.state))
            .unwrap()
            .iter()
            .map(|record| record.account_id)
            .collect();
        assert_eq!(records, [savings, 1]);

        // Within savings the same rows are now duplicates.
        let again = summary_of(run(import_path(&f.state, &csv, Some(savings))).unwrap());
        assert_eq!(
            (again.account_id, again.added, again.duplicates),
            (savings, 0, 2)
        );
    }

    /// AC2: an OFX/QFX file goes into the account whose number it carries, even if another was picked.
    #[test]
    fn ofx_file_picks_its_matching_account_over_the_picked_one() {
        let db = TestDb::unlocked("imports-ofx-match");
        let savings = db.add_account(fixture_savings());
        let first = summary_of(step(&db.state, "savings-sgml.qfx", Some(1)).unwrap());
        assert_eq!(
            (first.account_id, first.added, first.balance_check),
            (savings, 3, BalanceCheck::Baseline)
        );
        // With no account picked the file still finds its own.
        let second = summary_of(step(&db.state, "savings-xml.ofx", None).unwrap());
        assert_eq!(
            (second.account_id, second.added, second.balance_check),
            (savings, 3, BalanceCheck::Passed)
        );
        assert_eq!(account_rows(&db.pool()), [(savings, 6)]);
    }

    /// AC3: no account carries the file's number, so it waits for one, with the number to prefill.
    #[test]
    fn unmatched_ofx_needs_an_account_with_its_number() {
        let db = TestDb::unlocked("imports-ofx-unmatched");
        for picked in [Some(1), None] {
            let needed = needed(step(&db.state, "savings-sgml.qfx", picked).unwrap());
            assert_eq!(
                (needed.file_name.as_str(), needed.account_number.as_deref()),
                ("savings-sgml.qfx", Some("1111111111")),
                "picked {picked:?}"
            );
        }
        assert!(run(list(&db.state)).unwrap().is_empty());
        assert!(account_rows(&db.pool()).is_empty());
    }

    /// AC3: the account made for a waiting file takes its rows; an unknown account is NotFound.
    #[test]
    fn choose_import_account_imports_into_the_new_account() {
        let db = TestDb::unlocked("imports-choose-account");
        needed(step(&db.state, "savings-sgml.qfx", Some(1)).unwrap());
        assert!(matches!(choose(&db.state, 999), Err(AppError::NotFound(_))));
        assert!(run(list(&db.state)).unwrap().is_empty());

        needed(step(&db.state, "savings-sgml.qfx", Some(1)).unwrap());
        let savings = db.add_account(fixture_savings());
        let summary = summary_of(choose(&db.state, savings).unwrap());
        assert_eq!(
            (
                summary.account_id,
                summary.file_name.as_str(),
                summary.added,
                summary.balance_check
            ),
            (savings, "savings-sgml.qfx", 3, BalanceCheck::Baseline)
        );
        assert_eq!(account_rows(&db.pool()), [(savings, 3)]);
        // Nothing waits any more.
        assert!(matches!(
            choose(&db.state, savings),
            Err(AppError::NotFound(_))
        ));
    }

    /// Amendment 3: an OFX/QFX file without its own account number is rejected; nothing is stored or pending.
    #[test]
    fn ofx_without_an_account_id_is_rejected() {
        let TestDb { state, dir, .. } = TestDb::new("imports-ofx-no-acctid");
        let fixture = std::fs::read_to_string(fixture_path("checking-no-fitid.ofx")).unwrap();
        let without = |tags: &[&str]| {
            fixture
                .lines()
                .filter(|line| !tags.iter().any(|tag| line.starts_with(tag)))
                .collect::<Vec<_>>()
                .join("\n")
        };
        let block = [
            "<BANKACCTFROM>",
            "<BANKID>",
            "<ACCTID>",
            "<ACCTTYPE>",
            "</BANKACCTFROM>",
        ];
        for (name, text) in [
            ("no-acctid.ofx", without(&["<ACCTID>"])),
            ("no-bankacctfrom.qfx", without(&block)),
        ] {
            let path = dir.join(name);
            std::fs::write(&path, text).unwrap();
            for picked in [Some(1), None] {
                match run(import_path(&state, &path, picked)) {
                    Err(AppError::Import(message)) => assert!(!message.is_empty()),
                    other => {
                        panic!("{name}, picked {picked:?}: expected an Import error, got {other:?}")
                    }
                }
            }
        }
        assert!(run(list(&state)).unwrap().is_empty());
        assert!(matches!(choose(&state, 1), Err(AppError::NotFound(_))));
    }

    /// AC9: the file's account number reaches only `AccountNeeded`, never an error or `Debug` output.
    #[test]
    fn account_numbers_stay_out_of_errors() {
        let db = TestDb::unlocked("imports-number-errors");
        let waiting = step(&db.state, "savings-sgml.qfx", Some(1)).unwrap();
        assert!(!format!("{waiting:?}").contains("1111111111"));
        needed(waiting);
        let errors = [
            preview_csv_mapping(&db.state, simple_mapping()).unwrap_err(),
            save_simple(&db.state).unwrap_err(),
            choose(&db.state, 999).unwrap_err(),
            run(commit_import(
                &db.state,
                CommitImportRequest { skip_rows: vec![] },
            ))
            .unwrap_err(),
        ];
        for error in errors {
            let shown = format!(
                "{error} {error:?} {}",
                serde_json::to_string(&error).unwrap()
            );
            assert!(!shown.contains("1111111111"), "{shown}");
        }
    }

    /// The chosen account goes with the pending mapping and review, and the commit stores into it.
    #[test]
    fn mapping_and_review_keep_the_chosen_account() {
        let f = TestDb::new("imports-review-account");
        let savings = f.account("Savings");
        let text = std::fs::read_to_string(fixture_path("checking-xml.ofx")).unwrap();
        let ofx = summary_of(
            run(import_text(
                &f.state,
                "checking-xml.ofx".into(),
                ImportFormat::Ofx,
                text,
                Some(savings),
            ))
            .unwrap(),
        );
        assert_eq!((ofx.account_id, ofx.added), (savings, 8));

        // The overlapping CSV (fixtures README) is reviewed against savings' rows.
        assert!(matches!(
            step(&f.state, "checking-overlap-ofx.csv", Some(savings)).unwrap(),
            ImportStep::NeedsMapping(_)
        ));
        let review = match save_simple(&f.state).unwrap() {
            ImportStep::Review(review) => review,
            other => panic!("expected Review, got {other:?}"),
        };
        assert_eq!((review.account_id, review.pairs.len()), (savings, 3));
        let summary = run(commit_import(
            &f.state,
            CommitImportRequest { skip_rows: vec![] },
        ))
        .unwrap();
        assert_eq!((summary.account_id, summary.added), (savings, 5));
        assert_eq!(account_rows(&f.pool()), [(savings, 13)]);
    }

    #[test]
    fn import_path_checks_extension_size_and_readability() {
        let TestDb { state, dir, .. } = TestDb::new("imports-path");
        tauri::async_runtime::block_on(async {
            let message = |result: Result<ImportStep, AppError>| match result {
                Err(AppError::Import(message)) => message,
                other => panic!("expected an import error, got {other:?}"),
            };
            for name in ["a.txt", "a", "a.ofx.txt", "a.csv.xls"] {
                let path = dir.join(name);
                std::fs::write(&path, "OFXHEADER:100").unwrap();
                assert_eq!(
                    message(import_path(&state, &path, Some(1)).await),
                    "Zeni imports .ofx, .qfx and .csv files only."
                );
            }
            // An upper-case extension passes, so the size check is what rejects it.
            let big = dir.join("big.QFX");
            std::fs::write(&big, vec![b' '; 10 * 1024 * 1024 + 1]).unwrap();
            assert_eq!(
                message(import_path(&state, &big, Some(1)).await),
                "This file is larger than 10 MiB."
            );
            // Exactly 10 MiB passes the size check and fails later, in the parser.
            std::fs::write(&big, vec![b' '; 10 * 1024 * 1024]).unwrap();
            assert_ne!(
                message(import_path(&state, &big, Some(1)).await),
                "This file is larger than 10 MiB."
            );
            assert!(
                message(import_path(&state, &dir.join("missing.ofx"), Some(1)).await)
                    .starts_with("Couldn't read the file")
            );
            assert!(list(&state).await.unwrap().is_empty());
        });
    }

    #[test]
    fn import_path_decodes_non_utf8_files_as_latin1() {
        let TestDb { state, dir, .. } =
            TestDb::unlocked_with("imports-latin1", testkit::fixture_checking());
        tauri::async_runtime::block_on(async {
            let fixture = std::fs::read(
                Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/checking-no-fitid.ofx"),
            )
            .unwrap();
            let text = String::from_utf8(fixture).unwrap();
            let mut bytes = text.replace("BOOK NOOK", "CAF\u{1}").into_bytes();
            // Byte 0xE9 alone is invalid UTF-8; in Latin-1 it is "é".
            *bytes.iter_mut().find(|byte| **byte == 1).unwrap() = 0xE9;
            let path = dir.join("latin1.ofx");
            std::fs::write(&path, bytes).unwrap();
            import_path(&state, &path, None).await.unwrap();
            let (description,): (String,) = sqlx::query_as(
                "SELECT raw_description FROM raw_transactions WHERE amount_cents = -1999",
            )
            .fetch_one(&security::pool(&state).unwrap())
            .await
            .unwrap();
            assert_eq!(description, "CAF\u{e9}");
        });
    }

    #[test]
    fn reports_a_missing_database() {
        let state = missing_db();
        tauri::async_runtime::block_on(async {
            assert!(matches!(list(&state).await, Err(AppError::Database(_))));
            let request = RevertImportRequest { import_id: 1 };
            assert!(matches!(
                revert(&state, request).await,
                Err(AppError::Database(_))
            ));
            let path = Path::new("missing.ofx");
            assert!(matches!(
                import_path(&state, path, None).await,
                Err(AppError::Database(_))
            ));
            let commit = CommitImportRequest { skip_rows: vec![] };
            assert!(matches!(
                commit_import(&state, commit).await,
                Err(AppError::Database(_))
            ));
            let save = SaveCsvLayoutRequest {
                name: "Bank".into(),
                mapping: CsvMapping {
                    date_format: crate::types::DateFormat::YyyyMmDd,
                    posted_date: 0,
                    description: 1,
                    amount: crate::types::AmountColumns::Signed { column: 2 },
                    transaction_id: None,
                    memo: None,
                    transaction_type: None,
                    running_balance: None,
                    posting_status: None,
                    bank_category: None,
                },
            };
            assert!(matches!(
                save_csv_layout(&state, save).await,
                Err(AppError::Database(_))
            ));
        });
    }

    /// AC4: a CSV with no account picked asks for one before the layout lookup or mapping, so
    /// no layout is saved until it has one.
    #[test]
    fn csv_without_an_account_asks_before_mapping() {
        let TestDb { state, dir, .. } = TestDb::new("imports-csv-no-account");
        let csv = simple_csv(&dir);
        let layouts = || -> i64 {
            run(sqlx::query_scalar("SELECT COUNT(*) FROM csv_layouts")
                .fetch_one(&security::pool(&state).unwrap()))
            .unwrap()
        };
        let asked = needed(run(import_path(&state, &csv, None)).unwrap());
        assert_eq!(asked.file_name, "simple.csv");
        assert_eq!(asked.account_number, None);
        // It waits for an account, not a mapping.
        assert!(preview_csv_mapping(&state, simple_mapping()).is_err());
        assert_eq!(layouts(), 0);

        assert!(matches!(
            choose(&state, 1).unwrap(),
            ImportStep::NeedsMapping(_)
        ));
        let summary = summary_of(save_simple(&state).unwrap());
        assert_eq!((summary.account_id, summary.added), (1, 2));
        assert_eq!(layouts(), 1);

        // With its layout saved, the CSV still asks for an account first.
        needed(run(import_path(&state, &csv, None)).unwrap());
        assert_eq!(run(list(&state)).unwrap().len(), 1);
    }

    #[test]
    fn pending_steps_without_a_pending_import_are_not_found() {
        let TestDb { state, dir, .. } =
            TestDb::unlocked_with("imports-pending", testkit::fixture_checking());
        tauri::async_runtime::block_on(async {
            let message = |error: AppError| match error {
                AppError::NotFound(message) => message,
                other => panic!("expected NotFound, got {other:?}"),
            };
            let expected = "There is no import waiting. Choose the file again.";
            let mapping = || CsvMapping {
                date_format: crate::types::DateFormat::YyyyMmDd,
                posted_date: 0,
                description: 1,
                amount: crate::types::AmountColumns::Signed { column: 2 },
                transaction_id: None,
                memo: None,
                transaction_type: None,
                running_balance: None,
                posting_status: None,
                bank_category: None,
            };
            let save = || SaveCsvLayoutRequest {
                name: "Simple".into(),
                mapping: mapping(),
            };
            let commit = || CommitImportRequest { skip_rows: vec![] };
            cancel_import(&state);
            assert_eq!(
                message(preview_csv_mapping(&state, mapping()).unwrap_err()),
                expected
            );
            assert_eq!(
                message(save_csv_layout(&state, save()).await.unwrap_err()),
                expected
            );
            assert_eq!(
                message(commit_import(&state, commit()).await.unwrap_err()),
                expected
            );
            assert_eq!(
                message(
                    choose_import_account(&state, ChooseImportAccountRequest { account_id: 1 })
                        .await
                        .unwrap_err()
                ),
                expected
            );

            // A CSV waiting for a mapping can't be committed, and committing clears it.
            let csv = dir.join("simple.csv");
            std::fs::write(&csv, "Date,Description,Amount\n2026-10-01,Coffee,-5.00\n").unwrap();
            assert!(matches!(
                import_path(&state, &csv, Some(1)).await.unwrap(),
                ImportStep::NeedsMapping(_)
            ));
            assert_eq!(
                message(commit_import(&state, commit()).await.unwrap_err()),
                expected
            );
            assert!(preview_csv_mapping(&state, mapping()).is_err());

            // A bad mapping is a validation error and keeps the file pending.
            import_path(&state, &csv, Some(1)).await.unwrap();
            let bad = CsvMapping {
                description: 0,
                ..mapping()
            };
            assert!(matches!(
                preview_csv_mapping(&state, bad.clone()),
                Err(AppError::Validation(_))
            ));
            let request = SaveCsvLayoutRequest {
                name: "Simple".into(),
                mapping: bad,
            };
            assert!(matches!(
                save_csv_layout(&state, request).await,
                Err(AppError::Validation(_))
            ));
            assert_eq!(preview_csv_mapping(&state, mapping()).unwrap().len(), 1);

            // A new import replaces the pending one.
            let ofx =
                Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/checking-no-fitid.ofx");
            import_path(&state, &ofx, None).await.unwrap();
            assert!(preview_csv_mapping(&state, mapping()).is_err());

            // Saving imports the file and clears the slot.
            import_path(&state, &csv, Some(1)).await.unwrap();
            let step = save_csv_layout(&state, save()).await.unwrap();
            assert!(matches!(step, ImportStep::Imported(ref summary) if summary.added == 1));
            assert!(preview_csv_mapping(&state, mapping()).is_err());
            assert_eq!(list(&state).await.unwrap()[0].format, ImportFormat::Csv);
        });
    }

    /// Migrations 0003/0004: raw rows and imported file values can't be updated, FITIDs are unique per account, and enums are checked.
    #[test]
    fn imports_schema_protects_raw_rows() {
        let dir = db::temp_dir("imports-schema");
        tauri::async_runtime::block_on(async {
            let pool = db::connect(&dir).await.unwrap().pool;
            let run = |sql: &'static str| sqlx::query(sql).execute(&pool);
            run(
                "INSERT INTO accounts (id, name, owner, bank_name, account_number, routing_number) \
                 VALUES (1, 'Checking', 'Sam', 'Bank', x'00', x'00')",
            )
            .await
            .unwrap();
            run(
                "INSERT INTO imports (id, account_id, file_name, format, balance_check) \
                 VALUES (1, 1, 'a.ofx', 'ofx', 'notChecked')",
            )
            .await
            .unwrap();
            assert!(
                run(
                    "INSERT INTO imports (account_id, file_name, format, balance_check) \
                         VALUES (1, 'a.xls', 'xls', 'notChecked')"
                )
                .await
                .is_err()
            );
            assert!(
                run(
                    "INSERT INTO imports (account_id, file_name, format, balance_check) \
                         VALUES (1, 'a.ofx', 'ofx', 'unknown')"
                )
                .await
                .is_err()
            );

            let insert = "INSERT INTO raw_transactions \
                (import_id, account_id, fitid, posted_date, amount_cents, raw_description, original_row) \
                VALUES (1, 1, 'F1', '2026-10-01', -500, 'COFFEE', '<STMTTRN></STMTTRN>')";
            run(insert).await.unwrap();
            assert!(
                run(insert).await.is_err(),
                "duplicate FITID for the account"
            );
            let no_fitid = "INSERT INTO raw_transactions \
                (import_id, account_id, posted_date, amount_cents, raw_description, original_row) \
                VALUES (1, 1, '2026-10-01', -500, 'COFFEE', '')";
            run(no_fitid).await.unwrap();
            run(no_fitid).await.unwrap();

            let error = run("UPDATE raw_transactions SET amount_cents = 0")
                .await
                .unwrap_err();
            assert!(
                error
                    .to_string()
                    .contains("raw transactions are never modified")
            );
            let (amount,): (i64,) =
                sqlx::query_as("SELECT amount_cents FROM raw_transactions WHERE fitid = 'F1'")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(amount, -500);
            run("DELETE FROM raw_transactions WHERE import_id = 1")
                .await
                .unwrap();

            let error = run("UPDATE imports SET ledger_balance_cents = 1")
                .await
                .unwrap_err();
            assert!(
                error
                    .to_string()
                    .contains("imported file data is never modified")
            );
            assert!(run("UPDATE imports SET id = 2").await.is_err());
            // The balance check result is derived, so it may still be written.
            run("UPDATE imports SET expected_balance_cents = 5, balance_check = 'passed'")
                .await
                .unwrap();
        });
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Up to `MAX_PROPERTY_ROWS` rows over a few FITIDs (repeats allowed, maybe with other amounts
    /// or dates), dates and descriptions, so dedupe has work to do.
    fn generated_rows() -> impl Strategy<Value = Vec<ParsedTransaction>> {
        let fitid = prop::option::of(0..8u8);
        let description = prop::sample::select(vec!["Coffee", "Rent", "Tea"]);
        prop::collection::vec(
            (fitid, 1..=9u8, PROPERTY_CENTS, description),
            0..=MAX_PROPERTY_ROWS,
        )
        .prop_map(|rows| {
            rows.into_iter()
                .map(|(fitid, day, cents, description)| {
                    let fitid = fitid.map(|n| format!("F{n}"));
                    row(
                        fitid.as_deref(),
                        &format!("2026-10-0{day}"),
                        cents,
                        description,
                    )
                })
                .collect()
        })
    }

    fn plan_counts(plan: &RowPlan) -> (usize, u32, u32) {
        (plan.new_rows.len(), plan.duplicates, plan.review_skipped)
    }

    #[test]
    fn shuffling_a_statement_keeps_the_plan_counts() {
        // The rows, a shuffled copy, and which FITIDs and rows are already stored.
        let cases = generated_rows().prop_flat_map(|rows| {
            let len = rows.len();
            (
                Just(rows.clone()),
                Just(rows).prop_shuffle(),
                prop::collection::hash_set(0..8u8, 0..4),
                prop::collection::vec(any::<bool>(), len),
            )
        });
        proptest!(proptest_config(256), |((rows, shuffled, fitids, stored) in cases)| {
            let existing = ExistingRows {
                fitids: fitids.iter().map(|n| format!("F{n}")).collect(),
                keys: rows
                    .iter()
                    .zip(&stored)
                    .filter(|(_, stored)| **stored)
                    .map(|(row, _)| (row.posted_date.clone(), row.amount_cents, row.description.clone()))
                    .collect(),
                candidates: Vec::new(),
                prior_balance: None,
            };
            let original = plan_rows(&statement(None, rows), &[], &existing).unwrap();
            let reordered = plan_rows(&statement(None, shuffled), &[], &existing).unwrap();
            prop_assert_eq!(plan_counts(&original), plan_counts(&reordered));
        });
    }

    #[test]
    fn replanning_a_committed_statement_finds_only_duplicates() {
        let db = TestDb::new("replan-property");
        let pool = db.pool();
        proptest!(proptest_config(32), |(rows in generated_rows())| {
            db.exec(
                "DELETE FROM nickname_matches; DELETE FROM transaction_categories; \
                 DELETE FROM raw_transactions; DELETE FROM imports",
            );
            let statement = statement(Some((0, "2026-10-09")), rows);
            let len = statement.transactions.len() as u32;
            let plan = testkit::run(async {
                import_statement(&pool, 1, "a.ofx", ImportFormat::Ofx, None, &statement, &[])
                    .await
                    .unwrap();
                let mut conn = pool.acquire().await.unwrap();
                let existing = existing_rows(&mut conn, 1, &statement).await.unwrap();
                plan_rows(&statement, &[], &existing).unwrap()
            });
            prop_assert_eq!(plan_counts(&plan), (0, len, 0));
        });
    }
}
