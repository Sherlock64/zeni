use std::collections::{BTreeSet, HashSet};

use chrono::NaiveDate;
use sqlx::{SqliteConnection, SqlitePool};

use crate::types::{
    AppError, AppState, LedgerFilter, LedgerOrder, LinkStatus, TransferLink, TransferPair,
    TransferPlan, TransferRow, TransferSettings,
};
use crate::{db, ledger, security};

const AUTO_LINK_KEY: &str = "transfer_auto_link";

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
    let rows = ledger::transfer_pool(conn, import_id).await?;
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
    use crate::{accounts, backup, imports, ledger};
    use LinkStatus::{Dismissed, Linked, Suggested, Unlinked};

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
}
