BEGIN;

CREATE TABLE IF NOT EXISTS consumer_favorites (
  consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE CASCADE,
  restaurant_id uuid NOT NULL REFERENCES operator_restaurants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer_id, restaurant_id)
);

CREATE INDEX IF NOT EXISTS consumer_favorites_restaurant ON consumer_favorites (restaurant_id);

COMMIT;
