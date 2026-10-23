-- 20261064: Learn depth stores (Customer Portal §6.16 batch).
-- learner_notes.is_favorite (§6.16.6.2.2 — a favorite toggle distinct
-- from pin); content_library_items.cover_image_url (§6.16.7.2.1 book
-- covers); lms.book_ratings (§6.16.7.3.4 average rating — learner
-- ratings of library books); lms.reading_goals (§6.16.7.4.x reading
-- goals + §6.16.8.4.4 goal banner); lms.xapi_statements (§6.16.12.10
-- xAPI statement store — lesson/quiz events recorded as statements).
-- Applied live via the Supabase Management API on 2026-10-23; this
-- file is the record.
ALTER TABLE lms.learner_notes ADD COLUMN IF NOT EXISTS is_favorite boolean NOT NULL DEFAULT false;
ALTER TABLE lms.content_library_items ADD COLUMN IF NOT EXISTS cover_image_url text;

CREATE TABLE IF NOT EXISTS lms.book_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL,
  content_item_id uuid NOT NULL,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, content_item_id)
);

CREATE TABLE IF NOT EXISTS lms.reading_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL,
  period text NOT NULL DEFAULT 'month',
  target_books integer,
  target_minutes integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, period)
);

CREATE TABLE IF NOT EXISTS lms.xapi_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  verb text NOT NULL,
  object_type text NOT NULL,
  object_id text,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  statement jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS xapi_statements_actor_idx
  ON lms.xapi_statements (tenant_id, actor_user_id, created_at DESC);
