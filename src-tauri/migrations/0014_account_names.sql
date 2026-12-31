-- Account names are unique and owners share one spelling (#418), both ignoring ASCII case.
-- A repeated name gets the next free number. The base is cut to 94 characters so the result stays within 100.
WITH RECURSIVE
  numbers (n) AS (
    SELECT 2 UNION ALL SELECT n + 1 FROM numbers WHERE n <= 2 * (SELECT COUNT(*) FROM accounts)
  ),
  copies AS (
    SELECT id, rtrim(substr(name, 1, 94)) AS base
    FROM (SELECT id, name, ROW_NUMBER() OVER (PARTITION BY name COLLATE NOCASE ORDER BY id) AS place FROM accounts)
    WHERE place > 1
  ),
  ranked AS (
    SELECT id, base, ROW_NUMBER() OVER (PARTITION BY base COLLATE NOCASE ORDER BY id) AS place FROM copies
  ),
  free AS (
    SELECT b.base, n, ROW_NUMBER() OVER (PARTITION BY b.base ORDER BY n) AS place
    FROM (SELECT DISTINCT lower(base) AS base FROM copies) AS b
    CROSS JOIN numbers
    WHERE NOT EXISTS (SELECT 1 FROM accounts AS a WHERE a.name = b.base || ' (' || n || ')' COLLATE NOCASE)
  ),
  renamed AS (
    SELECT ranked.id, ranked.base || ' (' || free.n || ')' AS name
    FROM ranked
    JOIN free ON free.base = lower(ranked.base) AND free.place = ranked.place
  )
UPDATE accounts SET name = renamed.name FROM renamed WHERE renamed.id = accounts.id;

UPDATE accounts SET owner = (
  SELECT oldest.owner FROM accounts AS oldest WHERE oldest.owner = accounts.owner COLLATE NOCASE ORDER BY oldest.id LIMIT 1
);

CREATE UNIQUE INDEX accounts_name ON accounts (name COLLATE NOCASE);
