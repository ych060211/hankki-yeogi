BEGIN;

CREATE TABLE IF NOT EXISTS operator_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL
);

CREATE TABLE IF NOT EXISTS operator_sessions (
  token_hash text PRIMARY KEY,
  operator_id uuid NOT NULL REFERENCES operator_accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS operator_sessions_expiry ON operator_sessions (expires_at);

CREATE TABLE IF NOT EXISTS operator_login_attempts (
  email_hash text PRIMARY KEY,
  attempts integer NOT NULL,
  window_started_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS operator_restaurants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operator_accounts(id) ON DELETE CASCADE,
  name text NOT NULL,
  address text NOT NULL,
  category text NOT NULL CHECK (category IN ('한식', '중식', '일식', '양식', '분식', '카페·디저트')),
  menu text NOT NULL,
  price integer NOT NULL CHECK (price BETWEEN 0 AND 10000000),
  hours text NOT NULL,
  closed_days text NOT NULL,
  features text NOT NULL,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS operator_restaurants_owner ON operator_restaurants (operator_id, created_at DESC);

COMMIT;
