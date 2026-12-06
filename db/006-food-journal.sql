BEGIN;

CREATE TABLE IF NOT EXISTS food_journal_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE CASCADE,
  operator_id uuid REFERENCES operator_accounts(id) ON DELETE CASCADE,
  restaurant_id uuid REFERENCES operator_restaurants(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 20000),
  category text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(consumer_id, operator_id) = 1),
  CHECK (
    (consumer_id IS NOT NULL AND category IN ('나의 한 끼', '동네 맛집 발견'))
    OR (operator_id IS NOT NULL AND category IN ('사장님의 이야기', '메뉴 이야기', '우리 가게 소식'))
  )
);

CREATE INDEX IF NOT EXISTS food_journal_posts_latest
  ON food_journal_posts (published_at DESC, id DESC)
  WHERE published_at IS NOT NULL AND restaurant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS food_journal_posts_category
  ON food_journal_posts (category, published_at DESC, id DESC)
  WHERE published_at IS NOT NULL AND restaurant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS food_journal_posts_restaurant
  ON food_journal_posts (restaurant_id, published_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS food_journal_posts_consumer
  ON food_journal_posts (consumer_id, created_at DESC, id DESC) WHERE consumer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS food_journal_posts_operator
  ON food_journal_posts (operator_id, created_at DESC, id DESC) WHERE operator_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS food_journal_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE CASCADE,
  operator_id uuid REFERENCES operator_accounts(id) ON DELETE CASCADE,
  post_id uuid REFERENCES food_journal_posts(id) ON DELETE SET NULL,
  cloudinary_asset_id text UNIQUE CHECK (btrim(cloudinary_asset_id) <> ''),
  cloudinary_public_id text NOT NULL UNIQUE CHECK (btrim(cloudinary_public_id) <> ''),
  delivery_type text NOT NULL DEFAULT 'authenticated' CHECK (delivery_type IN ('authenticated', 'upload')),
  validation_status text NOT NULL DEFAULT 'pending' CHECK (validation_status IN ('pending', 'verified', 'rejected')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'uploaded', 'publishing', 'consumed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (num_nonnulls(consumer_id, operator_id) = 1),
  CHECK (expires_at > created_at),
  CHECK (status = 'pending' OR cloudinary_asset_id IS NOT NULL),
  CHECK (status NOT IN ('publishing', 'consumed') OR validation_status = 'verified'),
  CHECK ((status = 'consumed') = (consumed_at IS NOT NULL)),
  CHECK (post_id IS NULL OR status = 'consumed'),
  CHECK (status NOT IN ('pending', 'uploaded') OR delivery_type = 'authenticated'),
  CHECK (status <> 'consumed' OR delivery_type = 'upload')
);

CREATE INDEX IF NOT EXISTS food_journal_uploads_expiry
  ON food_journal_uploads (expires_at, id) WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS food_journal_uploads_consumer ON food_journal_uploads (consumer_id);
CREATE INDEX IF NOT EXISTS food_journal_uploads_operator ON food_journal_uploads (operator_id);
CREATE INDEX IF NOT EXISTS food_journal_uploads_post ON food_journal_uploads (post_id);

CREATE TABLE IF NOT EXISTS food_journal_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES food_journal_posts(id) ON DELETE CASCADE,
  upload_id uuid UNIQUE REFERENCES food_journal_uploads(id) ON DELETE SET NULL,
  cloudinary_asset_id text NOT NULL UNIQUE CHECK (btrim(cloudinary_asset_id) <> ''),
  cloudinary_public_id text NOT NULL UNIQUE CHECK (btrim(cloudinary_public_id) <> ''),
  delivery_type text NOT NULL DEFAULT 'upload' CHECK (delivery_type = 'upload'),
  secure_url text NOT NULL CHECK (secure_url ~ '^https://[^/[:space:]]+/[^[:space:]]+$'),
  format text NOT NULL CHECK (format IN ('jpg', 'jpeg', 'png', 'webp')),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 3000000),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 1600),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 1600),
  alt_text text NOT NULL DEFAULT '' CHECK (char_length(alt_text) <= 250),
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, position) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE IF NOT EXISTS food_journal_storage_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cloudinary_asset_id text CHECK (btrim(cloudinary_asset_id) <> ''),
  cloudinary_public_id text NOT NULL CHECK (btrim(cloudinary_public_id) <> ''),
  upload_reservation_id uuid,
  delivery_type text NOT NULL CHECK (delivery_type IN ('authenticated', 'upload')),
  job_type text NOT NULL DEFAULT 'delete' CHECK (job_type = 'delete'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'running') = (lease_token IS NOT NULL)),
  CHECK ((status = 'running') = (lease_expires_at IS NOT NULL)),
  CHECK (cloudinary_asset_id IS NOT NULL OR upload_reservation_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS food_journal_storage_jobs_asset
  ON food_journal_storage_jobs (cloudinary_asset_id, job_type)
  WHERE cloudinary_asset_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS food_journal_storage_jobs_reservation
  ON food_journal_storage_jobs (upload_reservation_id, job_type)
  WHERE cloudinary_asset_id IS NULL;
CREATE INDEX IF NOT EXISTS food_journal_storage_jobs_due
  ON food_journal_storage_jobs (next_attempt_at, id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS food_journal_storage_jobs_expired_lease
  ON food_journal_storage_jobs (lease_expires_at, id) WHERE status = 'running';

CREATE OR REPLACE FUNCTION enqueue_food_journal_image_delete()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.food_journal_storage_jobs
    (cloudinary_asset_id, cloudinary_public_id, delivery_type, upload_reservation_id)
  VALUES (
    OLD.cloudinary_asset_id, OLD.cloudinary_public_id, OLD.delivery_type,
    CASE WHEN TG_TABLE_NAME = 'food_journal_uploads' THEN OLD.id END
  )
  ON CONFLICT DO NOTHING;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS food_journal_images_enqueue_delete ON food_journal_images;
CREATE TRIGGER food_journal_images_enqueue_delete
  AFTER DELETE ON food_journal_images FOR EACH ROW
  EXECUTE FUNCTION enqueue_food_journal_image_delete();

DROP TRIGGER IF EXISTS food_journal_uploads_enqueue_delete ON food_journal_uploads;
CREATE TRIGGER food_journal_uploads_enqueue_delete
  AFTER DELETE ON food_journal_uploads FOR EACH ROW
  WHEN (OLD.consumed_at IS NULL)
  EXECUTE FUNCTION enqueue_food_journal_image_delete();

COMMIT;
