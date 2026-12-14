CREATE TABLE attachments (
    id INTEGER PRIMARY KEY,
    raw_transaction_id INTEGER NOT NULL REFERENCES raw_transactions(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'pdf')),
    extension TEXT NOT NULL,
    size_bytes INTEGER NOT NULL
);
CREATE INDEX attachments_transaction ON attachments(raw_transaction_id);
