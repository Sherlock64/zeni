CREATE TABLE transfer_links (
    id INTEGER PRIMARY KEY,
    outflow_id INTEGER NOT NULL REFERENCES raw_transactions(id) ON DELETE CASCADE,
    inflow_id INTEGER NOT NULL REFERENCES raw_transactions(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('suggested', 'linked', 'unlinked', 'dismissed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (outflow_id, inflow_id),
    CHECK (outflow_id <> inflow_id)
);
CREATE INDEX transfer_links_inflow ON transfer_links(inflow_id);
CREATE UNIQUE INDEX transfer_links_one_linked_outflow ON transfer_links(outflow_id) WHERE status = 'linked';
CREATE UNIQUE INDEX transfer_links_one_linked_inflow ON transfer_links(inflow_id) WHERE status = 'linked';
ALTER TABLE categories ADD COLUMN built_in INTEGER NOT NULL DEFAULT 0 CHECK (built_in IN (0, 1));
CREATE UNIQUE INDEX categories_one_built_in ON categories(built_in) WHERE built_in = 1;
UPDATE categories SET name = 'Account transfer (' || id || ')' WHERE name = 'Account transfer';
INSERT INTO categories (name, description, kind, sort_order, built_in)
SELECT 'Account transfer', 'Money moved between two of your own accounts', 'transfer',
       COALESCE(MAX(sort_order), 0) + 1, 1
FROM categories;
DROP VIEW effective_categories;
CREATE VIEW effective_categories AS
SELECT r.id AS raw_transaction_id,
       n.name AS nickname,
       CASE WHEN COALESCE(lo.inflow_id, li.outflow_id) IS NOT NULL
            THEN (SELECT id FROM categories WHERE built_in = 1)
            ELSE COALESCE(t.user_category_id, n.default_category_id, t.model_category_id) END AS category_id,
       CASE WHEN COALESCE(lo.inflow_id, li.outflow_id) IS NOT NULL THEN 'transfer'
            WHEN t.user_category_id IS NOT NULL THEN 'user'
            WHEN n.default_category_id IS NOT NULL THEN 'nickname'
            WHEN t.model_category_id IS NOT NULL THEN 'model' END AS set_by,
       CASE WHEN COALESCE(lo.inflow_id, li.outflow_id) IS NOT NULL
              OR t.user_category_id IS NOT NULL OR n.default_category_id IS NOT NULL THEN 1
            WHEN t.model_category_id IS NOT NULL THEN t.model_reviewed ELSE 0 END AS reviewed,
       CASE WHEN COALESCE(lo.inflow_id, li.outflow_id) IS NULL
              AND t.user_category_id IS NULL AND n.default_category_id IS NULL THEN t.model_build_id END AS model_build_id,
       t.note,
       COALESCE(lo.inflow_id, li.outflow_id) AS linked_with
FROM raw_transactions r
LEFT JOIN transaction_categories t ON t.raw_transaction_id = r.id
LEFT JOIN nickname_matches m ON m.raw_transaction_id = r.id
LEFT JOIN nickname_rules nr ON nr.id = m.rule_id
LEFT JOIN nicknames n ON n.id = nr.nickname_id AND n.enabled = 1
LEFT JOIN transfer_links lo ON lo.outflow_id = r.id AND lo.status = 'linked'
LEFT JOIN transfer_links li ON li.inflow_id = r.id AND li.status = 'linked';
