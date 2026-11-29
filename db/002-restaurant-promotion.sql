BEGIN;

ALTER TABLE operator_restaurants
  ADD COLUMN IF NOT EXISTS atmosphere text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS price_range text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS promotion text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS operator_promotion_usage (
  operator_id uuid PRIMARY KEY REFERENCES operator_accounts(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  requests integer NOT NULL CHECK (requests BETWEEN 1 AND 10)
);

COMMIT;
