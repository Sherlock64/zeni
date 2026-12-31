ALTER TABLE categories ADD COLUMN card_payment INTEGER NOT NULL DEFAULT 0 CHECK (card_payment IN (0, 1));
-- Marking the starter card payment category is not a list change, so builds stay up to date.
DROP TRIGGER categories_out_of_date_update;
-- 22 is the id 0006_categories.sql gave Credit card payment, so a renamed one is still found.
UPDATE categories SET card_payment = 1 WHERE id = (
  SELECT id FROM categories
  WHERE built_in = 0 AND kind = 'transfer' AND (name = 'Credit card payment' OR id = 22)
  ORDER BY name = 'Credit card payment' DESC LIMIT 1
);
CREATE TRIGGER categories_out_of_date_update AFTER UPDATE ON categories BEGIN UPDATE model_builds SET out_of_date = 1; END;
CREATE TABLE budget_months (
    month TEXT PRIMARY KEY CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]')
);
CREATE TABLE budget_bills (
    id INTEGER PRIMARY KEY,
    month TEXT NOT NULL REFERENCES budget_months(month) ON DELETE CASCADE,
    name TEXT NOT NULL,                                -- trimmed, 1..=100 chars
    bill_type TEXT NOT NULL CHECK (bill_type IN ('need', 'want')),
    owner TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL
);
CREATE INDEX budget_bills_month ON budget_bills(month);
CREATE INDEX budget_bills_category ON budget_bills(category_id);
