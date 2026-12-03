CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS members (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT,
  title         TEXT NOT NULL,            -- the team role ("Backend Engineer"), not a permission
  role          TEXT NOT NULL CHECK (role IN ('admin','member')),
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shifts (
  id         SERIAL PRIMARY KEY,
  member_id  INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date   DATE NOT NULL,
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  EXCLUDE USING gist (member_id WITH =, daterange(start_date, end_date, '[]') WITH &&)
);

-- "Who covers day X" (today card, gaps, seed): queries use daterange(...) @> X so this index applies
CREATE INDEX IF NOT EXISTS shifts_range_idx ON shifts USING gist (daterange(start_date, end_date, '[]'));
