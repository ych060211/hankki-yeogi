BEGIN;

CREATE TABLE IF NOT EXISTS restaurant_partnerships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES operator_restaurants(id) ON DELETE CASCADE,
  organization_name text NOT NULL,
  benefit text NOT NULL,
  eligibility_conditions text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);

CREATE INDEX IF NOT EXISTS restaurant_partnerships_restaurant_dates
  ON restaurant_partnerships (restaurant_id, starts_on, ends_on);

COMMIT;
