use crate::types::{
    AppError, AppState, Bill, BudgetMonth, BudgetMonthRequest, DeleteBillRequest, NewBill,
    UpdateBillRequest,
};

fn missing<T>() -> Result<T, AppError> {
    Err(AppError::Database("not built".into()))
}

pub async fn month(
    _state: &AppState,
    _request: BudgetMonthRequest,
) -> Result<BudgetMonth, AppError> {
    missing()
}

pub async fn add(_state: &AppState, _request: NewBill) -> Result<Bill, AppError> {
    missing()
}

pub async fn update(_state: &AppState, _request: UpdateBillRequest) -> Result<Bill, AppError> {
    missing()
}

pub async fn delete(_state: &AppState, _request: DeleteBillRequest) -> Result<(), AppError> {
    missing()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::{FixedClock, TestDb, missing_db, run};
    use crate::types::{
        AccountKind, BillType, BudgetCategory, CategoryKind, Cents, DeleteAccountRequest,
        DeleteCategoryRequest, LineInput, NewCategory, SaveTransactionLinesRequest,
        UpdateAccountRequest, UpdateCategoryRequest,
    };
    use crate::{accounts, categories, lines, security};

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    fn fixture(name: &str) -> Fixture {
        let mut db = TestDb::new(&format!("budget-{name}"));
        db.state.clock = Box::new(FixedClock::at("2026-10-15 12:00:00"));
        Fixture(db)
    }

    fn message<T: std::fmt::Debug>(result: Result<T, AppError>) -> String {
        match result {
            Err(AppError::Validation(message)) => message,
            other => panic!("expected Validation, got {other:?}"),
        }
    }

    impl Fixture {
        fn try_open(&self, month: &str) -> Result<BudgetMonth, AppError> {
            run(super::month(
                &self.state,
                BudgetMonthRequest {
                    month: Some(month.into()),
                },
            ))
        }

        fn open(&self, month: &str) -> BudgetMonth {
            self.try_open(month).unwrap()
        }

        fn new_bill(&self, month: &str, name: &str, amount: &str, category: &str) -> NewBill {
            NewBill {
                month: month.into(),
                name: name.into(),
                bill_type: BillType::Need,
                owner: "Me".into(),
                amount: amount.into(),
                category_id: self.category_id(category),
            }
        }

        fn bill(&self, month: &str, name: &str, amount: &str, category: &str) -> i64 {
            run(add(
                &self.state,
                self.new_bill(month, name, amount, category),
            ))
            .unwrap()
            .id
        }

        fn spend(&self, date: &str, cents: i64, category: Option<&str>) -> i64 {
            let id = self.row().date(date).amount(Cents::new(cents)).insert();
            if let Some(category) = category {
                self.categorize(id, category);
            }
            id
        }

        fn categorize(&self, id: i64, category: &str) {
            run(sqlx::query(
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) VALUES (?, ?)",
            )
            .bind(id)
            .bind(self.category_id(category))
            .execute(&self.pool()))
            .unwrap();
        }

        fn split(&self, id: i64, parts: &[(&str, Option<&str>)]) {
            let lines = parts
                .iter()
                .map(|(amount, category)| LineInput {
                    name: "Part".into(),
                    amount: (*amount).into(),
                    category_id: category.map(|name| self.category_id(name)),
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

        fn change(&self, id: i64, change: UpdateBillRequest) -> Result<Bill, AppError> {
            run(update(&self.state, UpdateBillRequest { id, ..change }))
        }

        fn delete_category(&self, name: &str, replacement: Option<&str>) {
            run(categories::delete(
                &self.state,
                DeleteCategoryRequest {
                    id: self.category_id(name),
                    replacement_id: replacement.map(|name| self.category_id(name)),
                },
            ))
            .unwrap();
        }

        fn edit_category(&self, from: &str, to: &str, kind: CategoryKind, card_payment: bool) {
            run(categories::update(
                &self.state,
                UpdateCategoryRequest {
                    id: self.category_id(from),
                    name: to.into(),
                    description: String::new(),
                    kind,
                    card_payment,
                },
            ))
            .unwrap();
        }

        fn owned(&self, name: &str, owner: &str) -> i64 {
            run(sqlx::query_scalar(
                "INSERT INTO accounts (name, owner, bank_name, account_number, routing_number) \
                 VALUES (?, ?, 'Bank', x'00', x'00') RETURNING id",
            )
            .bind(name)
            .bind(owner)
            .fetch_one(&self.pool()))
            .unwrap()
        }

        fn set_owner(&self, account_id: i64, name: &str, owner: &str) {
            run(accounts::update(
                &self.state,
                UpdateAccountRequest {
                    account_id,
                    name: name.into(),
                    kind: AccountKind::Checking,
                    owner: owner.into(),
                    bank_name: "Bank".into(),
                },
            ))
            .unwrap();
        }
    }

    impl BudgetMonth {
        fn names(&self) -> Vec<&str> {
            self.categories
                .iter()
                .flat_map(|category| &category.bills)
                .map(|bill| bill.name.as_str())
                .collect()
        }

        fn category(&self, name: Option<&str>) -> &BudgetCategory {
            self.categories
                .iter()
                .find(|category| category.name.as_deref() == name)
                .unwrap_or_else(|| panic!("no {name:?} in {:?}", self.categories))
        }

        fn real(&self, name: &str) -> Option<i64> {
            self.category(Some(name)).real_cents.map(Cents::get)
        }

        fn owners_of_bills(&self) -> Vec<&str> {
            self.categories
                .iter()
                .flat_map(|category| &category.bills)
                .map(|bill| bill.owner.as_str())
                .collect()
        }
    }

    #[test]
    fn with_no_month_asked_the_current_one_opens() {
        let f = fixture("current");
        let opened = run(super::month(&f.state, BudgetMonthRequest { month: None })).unwrap();
        assert_eq!(opened.month, "2026-10");
        assert_eq!(opened.last_month, "2026-11");
        assert_eq!(opened.owners, ["Me"]);
        assert!(opened.categories.is_empty());
    }

    #[test]
    fn the_last_month_rolls_over_the_year() {
        let mut f = fixture("december");
        f.0.state.clock = Box::new(FixedClock::at("2026-12-31 23:59:00"));
        assert_eq!(f.open("2026-12").last_month, "2027-01");
        assert_eq!(f.open("2027-01").month, "2027-01");
    }

    #[test]
    fn only_real_months_up_to_one_ahead_open() {
        let f = fixture("range");
        assert_eq!(
            message(f.try_open("2026-12")),
            "You can plan up to one month ahead."
        );
        for bad in [
            "2026-13",
            "2026-00",
            "2026-1",
            "26-10",
            "2026-10-01",
            "",
            "october",
        ] {
            assert_eq!(message(f.try_open(bad)), "month must be YYYY-MM", "{bad}");
        }
        assert_eq!(
            message(run(add(
                &f.state,
                f.new_bill("2026-12", "Rent", "1", "Housing")
            ))),
            "You can plan up to one month ahead."
        );
    }

    #[test]
    fn bills_are_grouped_in_category_order_with_their_totals() {
        let f = fixture("groups");
        f.bill("2026-10", "Music", "12", "Subscriptions");
        f.bill("2026-10", "Rent", "$1,200.50", "Housing");
        f.bill("2026-10", "Video", "15.99", "Subscriptions");
        let opened = f.open("2026-10");
        assert_eq!(opened.names(), ["Rent", "Music", "Video"]);
        assert_eq!(
            opened.category(Some("Subscriptions")).planned_cents,
            Cents::new(2799)
        );
        assert_eq!(opened.planned_cents, Cents::new(122_849));
        assert_eq!(opened.real("Housing"), Some(0));
    }

    #[test]
    fn a_month_starts_as_a_copy_and_then_stands_alone() {
        let f = fixture("copy");
        let rent = f.bill("2026-08", "Rent", "1000", "Housing");
        assert_eq!(f.open("2026-10").names(), ["Rent"]);
        f.change(
            rent,
            UpdateBillRequest {
                amount: Some("1100".into()),
                ..Default::default()
            },
        )
        .unwrap();
        f.bill("2026-08", "Water", "40", "Utilities");
        assert_eq!(f.open("2026-10").planned_cents, Cents::new(100_000));
        assert_eq!(
            f.open("2026-09").planned_cents,
            Cents::new(114_000),
            "a skipped month copies the latest earlier one"
        );
        f.bill("2026-10", "Gym", "30", "Health and fitness");
        assert_eq!(f.open("2026-08").names(), ["Rent", "Water"]);
        assert_eq!(f.open("2026-11").names(), ["Rent", "Gym"]);
    }

    #[test]
    fn a_month_before_the_first_budget_stays_empty_until_it_gets_a_bill() {
        let f = fixture("before");
        f.bill("2026-10", "Rent", "1000", "Housing");
        assert!(f.open("2026-05").names().is_empty());
        assert!(f.open("2026-06").names().is_empty());
        f.bill("2026-05", "Old rent", "900", "Housing");
        assert_eq!(f.open("2026-06").names(), ["Old rent"]);
        assert_eq!(f.open("2026-10").names(), ["Rent"]);
    }

    #[test]
    fn a_month_whose_bills_were_removed_stays_empty() {
        let f = fixture("emptied");
        f.bill("2026-08", "Rent", "1000", "Housing");
        let opened = f.open("2026-10");
        let id = opened.categories[0].bills[0].id;
        run(delete(&f.state, DeleteBillRequest { id })).unwrap();
        assert!(f.open("2026-10").names().is_empty());
        assert_eq!(f.open("2026-08").names(), ["Rent"]);
        assert_eq!(
            f.open("2026-11").names(),
            ["Rent"],
            "a month with no bills is not a budget to copy"
        );
    }

    #[test]
    fn a_bill_added_to_an_unopened_month_joins_the_copied_ones() {
        let f = fixture("add-unopened");
        f.bill("2026-09", "Rent", "1000", "Housing");
        f.bill("2026-10", "Water", "40", "Utilities");
        assert_eq!(f.open("2026-10").names(), ["Rent", "Water"]);
    }

    #[test]
    fn opening_a_month_twice_at_once_copies_it_once() {
        let f = fixture("race");
        f.bill("2026-09", "Rent", "1000", "Housing");
        let request = || BudgetMonthRequest {
            month: Some("2026-10".into()),
        };
        let (a, b) = run(async {
            tokio::join!(
                super::month(&f.state, request()),
                super::month(&f.state, request()),
            )
        });
        assert_eq!(a.unwrap().names(), ["Rent"]);
        assert_eq!(b.unwrap().names(), ["Rent"]);
        assert_eq!(f.open("2026-10").names(), ["Rent"]);
    }

    #[test]
    fn an_account_with_no_owner_keeps_every_month_closed() {
        let f = fixture("ownerless");
        f.bill("2026-09", "Rent", "1000", "Housing");
        f.spend("2026-10-02", -500, Some("Housing"));
        let spare = f.owned("Spare", "");
        let closed = f.open("2026-10");
        assert_eq!(closed.accounts_without_owner, ["Spare"]);
        assert!(closed.categories.is_empty());
        assert_eq!(closed.spent_cents, Cents::default());
        f.bill("2026-09", "Water", "40", "Utilities");
        f.set_owner(spare, "Spare", "Me");
        let opened = f.open("2026-10");
        assert!(opened.accounts_without_owner.is_empty());
        assert_eq!(
            opened.names(),
            ["Rent", "Water"],
            "looking at a closed month copied nothing"
        );
    }

    #[test]
    fn real_follows_the_spending_rules() {
        let f = fixture("real");
        f.bill("2026-10", "Food", "100", "Groceries");
        f.bill("2026-10", "Clothes", "50", "Shopping");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        f.spend("2026-10-31", 1000, Some("Groceries"));
        f.spend("2026-09-30", -7777, Some("Groceries"));
        f.spend("2026-11-01", -8888, Some("Groceries"));
        let split = f.spend("2026-10-10", -3000, Some("Shopping"));
        f.split(
            split,
            &[("10", Some("Groceries")), ("15", Some("Shopping"))],
        );
        let opened = f.open("2026-10");
        assert_eq!(opened.real("Groceries"), Some(5000));
        assert_eq!(
            opened.real("Shopping"),
            Some(2000),
            "the discrepancy counts in the row's category"
        );
        assert_eq!(opened.spent_cents, Cents::new(7000));
    }

    #[test]
    fn spent_adds_spending_with_no_bill_and_uncategorized_money_out() {
        let f = fixture("spent");
        f.bill("2026-10", "Food", "100", "Groceries");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        f.spend("2026-10-02", -2000, Some("Travel"));
        f.spend("2026-10-03", -300, None);
        f.spend("2026-10-04", 250_000, None);
        f.spend("2026-10-05", 300_000, Some("Paycheck"));
        f.spend("2026-10-06", -900, Some("Savings transfer"));
        assert_eq!(f.open("2026-10").spent_cents, Cents::new(7300));
    }

    #[test]
    fn a_month_with_no_bills_still_shows_what_was_spent() {
        let f = fixture("spent-empty");
        f.spend("2026-10-01", -5000, Some("Groceries"));
        assert_eq!(f.open("2026-10").spent_cents, Cents::new(5000));
    }

    #[test]
    fn a_linked_transfer_never_counts() {
        let f = fixture("linked");
        f.account("Card");
        f.bill("2026-10", "Card", "100", "Credit card payment");
        let out = f.spend("2026-10-05", -9000, Some("Credit card payment"));
        assert_eq!(f.open("2026-10").real("Credit card payment"), Some(9000));
        let inflow = f
            .row()
            .account(2)
            .date("2026-10-05")
            .amount(Cents::new(9000))
            .insert();
        f.link(out, inflow);
        let opened = f.open("2026-10");
        assert_eq!(opened.real("Credit card payment"), Some(0));
        assert_eq!(opened.spent_cents, Cents::default());
    }

    #[test]
    fn card_payments_count_whatever_the_category_is_called() {
        let f = fixture("card");
        f.edit_category("Credit card payment", "Visa", CategoryKind::Transfer, true);
        f.bill("2026-10", "Visa", "300", "Visa");
        f.spend("2026-10-05", -25_000, Some("Visa"));
        let opened = f.open("2026-10");
        assert_eq!(opened.real("Visa"), Some(25_000));
        assert_eq!(opened.spent_cents, Cents::new(25_000));
    }

    #[test]
    fn a_new_category_can_take_over_card_payments() {
        let f = fixture("card-new");
        f.delete_category("Credit card payment", None);
        run(categories::add(
            &f.state,
            NewCategory {
                name: "Cards".into(),
                description: String::new(),
                kind: CategoryKind::Transfer,
                card_payment: true,
            },
        ))
        .unwrap();
        f.bill("2026-10", "Card", "300", "Cards");
        f.spend("2026-10-05", -100, Some("Cards"));
        assert_eq!(f.open("2026-10").real("Cards"), Some(100));
    }

    #[test]
    fn a_category_that_stops_counting_keeps_its_bills_without_a_real_amount() {
        let f = fixture("kind-change");
        f.bill("2026-10", "Pocket money", "20", "Gifts and donations");
        f.spend("2026-10-05", -100, Some("Gifts and donations"));
        f.edit_category("Gifts and donations", "Gifts", CategoryKind::Income, false);
        let opened = f.open("2026-10");
        assert_eq!(opened.real("Gifts"), None);
        assert_eq!(opened.planned_cents, Cents::new(2000));
        assert_eq!(opened.spent_cents, Cents::default());
    }

    #[test]
    fn only_spending_and_card_payment_categories_take_bills() {
        let f = fixture("allowed");
        for name in ["Paycheck", "Savings transfer", "Account transfer"] {
            assert_eq!(
                message(run(add(&f.state, f.new_bill("2026-10", "Bill", "1", name)))),
                "Pick a spending category.",
                "{name}"
            );
        }
        let gone = NewBill {
            category_id: 999,
            ..f.new_bill("2026-10", "Bill", "1", "Housing")
        };
        assert!(matches!(
            run(add(&f.state, gone)),
            Err(AppError::NotFound(_))
        ));
        assert!(f.open("2026-10").names().is_empty());
    }

    #[test]
    fn amounts_are_read_as_typed_or_refused_with_a_reason() {
        let f = fixture("amounts");
        let id = f.bill("2026-10", "Rent", "5", "Housing");
        let set = |amount: &str| {
            f.change(
                id,
                UpdateBillRequest {
                    amount: Some(amount.into()),
                    ..Default::default()
                },
            )
        };
        for (typed, cents) in [
            ("0", 0),
            (" 49.99 ", 4999),
            ("$1,234.5", 123_450),
            ("1,234,567", 123_456_700),
            ("1000000000", 100_000_000_000),
        ] {
            assert_eq!(
                set(typed).unwrap().amount_cents,
                Cents::new(cents),
                "{typed}"
            );
        }
        for (typed, why) in [
            ("", "Enter an amount like 49.99."),
            ("abc", "Enter an amount like 49.99."),
            ("12,34", "Enter an amount like 49.99."),
            ("1,2345", "Enter an amount like 49.99."),
            (",123", "Enter an amount like 49.99."),
            ("1.234,56", "Enter an amount like 49.99."),
            ("4.999", "Use whole cents, like 49.99."),
            ("-5", "The amount can't be below zero."),
            ("1000000000.01", "Use at most $1,000,000,000."),
        ] {
            assert_eq!(message(set(typed)), why, "{typed}");
        }
        assert_eq!(f.open("2026-10").planned_cents, Cents::new(100_000_000_000));
    }

    #[test]
    fn names_are_trimmed_and_limited() {
        let f = fixture("names");
        let with = |name: &str| run(add(&f.state, f.new_bill("2026-10", name, "1", "Housing")));
        assert_eq!(with("  Rent ").unwrap().name, "Rent");
        assert_eq!(with(&"é".repeat(100)).unwrap().name, "é".repeat(100));
        assert_eq!(message(with("  ")), "Enter a bill name.");
        assert_eq!(
            message(with(&"x".repeat(101))),
            "Use at most 100 characters."
        );
    }

    #[test]
    fn an_owner_must_be_on_an_account_and_takes_its_spelling() {
        let f = fixture("owners");
        f.owned("Joint", "Zoë");
        let with = |owner: &str| {
            run(add(
                &f.state,
                NewBill {
                    owner: owner.into(),
                    ..f.new_bill("2026-10", "Rent", "1", "Housing")
                },
            ))
        };
        assert_eq!(with(" ZOË ").unwrap().owner, "Zoë");
        assert_eq!(message(with("Nobody")), "Pick an owner from your accounts.");
        assert_eq!(f.open("2026-10").owners, ["Me", "Zoë"]);
    }

    #[test]
    fn a_change_touches_only_the_fields_it_names() {
        let f = fixture("partial");
        let id = f.bill("2026-10", "Music", "12", "Subscriptions");
        let changed = f
            .change(
                id,
                UpdateBillRequest {
                    bill_type: Some(BillType::Want),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            changed,
            Bill {
                id,
                name: "Music".into(),
                bill_type: BillType::Want,
                owner: "Me".into(),
                amount_cents: Cents::new(1200),
                category_id: Some(f.category_id("Subscriptions")),
            }
        );
        let moved = f
            .change(
                id,
                UpdateBillRequest {
                    name: Some("Radio".into()),
                    category_id: Some(f.category_id("Entertainment")),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(moved.name, "Radio");
        assert_eq!(
            f.open("2026-10").category(Some("Entertainment")).bills,
            [moved]
        );
    }

    #[test]
    fn a_removed_bill_cannot_be_changed_or_removed_again() {
        let f = fixture("gone");
        let id = f.bill("2026-10", "Music", "12", "Subscriptions");
        run(delete(&f.state, DeleteBillRequest { id })).unwrap();
        assert!(matches!(
            run(delete(&f.state, DeleteBillRequest { id })),
            Err(AppError::NotFound(_))
        ));
        assert!(matches!(
            f.change(id, UpdateBillRequest::default()),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn a_renamed_category_shows_its_new_name() {
        let f = fixture("rename-category");
        f.bill("2026-10", "Music", "12", "Subscriptions");
        f.edit_category("Subscriptions", "Streaming", CategoryKind::Spending, false);
        assert_eq!(
            f.open("2026-10").category(Some("Streaming")).bills[0].name,
            "Music"
        );
    }

    #[test]
    fn deleting_a_category_moves_its_bills_in_every_month() {
        let f = fixture("delete-move");
        f.bill("2026-09", "Music", "12", "Subscriptions");
        f.open("2026-10");
        f.delete_category("Subscriptions", Some("Entertainment"));
        for month in ["2026-09", "2026-10"] {
            let opened = f.open(month);
            assert_eq!(
                opened.category(Some("Entertainment")).bills[0].name,
                "Music"
            );
        }
    }

    #[test]
    fn deleting_a_category_without_a_replacement_keeps_its_bills_uncategorized() {
        let f = fixture("delete-leave");
        f.bill("2026-09", "Music", "12", "Subscriptions");
        f.bill("2026-09", "Rent", "1000", "Housing");
        f.spend("2026-10-01", -700, Some("Subscriptions"));
        f.open("2026-10");
        f.delete_category("Subscriptions", None);
        for month in ["2026-09", "2026-10"] {
            let opened = f.open(month);
            assert_eq!(
                opened.names(),
                ["Rent", "Music"],
                "uncategorized comes last"
            );
            let group = opened.category(None);
            assert_eq!(group.planned_cents, Cents::new(1200));
            assert_eq!(group.real_cents, None);
        }
        assert_eq!(f.open("2026-10").spent_cents, Cents::new(700));
        assert_eq!(f.open("2026-11").names(), ["Rent", "Music"]);

        let id = f.open("2026-10").category(None).bills[0].id;
        let priced = f
            .change(
                id,
                UpdateBillRequest {
                    amount: Some("13".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            (priced.category_id, priced.amount_cents.get()),
            (None, 1300)
        );
        f.change(
            id,
            UpdateBillRequest {
                category_id: Some(f.category_id("Entertainment")),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(f.open("2026-10").real("Entertainment"), Some(0));
    }

    #[test]
    fn categories_report_the_months_they_are_budgeted_in() {
        let f = fixture("usage");
        f.bill("2026-09", "Music", "12", "Subscriptions");
        f.bill("2026-09", "Video", "12", "Subscriptions");
        f.open("2026-10");
        let listed = run(categories::list(&f.state)).unwrap();
        let months = |name: &str| {
            listed
                .iter()
                .find(|c| c.name == name)
                .unwrap()
                .budget_month_count
        };
        assert_eq!((months("Subscriptions"), months("Housing")), (2, 0));
    }

    #[test]
    fn an_owner_renamed_on_every_account_is_renamed_on_the_bills() {
        let f = fixture("rename-owner");
        let second = f.owned("Second", "Me");
        f.owned("Other", "Alex");
        f.bill("2026-09", "Rent", "1000", "Housing");
        f.open("2026-10");
        run(add(
            &f.state,
            NewBill {
                owner: "Alex".into(),
                ..f.new_bill("2026-10", "Gym", "1", "Housing")
            },
        ))
        .unwrap();
        f.set_owner(1, "Checking", "Sam");
        assert_eq!(f.open("2026-10").owners_of_bills(), ["Me", "Alex"]);
        f.set_owner(second, "Second", "Sam");
        assert_eq!(f.open("2026-09").owners_of_bills(), ["Sam"]);
        assert_eq!(f.open("2026-10").owners_of_bills(), ["Sam", "Alex"]);
    }

    #[test]
    fn respelling_the_only_accounts_owner_respells_the_bills() {
        let f = fixture("respell");
        f.bill("2026-10", "Rent", "1000", "Housing");
        f.set_owner(1, "Checking", "ME");
        assert_eq!(f.open("2026-10").owners_of_bills(), ["ME"]);
    }

    #[test]
    fn a_deleted_owners_bills_stay_and_can_still_be_changed() {
        let f = fixture("delete-owner");
        let account = f.owned("Joint", "Alex");
        let id = run(add(
            &f.state,
            NewBill {
                owner: "Alex".into(),
                ..f.new_bill("2026-10", "Gym", "30", "Housing")
            },
        ))
        .unwrap()
        .id;
        run(accounts::delete(
            &f.state,
            DeleteAccountRequest {
                account_id: account,
            },
        ))
        .unwrap();
        let opened = f.open("2026-10");
        assert_eq!(opened.owners_of_bills(), ["Alex"]);
        assert_eq!(opened.owners, ["Me"]);
        let changed = f
            .change(
                id,
                UpdateBillRequest {
                    owner: Some("Alex".into()),
                    amount: Some("31".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(changed.owner, "Alex");
    }

    #[test]
    fn a_missing_database_is_reported() {
        let state = missing_db();
        assert!(matches!(
            run(super::month(&state, BudgetMonthRequest { month: None })),
            Err(AppError::Database(_))
        ));
        assert!(security::pool(&state).is_err());
    }
}
