-- Account type (#292). The existing account becomes checking. A blank owner is stored as '' (no owner).
ALTER TABLE accounts ADD COLUMN kind TEXT NOT NULL DEFAULT 'checking' CHECK (kind IN ('checking', 'savings'));
