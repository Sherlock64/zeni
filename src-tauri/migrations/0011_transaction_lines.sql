CREATE TABLE transaction_lines (
    id INTEGER PRIMARY KEY,
    raw_transaction_id INTEGER NOT NULL REFERENCES raw_transactions(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    amount_cents INTEGER NOT NULL,
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    UNIQUE (raw_transaction_id, position)
);
CREATE INDEX transaction_lines_category ON transaction_lines(category_id);
