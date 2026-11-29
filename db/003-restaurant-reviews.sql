BEGIN;

CREATE TABLE IF NOT EXISTS consumer_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 2 AND 30),
  password_hash text NOT NULL
);

CREATE TABLE IF NOT EXISTS consumer_sessions (
  token_hash text PRIMARY KEY,
  consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS consumer_sessions_expiry ON consumer_sessions (expires_at);

CREATE TABLE IF NOT EXISTS restaurant_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES operator_restaurants(id) ON DELETE CASCADE,
  consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, consumer_id)
);

CREATE INDEX IF NOT EXISTS restaurant_reviews_recent ON restaurant_reviews (restaurant_id, created_at DESC);

COMMIT;
