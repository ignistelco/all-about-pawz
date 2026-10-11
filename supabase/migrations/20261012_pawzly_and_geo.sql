-- Pawzly chat persistence + geo zip cache. Accessed only through server routes
-- (service connection); RLS is enabled with no public policies so the anon
-- key cannot read any of it.

CREATE TABLE IF NOT EXISTS pawzly_chat_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  auth_user_id  text NOT NULL,
  email         text,
  title         text,
  last_urgency  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pawzly_chat_sessions_user_idx ON pawzly_chat_sessions (auth_user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS pawzly_chat_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES pawzly_chat_sessions(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('user','assistant')),
  content     text NOT NULL,
  urgency     text,
  red_flags   jsonb,
  products    jsonb,
  triage_id   uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pawzly_chat_messages_session_idx ON pawzly_chat_messages (session_id, created_at);

CREATE OR REPLACE FUNCTION pawzly_bump_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE pawzly_chat_sessions
     SET updated_at = now(),
         last_urgency = COALESCE(NEW.urgency, last_urgency)
   WHERE id = NEW.session_id;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pawzly_bump_session_trg ON pawzly_chat_messages;
CREATE TRIGGER pawzly_bump_session_trg AFTER INSERT ON pawzly_chat_messages
  FOR EACH ROW EXECUTE FUNCTION pawzly_bump_session();

ALTER TABLE pawzly_chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pawzly_chat_messages ENABLE ROW LEVEL SECURITY;

-- Reverse-geocode cache: rounded coordinates -> zip. Never stores raw lat/lng
-- precision, IPs, or any user identifier.
CREATE TABLE IF NOT EXISTS geo_zip_cache (
  cell_key    text PRIMARY KEY,
  zip         text NOT NULL,
  expires_at  timestamptz NOT NULL
);
ALTER TABLE geo_zip_cache ENABLE ROW LEVEL SECURITY;
