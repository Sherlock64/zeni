use super::*;
use crate::testkit::{FixedClock, proptest_config, run};
use crate::types::{BillType, BudgetMonth, Cents};

struct Household {
    f: Fixture,
    alex: i64,
    nest: i64,
}

fn household(name: &str) -> Household {
    let f = fixture(&format!("owners-{name}"));
    let alex = f.owned("Alex checking", "Alex", "checking");
    let nest = f.owned("Nest", "Alex", "savings");
    Household { f, alex, nest }
}

fn spending_household(name: &str) -> Household {
    let h = household(name);
    let f = &h.f;
    f.billed("2026-10", "Me", "Housing", "1000", BillType::Need);
    f.billed("2026-10", "Me", "Groceries", "100", BillType::Need);
    f.billed("2026-10", "Alex", "Subscriptions", "20", BillType::Want);
    f.set("2026-10", "Me", Savings, "100");
    f.set("2026-10", "Me", Income, "3000");
    f.set("2026-10", "Alex", Savings, "200");
    f.set("2026-10", "Alex", Income, "2000");
    f.money(1, "2026-10-01", -100_000, Some("Housing"));
    f.money(1, "2026-10-02", -1500, Some("Subscriptions"));
    f.money(1, "2026-10-03", -4000, Some("Groceries"));
    f.money(1, "2026-10-04", -700, None);
    f.money(1, "2026-10-05", 300_000, Some("Paycheck"));
    f.money(h.alex, "2026-10-06", -3000, Some("Groceries"));
    f.money(h.alex, "2026-10-07", -2000, Some("Subscriptions"));
    f.money(h.alex, "2026-10-08", -300, None);
    f.money(h.alex, "2026-10-09", -200, None);
    f.money(h.alex, "2026-10-10", -6000, Some("Travel"));
    f.money(h.alex, "2026-10-11", 190_000, Some("Paycheck"));
    f.money(h.nest, "2026-10-12", 50_000, Some("Savings transfer"));
    f.money(h.nest, "2026-10-13", -10_000, Some("Savings transfer"));
    h
}

impl Fixture {
    fn open_for(&self, month: &str, owners: &[&str]) -> BudgetMonth {
        run(crate::budget::month(
            &self.state,
            BudgetMonthRequest {
                month: Some(month.into()),
                owners: Some(owners.iter().map(|owner| (*owner).into()).collect()),
            },
        ))
        .unwrap()
    }

    fn billed(&self, month: &str, owner: &str, category: &str, amount: &str, bill_type: BillType) {
        run(add(
            &self.state,
            NewBill {
                month: month.into(),
                name: format!("{owner} {category}"),
                bill_type,
                owner: owner.into(),
                amount: amount.into(),
                category_id: self.category_id(category),
            },
        ))
        .unwrap();
    }
}

fn bills_of(budget: &BudgetMonth) -> Vec<&str> {
    budget
        .categories
        .iter()
        .flat_map(|category| &category.bills)
        .map(|bill| bill.name.as_str())
        .collect()
}

fn categories_of(budget: &BudgetMonth) -> Vec<(&str, i64, Option<i64>)> {
    budget
        .categories
        .iter()
        .map(|category| {
            (
                category.name.as_deref().unwrap_or("none"),
                category.planned_cents.get(),
                category.real_cents.map(Cents::get),
            )
        })
        .collect()
}

fn needs_of(budget: &BudgetMonth) -> Vec<(&str, i64)> {
    budget
        .needs_budget
        .categories
        .iter()
        .map(|row| (row.name.as_str(), row.spent_cents.get()))
        .collect()
}

fn loose_of(budget: &BudgetMonth) -> Option<(u32, i64)> {
    budget
        .needs_budget
        .uncategorized
        .as_ref()
        .map(|row| (row.count, row.spent_cents.get()))
}

#[test]
fn only_the_ticked_owners_bills_and_their_totals_are_listed() {
    let h = spending_household("bills");
    let alex = h.f.open_for("2026-10", &["Alex"]);
    assert_eq!(bills_of(&alex), ["Alex Subscriptions"]);
    assert_eq!(alex.planned_cents.get(), 2000);
}

#[test]
fn a_categorys_real_amount_is_what_the_ticked_owners_spent_whoever_has_the_bill() {
    let h = spending_household("real");
    assert_eq!(
        categories_of(&h.f.open_for("2026-10", &["Me"])),
        [
            ("Housing", 100_000, Some(100_000)),
            ("Groceries", 10_000, Some(4000)),
        ]
    );
    assert_eq!(
        categories_of(&h.f.open_for("2026-10", &["Alex"])),
        [("Subscriptions", 2000, Some(2000))]
    );
}

#[test]
fn spent_is_what_left_the_ticked_owners_accounts() {
    let h = spending_household("spent");
    assert_eq!(h.f.open_for("2026-10", &["Me"]).spent_cents.get(), 106_200);
    assert_eq!(h.f.open_for("2026-10", &["Alex"]).spent_cents.get(), 11_500);
}

#[test]
fn a_category_needs_a_budget_when_the_ticked_owner_spent_in_it_and_only_someone_else_has_a_bill() {
    let h = spending_household("needs-one");
    let mine = h.f.open_for("2026-10", &["Me"]);
    assert_eq!(needs_of(&mine), [("Subscriptions", 1500)]);
    assert_eq!(loose_of(&mine), Some((1, 700)));
    assert_eq!(mine.needs_budget.total_cents.get(), 2200);
    let alex = h.f.open_for("2026-10", &["Alex"]);
    assert_eq!(needs_of(&alex), [("Travel", 6000), ("Groceries", 3000)]);
    assert_eq!(loose_of(&alex), Some((2, 500)));
    assert_eq!(alex.needs_budget.total_cents.get(), 9500);
}

#[test]
fn a_category_needs_no_budget_when_any_ticked_owner_has_a_bill_in_it() {
    let h = spending_household("needs-both");
    let both = h.f.open_for("2026-10", &["Me", "Alex"]);
    assert_eq!(needs_of(&both), [("Travel", 6000)]);
    assert_eq!(loose_of(&both), Some((3, 1200)));
    assert_eq!(both.needs_budget.total_cents.get(), 7200);
}

#[test]
fn savings_and_income_have_only_the_ticked_owners_rows_and_totals() {
    let h = spending_household("cards");
    let mine = h.f.open_for("2026-10", &["Me"]);
    assert_eq!(owners_of(&mine.savings), [("Me", 10_000, 0)]);
    assert_eq!(totals_of(&mine.savings), (10_000, 0));
    assert_eq!(owners_of(&mine.income), [("Me", 300_000, 300_000)]);
    assert_eq!(totals_of(&mine.income), (300_000, 300_000));
    let alex = h.f.open_for("2026-10", &["Alex"]);
    assert_eq!(owners_of(&alex.savings), [("Alex", 20_000, 40_000)]);
    assert_eq!(totals_of(&alex.savings), (20_000, 40_000));
    assert_eq!(owners_of(&alex.income), [("Alex", 200_000, 190_000)]);
    assert_eq!(totals_of(&alex.income), (200_000, 190_000));
}

#[test]
fn the_split_and_unplanned_use_only_the_ticked_owners_plans_and_bills() {
    let h = spending_household("split");
    let mine = h.f.open_for("2026-10", &["Me"]);
    assert_eq!(split_of(&mine), (37, 0, 3));
    assert_eq!(mine.unplanned_cents.get(), 180_000);
    let alex = h.f.open_for("2026-10", &["Alex"]);
    assert_eq!(split_of(&alex), (0, 1, 10));
    assert_eq!(alex.unplanned_cents.get(), 178_000);
}

#[test]
fn no_owners_an_empty_list_and_every_owner_give_the_same_month() {
    let h = spending_household("everyone");
    let all = h.f.open("2026-10");
    assert_eq!(h.f.open_for("2026-10", &[]), all);
    assert_eq!(h.f.open_for("2026-10", &["Alex", "Me"]), all);
    assert_eq!(all.spent_cents.get(), 117_700);
}

#[test]
fn a_ticked_name_matches_whatever_its_case_and_outer_spaces_and_counts_once() {
    let h = spending_household("matching");
    assert_eq!(
        h.f.open_for("2026-10", &["  aLEX ", "Alex"]),
        h.f.open_for("2026-10", &["Alex"])
    );
    assert_eq!(
        h.f.open_for("2026-10", &[" ALEX"]).spent_cents.get(),
        11_500
    );
}

#[test]
fn an_unknown_name_matches_nothing_and_is_not_an_error() {
    let h = spending_household("unknown");
    let nobody = h.f.open_for("2026-10", &["Nobody"]);
    assert!(nobody.categories.is_empty());
    assert_eq!(nobody.planned_cents.get(), 0);
    assert_eq!(nobody.spent_cents.get(), 0);
    assert_eq!(totals_of(&nobody.savings), (0, 0));
    assert_eq!(totals_of(&nobody.income), (0, 0));
    assert!(nobody.savings.owners.is_empty());
    assert!(nobody.income.owners.is_empty());
    assert_eq!(split_of(&nobody), (0, 0, 0));
    assert_eq!(nobody.unplanned_cents.get(), 0);
    assert_eq!(nobody.needs_budget, Default::default());
    assert_eq!(nobody.owners, ["Alex", "Me"]);
    assert_eq!(nobody.offered_owners, ["Alex", "Me"]);
}

#[test]
fn a_linked_transfer_between_owners_is_spending_for_neither() {
    let h = household("linked");
    let out = h.f.money(1, "2026-10-05", -9000, None);
    let inflow = h.f.money(h.alex, "2026-10-05", 9000, None);
    h.f.link(out, inflow);
    let mine = h.f.open_for("2026-10", &["Me"]);
    assert_eq!(mine.spent_cents.get(), 0);
    assert_eq!(mine.needs_budget, Default::default());
    assert_eq!(h.f.open_for("2026-10", &["Alex"]).spent_cents.get(), 0);
}

#[test]
fn an_owner_with_no_account_left_keeps_their_bill_but_has_no_spending_or_card_rows() {
    let h = spending_household("gone");
    let sam = h.f.owned("Sam checking", "Sam", "checking");
    h.f.billed("2026-10", "Sam", "Travel", "30", BillType::Want);
    h.f.remove_account(sam);
    let gone = h.f.open_for("2026-10", &["Sam"]);
    assert_eq!(bills_of(&gone), ["Sam Travel"]);
    assert_eq!(categories_of(&gone), [("Travel", 3000, Some(0))]);
    assert_eq!(gone.spent_cents.get(), 0);
    assert!(gone.savings.owners.is_empty());
    assert!(gone.income.owners.is_empty());
    assert_eq!(gone.unplanned_cents.get(), -3000);
    assert_eq!(gone.needs_budget, Default::default());
    assert_eq!(gone.owners, ["Alex", "Me"]);
    assert_eq!(gone.offered_owners, ["Alex", "Me", "Sam"]);
}

#[test]
fn an_owner_with_no_account_is_offered_only_in_months_with_their_bill_or_planned_row() {
    let mut h = household("offered-months");
    let sam = h.f.owned("Sam checking", "Sam", "checking");
    let bo = h.f.owned("Bo checking", "Bo", "checking");
    h.f.billed("2026-08", "Me", "Housing", "1", BillType::Need);
    h.f.set("2026-10", "Bo", Savings, "0");
    h.f.billed("2026-09", "Sam", "Travel", "30", BillType::Want);
    h.f.remove_account(sam);
    h.f.0.state.clock = Box::new(FixedClock::at("2026-10-15 12:00:01"));
    h.f.remove_account(bo);
    assert_eq!(h.f.open("2026-08").offered_owners, ["Alex", "Me"]);
    assert_eq!(h.f.open("2026-09").offered_owners, ["Alex", "Me", "Sam"]);
    assert_eq!(h.f.open("2026-10").offered_owners, ["Alex", "Bo", "Me"]);
}

#[test]
fn offered_owners_are_one_per_name_sorted_ignoring_case_whatever_is_ticked() {
    let f = fixture("owners-offered-order");
    f.owned("Zed checking", "Zed", "checking");
    f.owned("Bea checking", "bea", "checking");
    f.billed("2026-10", "bea", "Housing", "1", BillType::Need);
    f.set("2026-10", "Zed", Savings, "1");
    let expected = ["bea", "Me", "Zed"];
    assert_eq!(f.open("2026-10").offered_owners, expected);
    assert_eq!(f.open_for("2026-10", &["Zed"]).offered_owners, expected);
    assert_eq!(f.open_for("2026-10", &["Nobody"]).offered_owners, expected);
}

#[test]
fn no_one_is_offered_while_an_account_has_no_owner() {
    let h = spending_household("ownerless");
    h.f.owned("Spare", "", "checking");
    let closed = h.f.open_for("2026-10", &["Alex"]);
    assert_eq!(closed.accounts_without_owner, ["Spare"]);
    assert!(closed.offered_owners.is_empty());
    assert!(closed.categories.is_empty());
}

#[test]
fn opening_a_month_filtered_still_copies_it_for_everyone() {
    let h = household("copy");
    h.f.billed("2026-09", "Me", "Housing", "10", BillType::Need);
    h.f.billed("2026-09", "Alex", "Travel", "20", BillType::Need);
    h.f.set("2026-09", "Me", Savings, "1");
    h.f.set("2026-09", "Alex", Savings, "2");
    let mine = h.f.open_for("2026-10", &["Me"]);
    assert_eq!(bills_of(&mine), ["Me Housing"]);
    assert_eq!(totals_of(&mine.savings), (100, 0));
    let all = h.f.open("2026-10");
    assert_eq!(bills_of(&all), ["Me Housing", "Alex Travel"]);
    assert_eq!(totals_of(&all.savings), (300, 0));
}

proptest! {
    #![proptest_config(proptest_config(16))]

    #[test]
    fn each_owners_spent_is_their_own_accounts_and_together_they_make_everyones(
        mine in prop::collection::vec(1i64..=1_000_000, 0..5),
        theirs in prop::collection::vec(1i64..=1_000_000, 0..5),
    ) {
        let h = household("property");
        mine.iter().for_each(|cents| {
            h.f.money(1, "2026-10-02", -cents, Some("Groceries"));
        });
        theirs.iter().for_each(|cents| {
            h.f.money(h.alex, "2026-10-02", -cents, None);
        });
        let spent = |owners: &[&str]| h.f.open_for("2026-10", owners).spent_cents.get();
        let (me, alex) = (mine.iter().sum::<i64>(), theirs.iter().sum::<i64>());
        prop_assert_eq!(spent(&["Me"]), me);
        prop_assert_eq!(spent(&["Alex"]), alex);
        prop_assert_eq!(spent(&[]), me + alex);
    }
}
