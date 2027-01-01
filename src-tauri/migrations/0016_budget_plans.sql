CREATE TABLE budget_plans (
    month TEXT NOT NULL REFERENCES budget_months(month) ON DELETE CASCADE,
    owner TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('savings', 'income')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    PRIMARY KEY (month, owner, kind)
);
