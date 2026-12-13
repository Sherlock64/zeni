use std::collections::{BTreeSet, HashSet};

use chrono::NaiveDate;
use sqlx::{SqliteConnection, SqlitePool};

use crate::types::{
    AppError, AppState, Cents, JobCtx, JobKind, JobOutcome, LedgerFilter, LedgerOrder, LedgerPage,
    LinkStatus, LinkTransferRowsRequest, ListTransferLinksRequest, TransferCounts, TransferLink,
    TransferLinkList, TransferLinkRequest, TransferPair, TransferPlan, TransferRow, TransferScan,
    TransferSettings,
};
use crate::{db, jobs, ledger, security};

const AUTO_LINK_KEY: &str = "transfer_auto_link";
const SCAN_DONE_KEY: &str = "transfer_scan_done";
const SCAN_BATCH: usize = 500;
const SCAN_LABEL: &str = "Transfer scan";
const PAGE_SIZES: [u32; 3] = [25, 50, 100];

fn days_apart(a: &str, b: &str) -> Option<i64> {
    let parse = |date: &str| NaiveDate::parse_from_str(date, "%Y-%m-%d").ok();
    Some((parse(a)? - parse(b)?).num_days().abs())
}

fn pair_of(a: &TransferRow, b: &TransferRow) -> Option<TransferPair> {
    let opposite = a.amount.get() != 0 && a.amount.checked_neg() == Some(b.amount);
    if a.account_id == b.account_id || !opposite {
        return None;
    }
    if days_apart(&a.posted_date, &b.posted_date)? > 1 {
        return None;
    }
    let (outflow, inflow) = if a.amount.get() < 0 { (a, b) } else { (b, a) };
    Some(TransferPair {
        outflow_id: outflow.id,
        inflow_id: inflow.id,
    })
}

pub fn plan(
    new_ids: &[i64],
    rows: &[TransferRow],
    existing: &[TransferLink],
    auto_link: bool,
) -> TransferPlan {
    let linked: HashSet<i64> = existing
        .iter()
        .filter(|link| link.status == LinkStatus::Linked)
        .flat_map(|link| [link.pair.outflow_id, link.pair.inflow_id])
        .collect();
    let paired: HashSet<TransferPair> = existing.iter().map(|link| link.pair).collect();
    let candidates = |row: &TransferRow| -> Vec<TransferPair> {
        rows.iter()
            .filter_map(|other| pair_of(row, other))
            .filter(|pair| {
                !paired.contains(pair)
                    && !linked.contains(&pair.outflow_id)
                    && !linked.contains(&pair.inflow_id)
            })
            .collect()
    };
    let mut link = BTreeSet::new();
    let mut suggest = BTreeSet::new();
    for row in rows.iter().filter(|row| new_ids.contains(&row.id)) {
        let mine = candidates(row);
        let only = match mine[..] {
            [pair] if auto_link => {
                let other_id = if pair.outflow_id == row.id {
                    pair.inflow_id
                } else {
                    pair.outflow_id
                };
                rows.iter()
                    .find(|other| other.id == other_id)
                    .is_some_and(|other| candidates(other).len() == 1)
                    .then_some(pair)
            }
            _ => None,
        };
        match only {
            Some(pair) => {
                link.insert(pair);
            }
            None => suggest.extend(mine),
        }
    }
    TransferPlan {
        link: link.into_iter().collect(),
        suggest: suggest.into_iter().collect(),
    }
}

async fn all_links(conn: &mut SqliteConnection) -> Result<Vec<TransferLink>, AppError> {
    Ok(sqlx::query!(
        r#"SELECT outflow_id, inflow_id, status AS "status: LinkStatus" FROM transfer_links"#
    )
    .fetch_all(conn)
    .await?
    .into_iter()
    .map(|row| TransferLink {
        pair: TransferPair {
            outflow_id: row.outflow_id,
            inflow_id: row.inflow_id,
        },
        status: row.status,
    })
    .collect())
}

pub(crate) async fn match_import(
    conn: &mut SqliteConnection,
    import_id: i64,
    auto_link: bool,
) -> Result<(), AppError> {
    let filter = LedgerFilter {
        import_id: Some(import_id),
        ..LedgerFilter::default()
    };
    let new_ids: Vec<i64> = ledger::rows(conn, &filter, LedgerOrder::Id, None)
        .await?
        .into_iter()
        .map(|row| row.transaction.id)
        .collect();
    let (Some(&first), Some(&last)) = (new_ids.first(), new_ids.last()) else {
        return Ok(());
    };
    let rows = ledger::transfer_pool(conn, first, last).await?;
    let existing = all_links(conn).await?;
    let plan = plan(&new_ids, &rows, &existing, auto_link);
    for pair in plan.suggest {
        insert(conn, pair, LinkStatus::Suggested).await?;
    }
    for pair in plan.link {
        link_pair(conn, pair).await?;
    }
    Ok(())
}

pub(crate) async fn insert(
    conn: &mut SqliteConnection,
    pair: TransferPair,
    status: LinkStatus,
) -> Result<(), AppError> {
    sqlx::query!(
        "INSERT INTO transfer_links (outflow_id, inflow_id, status) VALUES (?, ?, ?)",
        pair.outflow_id,
        pair.inflow_id,
        status,
    )
    .execute(conn)
    .await?;
    Ok(())
}

pub(crate) async fn link_pair(
    conn: &mut SqliteConnection,
    pair: TransferPair,
) -> Result<(), AppError> {
    sqlx::query!(
        "INSERT INTO transfer_links (outflow_id, inflow_id, status) VALUES (?1, ?2, 'linked') \
         ON CONFLICT (outflow_id, inflow_id) DO UPDATE SET status = 'linked', \
         updated_at = CURRENT_TIMESTAMP",
        pair.outflow_id,
        pair.inflow_id,
    )
    .execute(&mut *conn)
    .await?;
    sqlx::query!(
        "UPDATE transfer_links SET status = 'dismissed', updated_at = CURRENT_TIMESTAMP \
         WHERE status = 'suggested' AND (outflow_id = ?1 OR inflow_id = ?2)",
        pair.outflow_id,
        pair.inflow_id,
    )
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn start_scan(state: &AppState) -> Result<TransferScan, AppError> {
    let pool = security::pool(state)?;
    if db::meta(&pool, SCAN_DONE_KEY).await?.is_some() {
        return Ok(TransferScan { finished: true });
    }
    let status = jobs::status(&state.jobs);
    let queued = status.waiting == Some(JobKind::TransferScan)
        || status
            .running
            .is_some_and(|running| running.kind == JobKind::TransferScan);
    if !queued {
        jobs::start_when_free(
            &state.jobs,
            JobKind::TransferScan,
            SCAN_LABEL.into(),
            move |ctx| async move {
                let error = scan(&pool, &ctx).await.err();
                JobOutcome {
                    kind: JobKind::TransferScan,
                    label: SCAN_LABEL.into(),
                    cancelled: ctx.cancelled(),
                    error: error.map(|error| error.to_string()),
                    summary: None,
                }
            },
        )?;
    }
    Ok(TransferScan { finished: false })
}

async fn scan(pool: &SqlitePool, ctx: &JobCtx) -> Result<(), AppError> {
    let ids: Vec<i64> = ledger::rows(
        &mut *pool.acquire().await?,
        &LedgerFilter::default(),
        LedgerOrder::Id,
        None,
    )
    .await?
    .into_iter()
    .map(|row| row.transaction.id)
    .collect();
    let total = ids.len() as u64;
    let mut done = 0;
    ctx.progress(done, total);
    for batch in ids.chunks(SCAN_BATCH) {
        if ctx.cancelled() {
            return Ok(());
        }
        let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
        let rows = ledger::transfer_pool(&mut tx, batch[0], batch[batch.len() - 1]).await?;
        let existing = all_links(&mut tx).await?;
        for pair in plan(batch, &rows, &existing, false).suggest {
            insert(&mut tx, pair, LinkStatus::Suggested).await?;
        }
        tx.commit().await?;
        done += batch.len() as u64;
        ctx.progress(done, total);
    }
    if !ctx.cancelled() {
        db::set_meta(pool, SCAN_DONE_KEY, "1").await?;
    }
    Ok(())
}

pub async fn list(
    state: &AppState,
    request: ListTransferLinksRequest,
) -> Result<TransferLinkList, AppError> {
    if !PAGE_SIZES.contains(&request.page_size) {
        return Err(AppError::Validation(
            "page size must be 25, 50 or 100".into(),
        ));
    }
    let mut tx = security::pool(state)?.begin().await?;
    let page = LedgerPage {
        number: request.page,
        size: request.page_size,
    };
    let rows = ledger::transfer_links(&mut tx, request.status, page).await?;
    let counts = sqlx::query_as!(
        TransferCounts,
        r#"SELECT COUNT(*) FILTER (WHERE status = 'suggested') AS "suggested!: u32",
             COUNT(*) FILTER (WHERE status = 'linked') AS "linked!: u32",
             COUNT(*) FILTER (WHERE status = 'unlinked') AS "unlinked!: u32",
             COUNT(*) FILTER (WHERE status = 'dismissed') AS "dismissed!: u32"
           FROM transfer_links"#
    )
    .fetch_one(&mut *tx)
    .await?;
    let total = match request.status {
        LinkStatus::Suggested => counts.suggested,
        LinkStatus::Linked => counts.linked,
        LinkStatus::Unlinked => counts.unlinked,
        LinkStatus::Dismissed => counts.dismissed,
    };
    Ok(TransferLinkList {
        rows,
        total,
        counts,
    })
}

async fn find(conn: &mut SqliteConnection, id: i64) -> Result<TransferLink, AppError> {
    let row = sqlx::query!(
        r#"SELECT outflow_id, inflow_id, status AS "status: LinkStatus"
           FROM transfer_links WHERE id = ?"#,
        id,
    )
    .fetch_optional(conn)
    .await?
    .ok_or_else(|| AppError::Validation("That pair no longer exists.".into()))?;
    Ok(TransferLink {
        pair: TransferPair {
            outflow_id: row.outflow_id,
            inflow_id: row.inflow_id,
        },
        status: row.status,
    })
}

pub async fn link(state: &AppState, request: TransferLinkRequest) -> Result<(), AppError> {
    let mut tx = security::pool(state)?.begin_with("BEGIN IMMEDIATE").await?;
    let TransferLink { pair, status } = find(&mut tx, request.id).await?;
    if !matches!(status, LinkStatus::Suggested | LinkStatus::Unlinked) {
        return Err(AppError::Validation("That pair can't be linked.".into()));
    }
    refuse_if_taken(&mut tx, pair).await?;
    refuse_if_split(&mut tx, pair).await?;
    link_pair(&mut tx, pair).await?;
    tx.commit().await?;
    Ok(())
}

async fn refuse_if_taken(conn: &mut SqliteConnection, pair: TransferPair) -> Result<(), AppError> {
    let taken = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM transfer_links WHERE status = 'linked'
             AND (outflow_id IN (?1, ?2) OR inflow_id IN (?1, ?2))) AS "taken!: bool""#,
        pair.outflow_id,
        pair.inflow_id,
    )
    .fetch_one(conn)
    .await?;
    if taken {
        return Err(AppError::Validation(
            "One of these rows is already linked.".into(),
        ));
    }
    Ok(())
}

async fn refuse_if_split(conn: &mut SqliteConnection, pair: TransferPair) -> Result<(), AppError> {
    let split = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM transaction_lines
             WHERE raw_transaction_id IN (?1, ?2)) AS "split!: bool""#,
        pair.outflow_id,
        pair.inflow_id,
    )
    .fetch_one(conn)
    .await?;
    if split {
        return Err(AppError::Validation(
            "A transaction split into lines can't be linked as a transfer.".into(),
        ));
    }
    Ok(())
}

pub async fn link_rows(state: &AppState, request: LinkTransferRowsRequest) -> Result<(), AppError> {
    let pair = TransferPair {
        outflow_id: request.outflow_id,
        inflow_id: request.inflow_id,
    };
    let mut tx = security::pool(state)?.begin_with("BEGIN IMMEDIATE").await?;
    let missing = || AppError::Validation("That row no longer exists.".into());
    let out = ledger::transfer_row(&mut tx, pair.outflow_id)
        .await?
        .ok_or_else(missing)?;
    let into = ledger::transfer_row(&mut tx, pair.inflow_id)
        .await?
        .ok_or_else(missing)?;
    if out.account_id == into.account_id {
        return Err(AppError::Validation(
            "Pick rows from two different accounts.".into(),
        ));
    }
    if out.amount >= Cents::new(0) || into.amount <= Cents::new(0) {
        return Err(AppError::Validation(
            "Pick one sent and one received row.".into(),
        ));
    }
    refuse_if_taken(&mut tx, pair).await?;
    refuse_if_split(&mut tx, pair).await?;
    link_pair(&mut tx, pair).await?;
    tx.commit().await?;
    Ok(())
}

pub async fn unlink(state: &AppState, request: TransferLinkRequest) -> Result<(), AppError> {
    let mut tx = security::pool(state)?.begin_with("BEGIN IMMEDIATE").await?;
    let TransferLink { pair, status } = find(&mut tx, request.id).await?;
    if !matches!(status, LinkStatus::Suggested | LinkStatus::Linked) {
        return Err(AppError::Validation("That pair can't be unlinked.".into()));
    }
    sqlx::query!(
        "UPDATE transfer_links SET status = 'unlinked', updated_at = CURRENT_TIMESTAMP \
         WHERE id = ?",
        request.id,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query!(
        "UPDATE transfer_links SET status = 'suggested', updated_at = CURRENT_TIMESTAMP \
         WHERE status = 'dismissed' AND (outflow_id = ?1 OR inflow_id = ?2) \
         AND NOT EXISTS (SELECT 1 FROM transfer_links l WHERE l.status = 'linked' \
         AND (l.outflow_id = transfer_links.outflow_id OR l.inflow_id = transfer_links.inflow_id)) \
         AND NOT EXISTS (SELECT 1 FROM transaction_lines t WHERE t.raw_transaction_id \
         IN (transfer_links.outflow_id, transfer_links.inflow_id))",
        pair.outflow_id,
        pair.inflow_id,
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
pub async fn links(pool: &SqlitePool) -> Result<Vec<TransferLink>, AppError> {
    all_links(&mut *pool.acquire().await?).await
}

pub(crate) async fn auto_link(pool: &SqlitePool) -> Result<bool, AppError> {
    Ok(db::meta(pool, AUTO_LINK_KEY).await?.as_deref() != Some("0"))
}

pub async fn settings(state: &AppState) -> Result<TransferSettings, AppError> {
    Ok(TransferSettings {
        auto_link: auto_link(&security::pool(state)?).await?,
    })
}

pub async fn set_settings(
    state: &AppState,
    request: TransferSettings,
) -> Result<TransferSettings, AppError> {
    sqlx::query("INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)")
        .bind(AUTO_LINK_KEY)
        .bind(if request.auto_link { "1" } else { "0" })
        .execute(&security::pool(state)?)
        .await?;
    Ok(request)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{TestDb, fixture_checking, fixture_savings, run};
    use crate::types::Cents;
    use crate::types::{
        DeleteAccountRequest, ImportStep, LedgerFilter, LedgerOrder, NewAccount,
        RestoreBackupRequest, RestoreSource, RevertImportRequest, SetBy, Transaction,
    };
    use crate::types::{JobKind, JobOutcome, TransferCounts, TransferSide};
    use crate::{accounts, backup, imports, ledger};
    use crate::{db, jobs};
    use LinkStatus::{Dismissed, Linked, Suggested, Unlinked};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    fn row(id: i64, account_id: i64, date: &str, cents: i64) -> TransferRow {
        TransferRow {
            id,
            account_id,
            posted_date: format!("2026-10-{date}"),
            amount: Cents::new(cents),
        }
    }

    fn pair(outflow_id: i64, inflow_id: i64) -> TransferPair {
        TransferPair {
            outflow_id,
            inflow_id,
        }
    }

    fn link(outflow_id: i64, inflow_id: i64, status: LinkStatus) -> TransferLink {
        TransferLink {
            pair: pair(outflow_id, inflow_id),
            status,
        }
    }

    struct Case {
        name: &'static str,
        new_ids: &'static [i64],
        rows: Vec<TransferRow>,
        existing: Vec<TransferLink>,
        auto_link: bool,
        link: Vec<TransferPair>,
        suggest: Vec<TransferPair>,
    }

    fn case(name: &'static str, new_ids: &'static [i64], rows: Vec<TransferRow>) -> Case {
        Case {
            name,
            new_ids,
            rows,
            existing: Vec::new(),
            auto_link: true,
            link: Vec::new(),
            suggest: Vec::new(),
        }
    }

    impl Case {
        fn existing(mut self, existing: Vec<TransferLink>) -> Self {
            self.existing = existing;
            self
        }
        fn off(mut self) -> Self {
            self.auto_link = false;
            self
        }
        fn links(mut self, pairs: Vec<TransferPair>) -> Self {
            self.link = pairs;
            self
        }
        fn suggests(mut self, pairs: Vec<TransferPair>) -> Self {
            self.suggest = pairs;
            self
        }
    }

    fn opposite(day: &str) -> Vec<TransferRow> {
        vec![row(1, 1, "03", -50_000), row(2, 2, day, 50_000)]
    }

    #[test]
    fn plan_table() {
        let mut cases = vec![
            case("exact opposite amounts, 1 day apart", &[1], opposite("04"))
                .links(vec![pair(1, 2)]),
            case("same day", &[1], opposite("03")).links(vec![pair(1, 2)]),
            case("inflow 1 day before", &[1], opposite("02")).links(vec![pair(1, 2)]),
            case("2 days apart", &[1], opposite("05")),
            case("2 days before", &[1], opposite("01")),
            case(
                "new inflow pairs with the outflow first",
                &[2],
                opposite("04"),
            )
            .links(vec![pair(1, 2)]),
            case(
                "amounts off by a cent",
                &[1],
                vec![row(1, 1, "03", -50_000), row(2, 2, "03", 49_999)],
            ),
            case(
                "same sign",
                &[1],
                vec![row(1, 1, "03", -50_000), row(2, 2, "03", -50_000)],
            ),
            case(
                "zero never matches",
                &[1],
                vec![row(1, 1, "03", 0), row(2, 2, "03", 0)],
            ),
            case(
                "same account",
                &[1],
                vec![row(1, 1, "03", -50_000), row(2, 1, "03", 50_000)],
            ),
            case(
                "one to one, two pairs",
                &[1, 3],
                vec![
                    row(1, 1, "03", -50_000),
                    row(2, 2, "03", 50_000),
                    row(3, 1, "07", -70_000),
                    row(4, 3, "08", 70_000),
                ],
            )
            .links(vec![pair(1, 2), pair(3, 4)]),
            case(
                "two candidates suggest both",
                &[1],
                vec![
                    row(1, 1, "03", -50_000),
                    row(2, 2, "03", 50_000),
                    row(3, 3, "04", 50_000),
                ],
            )
            .suggests(vec![pair(1, 2), pair(1, 3)]),
            case(
                "the candidate has another candidate",
                &[1],
                vec![
                    row(1, 1, "03", -50_000),
                    row(2, 2, "03", 50_000),
                    row(3, 3, "04", -50_000),
                ],
            )
            .suggests(vec![pair(1, 2)]),
            case(
                "two new rows share a candidate",
                &[1, 3],
                vec![
                    row(1, 1, "03", -50_000),
                    row(2, 2, "03", 50_000),
                    row(3, 1, "04", -50_000),
                ],
            )
            .suggests(vec![pair(1, 2), pair(3, 2)]),
            case(
                "an already linked row is no candidate",
                &[1],
                vec![row(1, 1, "03", -50_000), row(2, 2, "03", 50_000)],
            )
            .existing(vec![link(9, 2, Linked)]),
            case(
                "an already linked row leaves the other candidate",
                &[1],
                vec![
                    row(1, 1, "03", -50_000),
                    row(2, 2, "03", 50_000),
                    row(3, 3, "04", 50_000),
                ],
            )
            .existing(vec![link(9, 2, Linked)])
            .links(vec![pair(1, 3)]),
            case("setting off suggests instead", &[1], opposite("04"))
                .off()
                .suggests(vec![pair(1, 2)]),
            case(
                "setting off with two candidates",
                &[1],
                vec![
                    row(1, 1, "03", -50_000),
                    row(2, 2, "03", 50_000),
                    row(3, 3, "04", 50_000),
                ],
            )
            .off()
            .suggests(vec![pair(1, 2), pair(1, 3)]),
        ];
        for (status, name) in [
            (Suggested, "existing suggested pair"),
            (Linked, "existing linked pair"),
            (Unlinked, "existing unlinked pair"),
            (Dismissed, "existing dismissed pair"),
        ] {
            cases.push(case(name, &[1], opposite("04")).existing(vec![link(1, 2, status)]));
        }
        for (status, name, links) in [
            (
                Suggested,
                "the candidate's suggested pair is no candidate",
                vec![pair(1, 2)],
            ),
            (
                Unlinked,
                "the candidate's unlinked pair is no candidate",
                vec![pair(1, 2)],
            ),
            (
                Dismissed,
                "the candidate's dismissed pair is no candidate",
                vec![pair(1, 2)],
            ),
            (Linked, "the candidate's linked pair blocks it", vec![]),
        ] {
            cases.push(
                case(
                    name,
                    &[1],
                    vec![
                        row(1, 1, "03", -50_000),
                        row(2, 2, "03", 50_000),
                        row(3, 3, "03", -50_000),
                    ],
                )
                .existing(vec![link(3, 2, status)])
                .links(links),
            );
        }
        for case in cases {
            let mut got = plan(case.new_ids, &case.rows, &case.existing, case.auto_link);
            got.link.sort();
            got.suggest.sort();
            assert_eq!(
                (got.link, got.suggest),
                (case.link, case.suggest),
                "{}",
                case.name
            );
        }
    }

    const ACCOUNT_TRANSFER: &str = "Account transfer";

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    fn fixture(name: &str) -> Fixture {
        let db = Fixture(TestDb::unlocked_with(name, fixture_checking()));
        assert_eq!(db.add_account(fixture_savings()), 2);
        db
    }

    impl Fixture {
        fn other(&self, name: &str, number: &str) -> i64 {
            self.add_account(NewAccount {
                name: name.into(),
                account_number: number.into(),
                ..fixture_checking()
            })
        }
        fn deposit(&self, account_id: i64, date: &str, cents: i64) -> i64 {
            self.row()
                .account(account_id)
                .date(date)
                .amount(Cents::new(cents))
                .insert()
        }
        fn import_checking(&self) -> (i64, i64) {
            let ImportStep::Imported(summary) = self.import("checking-sgml.qfx").unwrap() else {
                panic!("expected Imported");
            };
            let check: i64 = run(sqlx::query_scalar(
                "SELECT id FROM raw_transactions WHERE import_id = ? AND amount_cents = -120000",
            )
            .bind(summary.import_id)
            .fetch_one(&self.pool()))
            .unwrap();
            (summary.import_id, check)
        }
        fn seed(&self, outflow_id: i64, inflow_id: i64, status: LinkStatus) {
            let pool = self.pool();
            run(async {
                let mut conn = pool.acquire().await?;
                insert(&mut conn, pair(outflow_id, inflow_id), status).await
            })
            .unwrap();
        }
        fn links(&self) -> Vec<TransferLink> {
            let mut links = run(links(&self.pool())).unwrap();
            links.sort();
            links
        }
        fn shown(&self, id: i64) -> Transaction {
            let pool = self.pool();
            run(async {
                let mut conn = pool.acquire().await?;
                ledger::rows(&mut conn, &LedgerFilter::default(), LedgerOrder::Id, None).await
            })
            .unwrap()
            .into_iter()
            .map(|row| row.transaction)
            .find(|transaction| transaction.id == id)
            .unwrap()
        }
        fn set_auto_link(&self, auto_link: bool) {
            run(set_settings(&self.state, TransferSettings { auto_link })).unwrap();
        }
    }

    fn shown_link(transaction: &Transaction) -> (Option<&str>, Option<SetBy>, Option<&str>) {
        (
            transaction.category.as_deref(),
            transaction.set_by,
            transaction.linked_account.as_deref(),
        )
    }

    #[test]
    fn import_links_a_clear_transfer_and_shows_it() {
        let f = fixture("transfers-link");
        let savings = f.deposit(2, "2026-10-04", 120_000);
        let (_, checking) = f.import_checking();

        assert_eq!(f.links(), [link(checking, savings, Linked)]);
        assert_eq!(
            shown_link(&f.shown(checking)),
            (
                Some(ACCOUNT_TRANSFER),
                Some(SetBy::Transfer),
                Some("Savings")
            )
        );
        assert_eq!(
            shown_link(&f.shown(savings)),
            (
                Some(ACCOUNT_TRANSFER),
                Some(SetBy::Transfer),
                Some("Checking")
            )
        );
    }

    #[test]
    fn import_suggests_every_pair_when_a_row_has_two_candidates() {
        let f = fixture("transfers-two");
        let brokerage = f.other("Brokerage", "2222222222");
        let savings = f.deposit(2, "2026-10-03", 120_000);
        let other = f.deposit(brokerage, "2026-10-04", 120_000);
        let (_, checking) = f.import_checking();

        let mut expected = vec![
            link(checking, savings, Suggested),
            link(checking, other, Suggested),
        ];
        expected.sort();
        assert_eq!(f.links(), expected);
        assert_eq!(f.shown(checking).linked_account, None);
    }

    #[test]
    fn import_with_auto_link_off_only_suggests() {
        let f = fixture("transfers-off");
        f.set_auto_link(false);
        let savings = f.deposit(2, "2026-10-04", 120_000);
        let (_, checking) = f.import_checking();

        assert_eq!(f.links(), [link(checking, savings, Suggested)]);
        assert_ne!(f.shown(checking).set_by, Some(SetBy::Transfer));
    }

    #[test]
    fn auto_link_is_on_by_default_and_saves() {
        let f = fixture("transfers-setting");
        assert!(run(settings(&f.state)).unwrap().auto_link);
        f.set_auto_link(false);
        assert!(!run(settings(&f.state)).unwrap().auto_link);
        f.set_auto_link(true);
        assert!(run(settings(&f.state)).unwrap().auto_link);
    }

    #[test]
    fn linking_at_import_dismisses_suggestions_sharing_a_row() {
        let f = fixture("transfers-dismiss");
        let credit = f.other("Credit", "3333333333");
        let older = f.deposit(credit, "2026-10-04", -120_000);
        let savings = f.deposit(2, "2026-10-04", 120_000);
        f.seed(older, savings, Suggested);
        let (_, checking) = f.import_checking();

        let mut expected = vec![
            link(older, savings, Dismissed),
            link(checking, savings, Linked),
        ];
        expected.sort();
        assert_eq!(f.links(), expected);
    }

    #[test]
    fn import_never_rewrites_an_existing_pair() {
        let f = fixture("transfers-unlinked");
        let credit = f.other("Credit", "3333333333");
        let older = f.deposit(credit, "2026-10-04", -120_000);
        let savings = f.deposit(2, "2026-10-04", 120_000);
        f.seed(older, savings, Unlinked);
        let (_, checking) = f.import_checking();

        let mut expected = vec![
            link(older, savings, Unlinked),
            link(checking, savings, Linked),
        ];
        expected.sort();
        assert_eq!(f.links(), expected);
    }

    #[test]
    fn reverting_an_import_removes_its_links() {
        let f = fixture("transfers-revert");
        let savings = f.deposit(2, "2026-10-04", 120_000);
        let (import_id, checking) = f.import_checking();
        assert_eq!(f.links(), [link(checking, savings, Linked)]);

        run(imports::revert(&f.state, RevertImportRequest { import_id })).unwrap();
        assert_eq!(f.links(), []);
        assert_eq!(f.shown(savings).linked_account, None);
    }

    #[test]
    fn deleting_an_account_removes_its_links() {
        let f = fixture("transfers-delete");
        let savings = f.deposit(2, "2026-10-04", 120_000);
        let (_, checking) = f.import_checking();
        assert_eq!(f.links(), [link(checking, savings, Linked)]);

        run(accounts::delete(
            &f.state,
            DeleteAccountRequest { account_id: 2 },
        ))
        .unwrap();
        assert_eq!(f.links(), []);
        assert_eq!(f.shown(checking).linked_account, None);
    }

    #[test]
    fn restore_brings_links_back() {
        let f = fixture("transfers-restore");
        let savings = f.deposit(2, "2026-10-04", 120_000);
        let (import_id, checking) = f.import_checking();
        assert_eq!(f.links(), [link(checking, savings, Linked)]);
        let saved = run(backup::back_up_now(&f.state)).unwrap();
        run(imports::revert(&f.state, RevertImportRequest { import_id })).unwrap();
        assert_eq!(f.links(), []);

        let source = RestoreSource::Backup {
            file_name: saved.file_name,
        };
        run(backup::restore(&f.state, RestoreBackupRequest { source })).unwrap();
        assert_eq!(f.links(), [link(checking, savings, Linked)]);
    }

    const SCAN_DONE_KEY: &str = "transfer_scan_done";

    impl Fixture {
        fn scan_flag(&self) -> bool {
            run(db::meta(&self.pool(), SCAN_DONE_KEY))
                .unwrap()
                .is_some()
        }
        fn start_scan(&self) -> bool {
            run(start_scan(&self.state)).unwrap().finished
        }
        fn finish_scan(&self) {
            let deadline = Instant::now() + Duration::from_secs(30);
            loop {
                let status = jobs::status(&self.state.jobs);
                if status.running.is_none() && status.waiting.is_none() {
                    let last = status.last.unwrap();
                    assert_eq!((last.kind, last.error), (JobKind::TransferScan, None));
                    return;
                }
                assert!(Instant::now() < deadline, "the scan never finished");
                std::thread::sleep(Duration::from_millis(2));
            }
        }
        fn link_id(&self, outflow_id: i64, inflow_id: i64) -> TransferLinkRequest {
            let id = run(sqlx::query_scalar(
                "SELECT id FROM transfer_links WHERE outflow_id = ? AND inflow_id = ?",
            )
            .bind(outflow_id)
            .bind(inflow_id)
            .fetch_one(&self.pool()))
            .unwrap();
            TransferLinkRequest { id }
        }
        fn list(&self, status: LinkStatus, page: u32, page_size: u32) -> TransferLinkList {
            let request = ListTransferLinksRequest {
                status,
                page,
                page_size,
            };
            run(list(&self.state, request)).unwrap()
        }
    }

    fn sorted(mut links: Vec<TransferLink>) -> Vec<TransferLink> {
        links.sort();
        links
    }

    fn assert_refused(result: Result<(), AppError>) {
        assert!(matches!(result, Err(AppError::Validation(_))), "{result:?}");
    }

    #[test]
    fn scan_suggests_existing_pairs_links_nothing_and_sets_the_flag() {
        let f = fixture("transfers-scan");
        let brokerage = f.other("Brokerage", "2222222222");
        let far_out = f.deposit(1, "2026-10-20", -90_000);
        let clear_out = f.deposit(1, "2026-10-03", -50_000);
        let clear_in = f.deposit(2, "2026-10-04", 50_000);
        let two_out = f.deposit(1, "2026-10-10", -70_000);
        let two_savings = f.deposit(2, "2026-10-10", 70_000);
        let two_brokerage = f.deposit(brokerage, "2026-10-11", 70_000);
        let kept_out = f.deposit(1, "2026-10-15", -80_000);
        let kept_in = f.deposit(2, "2026-10-15", 80_000);
        f.seed(kept_out, kept_in, Unlinked);
        for filler in 0..600 {
            f.deposit(1, "2026-09-01", -1_000_000 - filler);
        }
        let far_in = f.deposit(2, "2026-10-20", 90_000);

        assert!(!f.start_scan());
        f.finish_scan();

        assert_eq!(
            f.links(),
            sorted(vec![
                link(far_out, far_in, Suggested),
                link(clear_out, clear_in, Suggested),
                link(two_out, two_savings, Suggested),
                link(two_out, two_brokerage, Suggested),
                link(kept_out, kept_in, Unlinked),
            ])
        );
        assert!(f.scan_flag());
    }

    #[test]
    fn scan_does_not_run_again_once_finished() {
        let f = fixture("transfers-scan-once");
        assert!(!f.start_scan());
        f.finish_scan();
        jobs::clear_outcome(&f.state.jobs);
        f.deposit(1, "2026-10-03", -50_000);
        f.deposit(2, "2026-10-04", 50_000);

        assert!(f.start_scan());

        let status = jobs::status(&f.state.jobs);
        assert!(status.running.is_none() && status.waiting.is_none() && status.last.is_none());
        assert_eq!(f.links(), []);
    }

    #[test]
    fn cancelled_scan_runs_again_without_duplicates() {
        let f = fixture("transfers-scan-cancel");
        let first_out = f.deposit(1, "2026-10-03", -50_000);
        let first_in = f.deposit(2, "2026-10-04", 50_000);
        let second_out = f.deposit(1, "2026-10-10", -70_000);
        let second_in = f.deposit(2, "2026-10-10", 70_000);
        f.seed(first_out, first_in, Suggested);
        let ctx = JobCtx {
            jobs: f.state.jobs.clone(),
            cancel: Arc::new(tokio::sync::watch::Sender::new(true)),
        };

        let _ = run(scan(&f.pool(), &ctx));
        assert!(!f.scan_flag());

        assert!(!f.start_scan());
        f.finish_scan();
        assert_eq!(
            f.links(),
            sorted(vec![
                link(first_out, first_in, Suggested),
                link(second_out, second_in, Suggested),
            ])
        );
        assert!(f.scan_flag());
    }

    #[test]
    fn scan_skips_rows_linked_meanwhile() {
        let f = fixture("transfers-scan-meanwhile");
        let brokerage = f.other("Brokerage", "2222222222");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let savings = f.deposit(2, "2026-10-03", 50_000);
        f.deposit(brokerage, "2026-10-04", 50_000);
        f.deposit(1, "2026-10-04", -50_000);
        jobs::start(
            &f.state.jobs,
            JobKind::Build,
            "Build".into(),
            |ctx| async move {
                ctx.until_cancelled().await;
                JobOutcome {
                    kind: JobKind::Build,
                    label: "Build".into(),
                    cancelled: true,
                    error: None,
                    summary: None,
                }
            },
        )
        .unwrap();

        assert!(!f.start_scan());
        assert!(!f.start_scan());
        f.seed(out, savings, Linked);
        jobs::cancel(&f.state.jobs);
        f.finish_scan();

        let touching: Vec<TransferLink> = f
            .links()
            .into_iter()
            .filter(|l| l.pair.outflow_id == out || l.pair.inflow_id == savings)
            .collect();
        assert_eq!(touching, [link(out, savings, Linked)]);
        assert_eq!(f.links().len(), 2);
    }

    #[test]
    fn link_dismisses_competing_suggestions() {
        let f = fixture("transfers-link-cmd");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let other_out = f.deposit(1, "2026-10-03", -50_000);
        let savings = f.deposit(2, "2026-10-03", 50_000);
        let second_in = f.deposit(2, "2026-10-04", 50_000);
        let apart_out = f.deposit(1, "2026-10-10", -70_000);
        let apart_in = f.deposit(2, "2026-10-10", 70_000);
        f.seed(out, savings, Suggested);
        f.seed(out, second_in, Suggested);
        f.seed(other_out, savings, Suggested);
        f.seed(apart_out, apart_in, Suggested);

        run(super::link(&f.state, f.link_id(out, savings))).unwrap();

        assert_eq!(
            f.links(),
            sorted(vec![
                link(out, savings, Linked),
                link(out, second_in, Dismissed),
                link(other_out, savings, Dismissed),
                link(apart_out, apart_in, Suggested),
            ])
        );
        assert_eq!(f.shown(out).linked_account.as_deref(), Some("Savings"));
    }

    #[test]
    fn link_is_refused_when_a_row_is_linked() {
        let f = fixture("transfers-link-refused");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let other_out = f.deposit(1, "2026-10-03", -50_000);
        let savings = f.deposit(2, "2026-10-03", 50_000);
        let second_in = f.deposit(2, "2026-10-04", 50_000);
        f.seed(out, savings, Linked);
        f.seed(out, second_in, Suggested);
        f.seed(other_out, savings, Unlinked);
        f.seed(other_out, second_in, Dismissed);
        let before = f.links();

        for (outflow, inflow) in [
            (out, second_in),
            (other_out, savings),
            (out, savings),
            (other_out, second_in),
        ] {
            assert_refused(run(super::link(&f.state, f.link_id(outflow, inflow))));
        }
        assert_eq!(f.links(), before);
    }

    #[test]
    fn unlink_returns_dismissed_pairs_unless_other_row_linked() {
        let f = fixture("transfers-unlink");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let busy_out = f.deposit(1, "2026-10-03", -50_000);
        let free_out = f.deposit(1, "2026-10-03", -50_000);
        let savings = f.deposit(2, "2026-10-03", 50_000);
        let free_in = f.deposit(2, "2026-10-04", 50_000);
        let busy_in = f.deposit(2, "2026-10-04", 50_000);
        f.seed(out, savings, Linked);
        f.seed(busy_out, busy_in, Linked);
        f.seed(out, free_in, Dismissed);
        f.seed(free_out, savings, Dismissed);
        f.seed(out, busy_in, Dismissed);
        f.seed(busy_out, savings, Dismissed);
        f.seed(free_out, free_in, Dismissed);

        run(unlink(&f.state, f.link_id(out, savings))).unwrap();

        let expected = sorted(vec![
            link(out, savings, Unlinked),
            link(busy_out, busy_in, Linked),
            link(out, free_in, Suggested),
            link(free_out, savings, Suggested),
            link(out, busy_in, Dismissed),
            link(busy_out, savings, Dismissed),
            link(free_out, free_in, Dismissed),
        ]);
        assert_eq!(f.links(), expected);
        assert_eq!(f.shown(out).linked_account, None);

        assert_refused(run(unlink(&f.state, f.link_id(out, savings))));
        assert_refused(run(unlink(&f.state, f.link_id(out, busy_in))));
        assert_eq!(f.links(), expected);
    }

    #[test]
    fn unlink_a_suggestion_then_link_it_from_unlinked() {
        let f = fixture("transfers-unlink-suggestion");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let savings = f.deposit(2, "2026-10-03", 50_000);
        let second_in = f.deposit(2, "2026-10-04", 50_000);
        f.seed(out, savings, Suggested);
        f.seed(out, second_in, Suggested);
        let id = f.link_id(out, savings);

        run(unlink(&f.state, id)).unwrap();
        assert_eq!(
            f.links(),
            sorted(vec![
                link(out, savings, Unlinked),
                link(out, second_in, Suggested),
            ])
        );

        run(super::link(&f.state, id)).unwrap();
        assert_eq!(
            f.links(),
            sorted(vec![
                link(out, savings, Linked),
                link(out, second_in, Dismissed),
            ])
        );
    }

    #[test]
    fn list_pages_newest_first_by_outflow_date_then_id() {
        let f = fixture("transfers-list");
        let older_out = f.deposit(1, "2026-10-01", -100);
        let older_in = f.deposit(2, "2026-10-30", 100);
        let mut same_day = Vec::new();
        for n in 0..28 {
            let out = f.deposit(1, "2026-10-05", -1_000 - n);
            let inflow = f.deposit(2, "2026-10-05", 1_000 + n);
            same_day.push((out, inflow));
        }
        let newest_out = f
            .row()
            .date("2026-10-09")
            .amount(Cents::new(-12_345))
            .desc("TO SAVINGS")
            .insert();
        let newest_in = f
            .row()
            .id(900)
            .account(2)
            .date("2026-10-10")
            .amount(Cents::new(12_345))
            .desc("FROM CHECKING")
            .insert();
        f.exec(
            "INSERT INTO nicknames (id, name) VALUES (1, 'Rainy day'); \
             INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern) \
             VALUES (1, 1, 'exact', 'description', 'FROM CHECKING'); \
             INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (900, 1);",
        );
        f.seed(newest_out, newest_in, Suggested);
        for &(out, inflow) in same_day.iter().rev() {
            f.seed(out, inflow, Suggested);
        }
        f.seed(older_out, older_in, Suggested);
        f.seed(older_out, newest_in, Dismissed);

        let first = f.list(Suggested, 0, 25);
        let second = f.list(Suggested, 1, 25);

        assert_eq!((first.total, second.total), (30, 30));
        assert_eq!(
            first.counts,
            TransferCounts {
                suggested: 30,
                linked: 0,
                unlinked: 0,
                dismissed: 1,
            }
        );
        let top = &first.rows[0];
        assert_eq!(top.id, f.link_id(newest_out, newest_in).id);
        assert_eq!(top.amount_cents, Cents::new(12_345));
        assert_eq!(
            (&top.from, &top.to),
            (
                &TransferSide {
                    account_name: "Checking".into(),
                    posted_date: "2026-10-09".into(),
                    description: "TO SAVINGS".into(),
                },
                &TransferSide {
                    account_name: "Savings".into(),
                    posted_date: "2026-10-10".into(),
                    description: "Rainy day".into(),
                }
            )
        );
        let got: Vec<i64> = first
            .rows
            .iter()
            .chain(&second.rows)
            .map(|row| row.id)
            .collect();
        let mut expected = vec![f.link_id(newest_out, newest_in).id];
        expected.extend(
            same_day
                .iter()
                .rev()
                .map(|&(out, inflow)| f.link_id(out, inflow).id),
        );
        expected.push(f.link_id(older_out, older_in).id);
        assert_eq!((first.rows.len(), second.rows.len()), (25, 5));
        assert_eq!(got, expected);
        assert_eq!(f.list(Dismissed, 0, 25).total, 1);
    }

    #[test]
    fn list_rejects_other_page_sizes() {
        let f = fixture("transfers-page-size");
        for page_size in [25, 50, 100] {
            assert!(f.list(Linked, 0, page_size).rows.is_empty());
        }
        for page_size in [0, 10, 26, 101, u32::MAX] {
            let request = ListTransferLinksRequest {
                status: Linked,
                page: 0,
                page_size,
            };
            let result = run(list(&f.state, request));
            assert!(
                matches!(result, Err(AppError::Validation(_))),
                "{page_size}"
            );
        }
    }

    #[test]
    fn link_and_unlink_refuse_an_unknown_pair() {
        let f = fixture("transfers-unknown-pair");
        let gone = |result: Result<(), AppError>| {
            assert!(
                matches!(&result, Err(AppError::Validation(m)) if m == "That pair no longer exists."),
                "{result:?}"
            );
        };
        gone(run(super::link(&f.state, TransferLinkRequest { id: 999 })));
        gone(run(unlink(&f.state, TransferLinkRequest { id: 999 })));
    }

    fn by_hand(f: &Fixture, outflow_id: i64, inflow_id: i64) -> Result<(), AppError> {
        let request = LinkTransferRowsRequest {
            outflow_id,
            inflow_id,
        };
        run(link_rows(&f.state, request))
    }

    #[test]
    fn link_rows_links_any_amounts_and_dates_and_shows_account_transfer() {
        let f = fixture("transfers-hand");
        let out = f.deposit(1, "2026-10-03", -100_500);
        let inflow = f.deposit(2, "2026-10-20", 100_000);

        by_hand(&f, out, inflow).unwrap();

        assert_eq!(f.links(), [link(out, inflow, Linked)]);
        for (id, other) in [(out, "Savings"), (inflow, "Checking")] {
            assert_eq!(
                shown_link(&f.shown(id)),
                (Some(ACCOUNT_TRANSFER), Some(SetBy::Transfer), Some(other))
            );
        }
    }

    #[test]
    fn link_rows_reuses_a_suggested_or_unlinked_record_and_dismisses_competitors() {
        for (name, status) in [
            ("transfers-hand-suggested", Suggested),
            ("transfers-hand-unlinked", Unlinked),
        ] {
            let f = fixture(name);
            let out = f.deposit(1, "2026-10-03", -50_000);
            let other_out = f.deposit(1, "2026-10-03", -50_000);
            let savings = f.deposit(2, "2026-10-03", 50_000);
            let second_in = f.deposit(2, "2026-10-04", 50_000);
            f.seed(out, savings, status);
            f.seed(out, second_in, Suggested);
            f.seed(other_out, savings, Suggested);
            f.seed(other_out, second_in, Suggested);
            let record = f.link_id(out, savings).id;

            by_hand(&f, out, savings).unwrap();

            assert_eq!(f.link_id(out, savings).id, record);
            assert_eq!(
                f.links(),
                sorted(vec![
                    link(out, savings, Linked),
                    link(out, second_in, Dismissed),
                    link(other_out, savings, Dismissed),
                    link(other_out, second_in, Suggested),
                ])
            );
        }
    }

    #[test]
    fn link_rows_refuses_same_account_same_sign_linked_and_missing_rows() {
        let f = fixture("transfers-hand-refused");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let same_account_in = f.deposit(1, "2026-10-03", 50_000);
        let savings_out = f.deposit(2, "2026-10-03", -50_000);
        let savings_in = f.deposit(2, "2026-10-03", 50_000);
        let checking_in = f.deposit(1, "2026-10-04", 60_000);
        let zero = f.deposit(2, "2026-10-04", 0);
        let linked_out = f.deposit(1, "2026-10-05", -70_000);
        let linked_in = f.deposit(2, "2026-10-05", 70_000);
        f.seed(linked_out, linked_in, Linked);
        let before = f.links();

        const MISSING: &str = "That row no longer exists.";
        const ACCOUNTS: &str = "Pick rows from two different accounts.";
        const SIGNS: &str = "Pick one sent and one received row.";
        const TAKEN: &str = "One of these rows is already linked.";
        for (outflow, inflow, expected) in [
            (999, savings_in, MISSING),
            (out, 999, MISSING),
            (out, same_account_in, ACCOUNTS),
            (out, savings_out, SIGNS),
            (checking_in, savings_in, SIGNS),
            (savings_in, out, SIGNS),
            (out, zero, SIGNS),
            (zero, checking_in, SIGNS),
            (linked_out, savings_in, TAKEN),
            (out, linked_in, TAKEN),
            (linked_out, linked_in, TAKEN),
        ] {
            match by_hand(&f, outflow, inflow) {
                Err(AppError::Validation(message)) => {
                    assert_eq!(message, expected, "{outflow} {inflow}")
                }
                other => panic!("{outflow} {inflow}: {other:?}"),
            }
        }
        assert_eq!(f.links(), before);
    }
}

#[cfg(test)]
mod split_row_tests {
    use super::*;
    use crate::lines;
    use crate::testkit::{TestDb, fixture_checking, fixture_savings, run};
    use crate::types::LinkStatus::{Dismissed, Linked, Suggested, Unlinked};
    use crate::types::{Cents, ImportStep, LineInput, SaveTransactionLinesRequest};
    use std::time::{Duration, Instant};

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    fn fixture(name: &str) -> Fixture {
        let db = Fixture(TestDb::unlocked_with(name, fixture_checking()));
        assert_eq!(db.add_account(fixture_savings()), 2);
        db
    }

    impl Fixture {
        fn deposit(&self, account_id: i64, date: &str, cents: i64) -> i64 {
            self.row()
                .account(account_id)
                .date(date)
                .amount(Cents::new(cents))
                .insert()
        }
        fn split(&self, transaction_id: i64) {
            let line = LineInput {
                name: "Part".into(),
                amount: "1.00".into(),
                category_id: None,
            };
            run(lines::save(
                &self.state,
                SaveTransactionLinesRequest {
                    transaction_id,
                    lines: vec![line],
                },
            ))
            .unwrap();
        }
        fn seed(&self, outflow_id: i64, inflow_id: i64, status: LinkStatus) {
            let pool = self.pool();
            run(async {
                let mut conn = pool.acquire().await?;
                let pair = TransferPair {
                    outflow_id,
                    inflow_id,
                };
                insert(&mut conn, pair, status).await
            })
            .unwrap();
        }
        fn links(&self) -> Vec<TransferLink> {
            let mut links = run(links(&self.pool())).unwrap();
            links.sort();
            links
        }
        fn link_id(&self, outflow_id: i64, inflow_id: i64) -> TransferLinkRequest {
            let id = run(sqlx::query_scalar(
                "SELECT id FROM transfer_links WHERE outflow_id = ? AND inflow_id = ?",
            )
            .bind(outflow_id)
            .bind(inflow_id)
            .fetch_one(&self.pool()))
            .unwrap();
            TransferLinkRequest { id }
        }
    }

    fn pair(outflow_id: i64, inflow_id: i64, status: LinkStatus) -> TransferLink {
        TransferLink {
            pair: TransferPair {
                outflow_id,
                inflow_id,
            },
            status,
        }
    }

    fn refused<T: std::fmt::Debug>(result: Result<T, AppError>) {
        assert!(matches!(result, Err(AppError::Validation(_))), "{result:?}");
    }

    #[test]
    fn a_split_row_is_not_suggested_or_auto_linked_on_import() {
        let f = fixture("split-import");
        let savings = f.deposit(2, "2026-10-04", 120_000);
        f.split(savings);

        let ImportStep::Imported(_) = f.import("checking-sgml.qfx").unwrap() else {
            panic!("expected Imported");
        };

        assert_eq!(f.links(), []);
    }

    #[test]
    fn the_scan_skips_split_rows() {
        let f = fixture("split-scan");
        f.deposit(1, "2026-10-03", -50_000);
        let split_in = f.deposit(2, "2026-10-04", 50_000);
        let clear_out = f.deposit(1, "2026-10-10", -70_000);
        let clear_in = f.deposit(2, "2026-10-10", 70_000);
        f.split(split_in);

        run(start_scan(&f.state)).unwrap();
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            let status = crate::jobs::status(&f.state.jobs);
            if status.running.is_none() && status.waiting.is_none() && status.last.is_some() {
                break;
            }
            assert!(Instant::now() < deadline, "the scan never finished");
            std::thread::sleep(Duration::from_millis(2));
        }

        assert_eq!(f.links(), [pair(clear_out, clear_in, Suggested)]);
    }

    #[test]
    fn link_refuses_a_split_row() {
        let f = fixture("split-link");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let inflow = f.deposit(2, "2026-10-04", 50_000);
        f.split(inflow);
        for status in [Suggested, Unlinked] {
            f.seed(out, inflow, status);
            refused(run(link(&f.state, f.link_id(out, inflow))));
            assert_eq!(f.links(), [pair(out, inflow, status)]);
            run(sqlx::query("DELETE FROM transfer_links").execute(&f.pool())).unwrap();
        }
    }

    #[test]
    fn link_rows_refuses_a_split_row() {
        let f = fixture("split-link-rows");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let inflow = f.deposit(2, "2026-10-04", 50_000);
        let other_out = f.deposit(1, "2026-10-05", -60_000);
        let other_in = f.deposit(2, "2026-10-05", 60_000);
        f.split(inflow);
        f.split(other_out);
        for (outflow_id, inflow_id) in [(out, inflow), (other_out, other_in)] {
            let request = LinkTransferRowsRequest {
                outflow_id,
                inflow_id,
            };
            refused(run(link_rows(&f.state, request)));
        }
        assert_eq!(f.links(), []);
    }

    #[test]
    fn unlinking_does_not_resurrect_a_suggestion_on_a_split_row() {
        let f = fixture("split-unlink");
        let out = f.deposit(1, "2026-10-03", -50_000);
        let linked_in = f.deposit(2, "2026-10-03", 50_000);
        let split_in = f.deposit(2, "2026-10-04", 50_000);
        let plain_in = f.deposit(2, "2026-10-04", 50_000);
        f.seed(out, linked_in, Linked);
        f.seed(out, split_in, Dismissed);
        f.seed(out, plain_in, Dismissed);
        f.split(split_in);

        run(unlink(&f.state, f.link_id(out, linked_in))).unwrap();

        let mut expected = vec![
            pair(out, linked_in, Unlinked),
            pair(out, split_in, Dismissed),
            pair(out, plain_in, Suggested),
        ];
        expected.sort();
        assert_eq!(f.links(), expected);
    }
}
