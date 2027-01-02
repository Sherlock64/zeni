use proptest::prelude::*;

use super::*;
use crate::testkit::{FixedClock, TestDb, proptest_config, run};
use crate::types::{
    BillType, BudgetPlan, DeleteAccountRequest, LineInput, PlanKind, SaveTransactionLinesRequest,
    SetPlannedAmountRequest, UpdateAccountRequest,
};
use crate::{accounts, lines};

use PlanKind::{Income, Savings};

#[path = "budget_owner_tests.rs"]
mod owner_tests;

const PICK_AN_OWNER: &str = "Pick an owner from your accounts.";

struct Fixture(TestDb);

impl std::ops::Deref for Fixture {
    type Target = TestDb;
    fn deref(&self) -> &TestDb {
        &self.0
    }
}

fn fixture(name: &str) -> Fixture {
    let mut db = TestDb::new(&format!("plans-{name}"));
    db.state.clock = Box::new(FixedClock::at("2026-10-15 12:00:00"));
    Fixture(db)
}

fn message<T: std::fmt::Debug>(result: Result<T, AppError>) -> String {
    match result {
        Err(AppError::Validation(message)) => message,
        other => panic!("expected Validation, got {other:?}"),
    }
}

fn owners_of(plan: &BudgetPlan) -> Vec<(&str, i64, i64)> {
    plan.owners
        .iter()
        .map(|row| {
            (
                row.owner.as_str(),
                row.planned_cents.get(),
                row.real_cents.get(),
            )
        })
        .collect()
}

fn totals_of(plan: &BudgetPlan) -> (i64, i64) {
    (plan.planned_cents.get(), plan.real_cents.get())
}

fn split_of(budget: &BudgetMonth) -> (i64, i64, i64) {
    (
        budget.split.needs_percent,
        budget.split.wants_percent,
        budget.split.savings_percent,
    )
}

impl Fixture {
    fn open(&self, month: &str) -> BudgetMonth {
        run(super::month(
            &self.state,
            BudgetMonthRequest {
                month: Some(month.into()),
                owners: None,
            },
        ))
        .unwrap()
    }

    fn try_set(
        &self,
        month: &str,
        owner: &str,
        kind: PlanKind,
        amount: &str,
    ) -> Result<(), AppError> {
        run(set_planned_amount(
            &self.state,
            SetPlannedAmountRequest {
                month: month.into(),
                owner: owner.into(),
                kind,
                amount: amount.into(),
            },
        ))
    }

    fn set(&self, month: &str, owner: &str, kind: PlanKind, amount: &str) {
        self.try_set(month, owner, kind, amount).unwrap();
    }

    fn bill(&self, month: &str, bill_type: BillType, owner: &str, amount: &str) -> i64 {
        run(add(
            &self.state,
            NewBill {
                month: month.into(),
                name: "Bill".into(),
                bill_type,
                owner: owner.into(),
                amount: amount.into(),
                category_id: self.category_id("Housing"),
            },
        ))
        .unwrap()
        .id
    }

    fn owned(&self, name: &str, owner: &str, kind: &str) -> i64 {
        run(sqlx::query_scalar(
            "INSERT INTO accounts (name, owner, bank_name, account_number, routing_number, kind) \
             VALUES (?, ?, 'Bank', x'00', x'00', ?) RETURNING id",
        )
        .bind(name)
        .bind(owner)
        .bind(kind)
        .fetch_one(&self.pool()))
        .unwrap()
    }

    fn give(&self, account_id: i64, owner: &str) {
        let account = run(accounts::list(&self.state))
            .unwrap()
            .into_iter()
            .find(|account| account.id == account_id)
            .unwrap();
        run(accounts::update(
            &self.state,
            UpdateAccountRequest {
                account_id,
                name: account.name,
                kind: account.kind,
                owner: owner.into(),
                bank_name: "Bank".into(),
            },
        ))
        .unwrap();
    }

    fn remove_account(&self, account_id: i64) {
        run(accounts::delete(
            &self.state,
            DeleteAccountRequest { account_id },
        ))
        .unwrap();
    }

    fn money(&self, account_id: i64, date: &str, cents: i64, category: Option<&str>) -> i64 {
        let id = self
            .row()
            .account(account_id)
            .date(date)
            .amount(Cents::new(cents))
            .insert();
        if let Some(category) = category {
            run(sqlx::query(
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) \
                 VALUES (?, ?)",
            )
            .bind(id)
            .bind(self.category_id(category))
            .execute(&self.pool()))
            .unwrap();
        }
        id
    }

    fn split_row(&self, id: i64, parts: &[(&str, &str)]) {
        let lines = parts
            .iter()
            .map(|(amount, category)| LineInput {
                name: "Part".into(),
                amount: (*amount).into(),
                category_id: Some(self.category_id(category)),
            })
            .collect();
        run(lines::save(
            &self.state,
            SaveTransactionLinesRequest {
                transaction_id: id,
                lines,
            },
        ))
        .unwrap();
    }
}

#[test]
fn every_account_owner_has_a_row_in_both_cards_by_name() {
    let f = fixture("rows");
    f.owned("Nest", "alex", "savings");
    f.owned("Second", "ME", "checking");
    let budget = f.open("2026-10");
    assert_eq!(owners_of(&budget.savings), [("alex", 0, 0), ("Me", 0, 0)]);
    assert_eq!(owners_of(&budget.income), [("alex", 0, 0), ("Me", 0, 0)]);
    assert_eq!(totals_of(&budget.savings), (0, 0));
    assert_eq!(totals_of(&budget.income), (0, 0));
    assert_eq!(split_of(&budget), (0, 0, 0));
    assert_eq!(budget.unplanned_cents.get(), 0);
}

#[test]
fn setting_a_planned_amount_replaces_the_one_before_for_that_owner_and_kind() {
    let f = fixture("set");
    f.owned("Nest", "Alex", "savings");
    f.set("2026-10", "Me", Savings, "$1,000");
    f.set("2026-10", "Me", Savings, " 500.25 ");
    f.set("2026-10", "Me", Income, "4,000");
    f.set("2026-10", "Alex", Income, "3000");
    let budget = f.open("2026-10");
    assert_eq!(
        owners_of(&budget.savings),
        [("Alex", 0, 0), ("Me", 50_025, 0)]
    );
    assert_eq!(
        owners_of(&budget.income),
        [("Alex", 300_000, 0), ("Me", 400_000, 0)]
    );
    assert_eq!(totals_of(&budget.savings), (50_025, 0));
    assert_eq!(totals_of(&budget.income), (700_000, 0));
}

#[test]
fn a_planned_amount_takes_the_owners_spelling_from_the_accounts() {
    let f = fixture("spelling");
    f.owned("Nest", "Zoë", "savings");
    f.set("2026-10", " ZOË ", Savings, "10");
    f.set("2026-10", "zoë", Savings, "20");
    assert_eq!(
        owners_of(&f.open("2026-10").savings),
        [("Me", 0, 0), ("Zoë", 2000, 0)]
    );
}

#[test]
fn a_planned_amount_is_read_like_a_bill_amount_and_a_refused_one_is_not_saved() {
    let f = fixture("amounts");
    f.set("2026-10", "Me", Income, "1000000000");
    assert_eq!(
        f.open("2026-10").income.planned_cents.get(),
        100_000_000_000
    );
    f.set("2026-10", "Me", Income, "0");
    assert_eq!(f.open("2026-10").income.planned_cents.get(), 0);
    f.set("2026-10", "Me", Income, "12");
    let refused = |typed: &str| message(f.try_set("2026-10", "Me", Income, typed));
    assert_eq!(refused(""), "Enter an amount like 49.99.");
    assert_eq!(refused("twelve"), "Enter an amount like 49.99.");
    assert_eq!(refused("12,34"), "Enter an amount like 49.99.");
    assert_eq!(refused("4.999"), "Use whole cents, like 49.99.");
    assert_eq!(refused("-0.01"), "The amount can't be below zero.");
    assert_eq!(refused("1000000000.01"), "Use at most $1,000,000,000.");
    assert_eq!(f.open("2026-10").income.planned_cents.get(), 1200);
}

#[test]
fn planned_amounts_can_be_set_only_for_real_months_up_to_one_ahead() {
    let f = fixture("range");
    assert_eq!(
        message(f.try_set("2026-12", "Me", Savings, "1")),
        "You can plan up to one month ahead."
    );
    assert_eq!(
        message(f.try_set("2026-13", "Me", Savings, "1")),
        "month must be YYYY-MM"
    );
    f.set("2026-11", "Me", Savings, "1");
    assert_eq!(f.open("2026-11").savings.planned_cents.get(), 100);
}

#[test]
fn an_owner_on_no_account_with_nothing_planned_cannot_be_given_an_amount() {
    let f = fixture("unknown");
    assert_eq!(
        message(f.try_set("2026-10", "Nobody", Savings, "5")),
        PICK_AN_OWNER
    );
    assert_eq!(
        message(f.try_set("2026-10", "", Income, "5")),
        PICK_AN_OWNER
    );
    let budget = f.open("2026-10");
    assert_eq!(owners_of(&budget.savings), [("Me", 0, 0)]);
    assert_eq!(owners_of(&budget.income), [("Me", 0, 0)]);
}

#[test]
fn a_new_month_copies_bills_and_planned_amounts_and_then_stands_alone() {
    let f = fixture("copy");
    f.bill("2026-08", BillType::Need, "Me", "1000");
    f.set("2026-08", "Me", Savings, "500");
    f.set("2026-08", "Me", Income, "4000");
    let copied = f.open("2026-10");
    assert_eq!(copied.planned_cents.get(), 100_000);
    assert_eq!(copied.savings.planned_cents.get(), 50_000);
    assert_eq!(copied.income.planned_cents.get(), 400_000);
    f.set("2026-10", "Me", Savings, "600");
    f.set("2026-08", "Me", Income, "4100");
    assert_eq!(f.open("2026-08").savings.planned_cents.get(), 50_000);
    assert_eq!(f.open("2026-10").income.planned_cents.get(), 400_000);
    assert_eq!(f.open("2026-10").savings.planned_cents.get(), 60_000);
}

#[test]
fn setting_an_amount_in_an_unopened_month_first_copies_the_earlier_one() {
    let f = fixture("set-unopened");
    f.bill("2026-08", BillType::Need, "Me", "1000");
    f.set("2026-08", "Me", Savings, "500");
    f.set("2026-08", "Me", Income, "4000");
    f.set("2026-10", "Me", Income, "4500");
    let budget = f.open("2026-10");
    assert_eq!(budget.planned_cents.get(), 100_000);
    assert_eq!(budget.savings.planned_cents.get(), 50_000);
    assert_eq!(budget.income.planned_cents.get(), 450_000);
}

#[test]
fn adding_a_bill_to_an_unopened_month_first_copies_the_planned_amounts() {
    let f = fixture("bill-unopened");
    f.set("2026-08", "Me", Income, "4000");
    f.bill("2026-10", BillType::Need, "Me", "10");
    let budget = f.open("2026-10");
    assert_eq!(budget.income.planned_cents.get(), 400_000);
    assert_eq!(budget.planned_cents.get(), 1000);
}

#[test]
fn an_earlier_month_with_only_planned_amounts_is_copied() {
    let f = fixture("only-plans");
    f.set("2026-08", "Me", Savings, "500");
    assert_eq!(f.open("2026-10").savings.planned_cents.get(), 50_000);
}

#[test]
fn a_month_with_no_bills_and_only_zero_amounts_is_passed_over() {
    let f = fixture("zeros");
    f.set("2026-08", "Me", Savings, "500");
    f.set("2026-09", "Me", Savings, "0");
    assert_eq!(f.open("2026-10").savings.planned_cents.get(), 50_000);
}

#[test]
fn a_month_with_bills_is_the_one_copied_even_with_nothing_else_planned() {
    let f = fixture("bills-latest");
    f.set("2026-08", "Me", Savings, "500");
    let bill = f.bill("2026-09", BillType::Need, "Me", "10");
    f.set("2026-09", "Me", Savings, "0");
    let budget = f.open("2026-10");
    assert_eq!(budget.savings.planned_cents.get(), 0);
    assert_eq!(budget.planned_cents.get(), 1000);
    assert!(budget.categories[0].bills[0].id != bill);
}

#[test]
fn saved_is_money_in_minus_money_out_of_the_owners_savings_accounts() {
    let f = fixture("saved");
    let nest = f.owned("Nest", "Me", "savings");
    let rainy = f.owned("Rainy", "me", "savings");
    let other = f.owned("Theirs", "Alex", "savings");
    f.money(nest, "2026-10-01", 50_000, None);
    f.money(nest, "2026-10-02", -10_000, Some("Groceries"));
    f.money(rainy, "2026-10-31", 700, Some("Paycheck"));
    let split = f.money(rainy, "2026-10-15", -3000, Some("Shopping"));
    f.split_row(split, &[("10", "Groceries")]);
    let out = f.money(1, "2026-10-05", -20_000, None);
    let into = f.money(nest, "2026-10-05", 20_000, None);
    f.link(out, into);
    f.money(1, "2026-10-06", 99_999, None);
    f.money(nest, "2026-09-30", 11_111, None);
    f.money(nest, "2026-11-01", 22_222, None);
    f.money(other, "2026-10-07", -4000, None);
    let budget = f.open("2026-10");
    assert_eq!(
        owners_of(&budget.savings),
        [("Alex", 0, -4000), ("Me", 0, 57_700)]
    );
    assert_eq!(totals_of(&budget.savings), (0, 53_700));
}

#[test]
fn received_is_the_income_categories_on_all_the_owners_accounts() {
    let f = fixture("received");
    let nest = f.owned("Nest", "me", "savings");
    let other = f.owned("Theirs", "Alex", "checking");
    f.money(1, "2026-10-01", 250_000, Some("Paycheck"));
    f.money(nest, "2026-10-31", 300, Some("Other income"));
    f.money(1, "2026-10-02", -1000, Some("Paycheck"));
    f.money(1, "2026-10-03", 5000, None);
    f.money(1, "2026-10-04", 6000, Some("Groceries"));
    let split = f.money(1, "2026-10-08", 3000, Some("Shopping"));
    f.split_row(split, &[("20", "Paycheck")]);
    let out = f.money(nest, "2026-10-09", -8000, None);
    let into = f.money(1, "2026-10-09", 8000, Some("Paycheck"));
    f.link(out, into);
    f.money(1, "2026-09-30", 11_111, Some("Paycheck"));
    f.money(1, "2026-11-01", 22_222, Some("Paycheck"));
    f.money(other, "2026-10-07", 4000, Some("Paycheck"));
    let budget = f.open("2026-10");
    assert_eq!(
        owners_of(&budget.income),
        [("Alex", 0, 4000), ("Me", 0, 251_300)]
    );
    assert_eq!(totals_of(&budget.income), (0, 255_300));
}

#[test]
fn real_totals_too_large_to_add_are_reported() {
    let f = fixture("overflow");
    let nest = f.owned("Nest", "Me", "savings");
    let other = f.owned("Theirs", "Alex", "savings");
    f.money(nest, "2026-10-01", i64::MAX, Some("Savings transfer"));
    f.money(other, "2026-10-01", i64::MAX, Some("Account transfer"));
    let result = run(super::month(
        &f.state,
        BudgetMonthRequest {
            month: Some("2026-10".into()),
            owners: None,
        },
    ));
    assert!(
        matches!(&result, Err(AppError::Database(why)) if why.contains("too large")),
        "{result:?}"
    );
}

#[test]
fn the_split_is_planned_bills_and_savings_as_shares_of_planned_income_rounded_half_up() {
    let f = fixture("split");
    f.set("2026-10", "Me", Income, "200");
    f.bill("2026-10", BillType::Need, "Me", "25");
    f.bill("2026-10", BillType::Want, "Me", "5");
    f.set("2026-10", "Me", Savings, "0.99");
    let budget = f.open("2026-10");
    assert_eq!(split_of(&budget), (13, 3, 0));
    assert_eq!(budget.unplanned_cents.get(), 16_901);
}

#[test]
fn uncategorized_bills_count_and_the_split_can_pass_one_hundred_percent() {
    let f = fixture("over");
    f.set("2026-10", "Me", Income, "100");
    let loose = f.bill("2026-10", BillType::Need, "Me", "150");
    f.bill("2026-10", BillType::Want, "Me", "30");
    f.set("2026-10", "Me", Savings, "20");
    f.exec("UPDATE budget_bills SET category_id = NULL");
    let budget = f.open("2026-10");
    assert_eq!(budget.categories[0].category_id, None, "bill {loose}");
    assert_eq!(split_of(&budget), (150, 30, 20));
    assert_eq!(budget.unplanned_cents.get(), -10_000);
}

#[test]
fn real_money_never_changes_the_split_or_unplanned() {
    let f = fixture("planned-only");
    let nest = f.owned("Nest", "Me", "savings");
    f.set("2026-10", "Me", Income, "1000");
    f.set("2026-10", "Me", Savings, "200");
    f.bill("2026-10", BillType::Need, "Me", "500");
    f.money(1, "2026-10-01", 900_000, Some("Paycheck"));
    f.money(1, "2026-10-02", -70_000, Some("Housing"));
    f.money(nest, "2026-10-03", 80_000, None);
    let budget = f.open("2026-10");
    assert_eq!(split_of(&budget), (50, 0, 20));
    assert_eq!(budget.unplanned_cents.get(), 30_000);
}

#[test]
fn with_no_planned_income_the_split_is_all_zero() {
    let f = fixture("no-income");
    f.bill("2026-10", BillType::Need, "Me", "500");
    f.bill("2026-10", BillType::Want, "Me", "40");
    f.set("2026-10", "Me", Savings, "60");
    let budget = f.open("2026-10");
    assert_eq!(split_of(&budget), (0, 0, 0));
    assert_eq!(budget.unplanned_cents.get(), -60_000);
}

#[test]
fn an_account_with_no_owner_leaves_plans_split_and_unplanned_empty() {
    let f = fixture("ownerless");
    f.bill("2026-10", BillType::Need, "Me", "500");
    f.set("2026-10", "Me", Income, "4000");
    f.set("2026-10", "Me", Savings, "100");
    f.owned("Spare", "", "savings");
    let budget = f.open("2026-10");
    assert_eq!(owners_of(&budget.savings), []);
    assert_eq!(owners_of(&budget.income), []);
    assert_eq!(totals_of(&budget.savings), (0, 0));
    assert_eq!(totals_of(&budget.income), (0, 0));
    assert_eq!(split_of(&budget), (0, 0, 0));
    assert_eq!(budget.unplanned_cents.get(), 0);
}

#[test]
fn an_owner_renamed_on_every_account_takes_the_planned_amounts_in_every_month() {
    let f = fixture("rename");
    let second = f.owned("Nest", "Me", "savings");
    f.set("2026-09", "Me", Savings, "100");
    f.set("2026-10", "Me", Income, "4000");
    f.give(1, "Sam");
    assert_eq!(
        owners_of(&f.open("2026-10").income),
        [("Me", 400_000, 0), ("Sam", 0, 0)],
        "another account still has the old name"
    );
    f.give(second, "Sam");
    assert_eq!(owners_of(&f.open("2026-09").savings), [("Sam", 10_000, 0)]);
    assert_eq!(owners_of(&f.open("2026-10").savings), [("Sam", 10_000, 0)]);
    assert_eq!(owners_of(&f.open("2026-10").income), [("Sam", 400_000, 0)]);
}

#[test]
fn renaming_to_an_owner_who_already_has_amounts_adds_them_together() {
    let f = fixture("merge");
    let second = f.owned("Nest", "Alex", "savings");
    f.set("2026-09", "Me", Savings, "100");
    f.set("2026-09", "Alex", Savings, "25");
    f.set("2026-10", "Alex", Income, "3000");
    f.set("2026-10", "Me", Income, "4000");
    f.set("2026-10", "Me", Savings, "7");
    f.give(second, "Me");
    let september = f.open("2026-09");
    assert_eq!(owners_of(&september.savings), [("Me", 12_500, 0)]);
    let october = f.open("2026-10");
    assert_eq!(owners_of(&october.income), [("Me", 700_000, 0)]);
    assert_eq!(owners_of(&october.savings), [("Me", 3_200, 0)]);
}

#[test]
fn renaming_to_the_name_of_a_deleted_owner_in_another_case_adds_their_amounts() {
    let f = fixture("merge-deleted");
    let old = f.owned("Old", "SAM", "savings");
    f.set("2026-10", "SAM", Savings, "25");
    f.set("2026-10", "Me", Savings, "100");
    f.remove_account(old);
    f.give(1, "Sam");
    let budget = f.open("2026-10");
    assert_eq!(owners_of(&budget.savings), [("Sam", 12_500, 0)]);
    f.set("2026-10", "Sam", Savings, "10");
    assert_eq!(
        owners_of(&f.open("2026-10").savings),
        [("Sam", 1000, 0)],
        "one amount is left to replace"
    );
}

#[test]
fn a_new_account_spelling_a_deleted_owner_differently_replaces_their_amount() {
    let f = fixture("respelled-return");
    let old = f.owned("Old", "SAM", "savings");
    f.set("2026-10", "SAM", Savings, "25");
    f.remove_account(old);
    f.owned("New", "Sam", "savings");
    f.set("2026-10", "Sam", Savings, "10");
    assert_eq!(
        owners_of(&f.open("2026-10").savings),
        [("Me", 0, 0), ("Sam", 1000, 0)]
    );
}

#[test]
fn changing_only_the_case_of_an_owner_keeps_their_planned_amounts() {
    let f = fixture("respell");
    f.set("2026-10", "Me", Savings, "100");
    f.give(1, "ME");
    assert_eq!(owners_of(&f.open("2026-10").savings), [("ME", 10_000, 0)]);
}

#[test]
fn a_deleted_owners_planned_amounts_stay_and_can_still_be_changed() {
    let f = fixture("deleted");
    let theirs = f.owned("Theirs", "Alex", "savings");
    f.set("2026-10", "Alex", Savings, "300");
    f.set("2026-10", "Alex", Income, "2000");
    f.set("2026-10", "Me", Income, "1000");
    f.money(theirs, "2026-10-01", 5000, Some("Paycheck"));
    f.remove_account(theirs);
    let kept = f.open("2026-10");
    assert_eq!(
        owners_of(&kept.savings),
        [("Alex", 30_000, 0), ("Me", 0, 0)]
    );
    assert_eq!(
        owners_of(&kept.income),
        [("Alex", 200_000, 0), ("Me", 100_000, 0)]
    );
    assert_eq!(totals_of(&kept.income), (300_000, 0));
    f.set("2026-10", "alex", Savings, "150");
    assert_eq!(f.open("2026-10").savings.planned_cents.get(), 15_000);
    f.set("2026-10", "Alex", Savings, "0");
    assert_eq!(f.open("2026-10").savings.planned_cents.get(), 0);
}

#[test]
fn a_deleted_owner_cannot_be_given_an_amount_in_a_month_without_one() {
    let f = fixture("deleted-other-month");
    let theirs = f.owned("Theirs", "Alex", "savings");
    f.set("2026-08", "Me", Savings, "1");
    assert_eq!(f.open("2026-09").savings.planned_cents.get(), 100);
    f.set("2026-10", "Alex", Savings, "300");
    f.remove_account(theirs);
    assert_eq!(
        message(f.try_set("2026-09", "Alex", Savings, "5")),
        PICK_AN_OWNER
    );
    assert_eq!(owners_of(&f.open("2026-09").savings), [("Me", 100, 0)]);
}

#[test]
fn a_deleted_owner_set_to_zero_keeps_the_row_there_and_is_left_out_of_later_copies() {
    let f = fixture("deleted-zero");
    let theirs = f.owned("Theirs", "Alex", "savings");
    f.set("2026-09", "Alex", Savings, "300");
    f.set("2026-09", "Alex", Income, "2000");
    f.set("2026-09", "Me", Savings, "1");
    f.remove_account(theirs);
    f.set("2026-09", "Alex", Savings, "0");
    f.set("2026-09", "Alex", Income, "0");
    let september = f.open("2026-09");
    assert_eq!(
        owners_of(&september.savings),
        [("Alex", 0, 0), ("Me", 100, 0)]
    );
    assert_eq!(owners_of(&september.income), [("Alex", 0, 0), ("Me", 0, 0)]);
    let october = f.open("2026-10");
    assert_eq!(owners_of(&october.savings), [("Me", 100, 0)]);
    assert_eq!(owners_of(&october.income), [("Me", 0, 0)]);
}

#[test]
fn a_deleted_owner_with_one_planned_amount_can_be_given_the_other() {
    let f = fixture("deleted-other-kind");
    let theirs = f.owned("Theirs", "Alex", "savings");
    f.set("2026-10", "Alex", Savings, "300");
    f.remove_account(theirs);
    assert_eq!(
        owners_of(&f.open("2026-10").income),
        [("Alex", 0, 0), ("Me", 0, 0)]
    );
    f.set("2026-10", "Alex", Income, "2000");
    assert_eq!(
        owners_of(&f.open("2026-10").income),
        [("Alex", 200_000, 0), ("Me", 0, 0)]
    );
}

#[test]
fn a_deleted_owner_can_be_given_an_amount_in_a_month_that_copies_one_of_theirs() {
    let f = fixture("deleted-unopened");
    let theirs = f.owned("Theirs", "Alex", "savings");
    f.set("2026-09", "Alex", Savings, "300");
    f.remove_account(theirs);
    f.set("2026-10", "Alex", Income, "2000");
    let october = f.open("2026-10");
    assert_eq!(
        owners_of(&october.savings),
        [("Alex", 30_000, 0), ("Me", 0, 0)]
    );
    assert_eq!(
        owners_of(&october.income),
        [("Alex", 200_000, 0), ("Me", 0, 0)]
    );
}

#[test]
fn a_refused_amount_does_not_open_the_month() {
    let f = fixture("refused-unopened");
    f.set("2026-09", "Me", Savings, "1");
    assert_eq!(
        message(f.try_set("2026-10", "Me", Savings, "twelve")),
        "Enter an amount like 49.99."
    );
    assert_eq!(
        message(f.try_set("2026-10", "Nobody", Savings, "5")),
        PICK_AN_OWNER
    );
    f.set("2026-09", "Me", Savings, "2");
    assert_eq!(f.open("2026-10").savings.planned_cents.get(), 200);
}

proptest! {
    #![proptest_config(proptest_config(24))]

    #[test]
    fn each_share_is_the_nearest_whole_percent_of_planned_income(
        income in 1i64..=1_000_000,
        need in 0i64..=2_000_000,
        saving in 0i64..=2_000_000,
    ) {
        let f = fixture("split-property");
        f.set("2026-10", "Me", Income, &Cents::new(income).to_string());
        f.set("2026-10", "Me", Savings, &Cents::new(saving).to_string());
        f.bill("2026-10", BillType::Need, "Me", &Cents::new(need).to_string());
        let budget = f.open("2026-10");
        let percent = |part: i64| (part * 200 + income) / (income * 2);
        prop_assert_eq!(split_of(&budget), (percent(need), 0, percent(saving)));
        prop_assert_eq!(budget.unplanned_cents.get(), income - need - saving);
    }
}
