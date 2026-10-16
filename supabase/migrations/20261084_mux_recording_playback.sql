-- 20261084 — MUX RECORDING / PLAYBACK STORES.
--
-- Mux (owner-configured 2026-10-16, MUX_* env in Vercel) is the
-- recording/playback layer beside the Zoom live-room plug:
--
--   * clinical.consult_recordings — one row per consult recording
--     ingested into Mux. The Zoom download URL is a bearer credential
--     and is NEVER stored (the platform's standing discipline, see
--     video-events.ts): ingest happens at the recording.completed
--     event, the URL transits memory into the Mux create call, and
--     only the Mux identifiers land here.
--   * lms.mux_video_assets — one row per lesson video uploaded to Mux
--     (direct upload from the authoring surface). lesson_id/course_id
--     link the asset to its lesson once known; the upload row is
--     created first (its id rides as the Mux passthrough) and the
--     webhook completes the linkage of asset/playback ids.
--
-- POSTURE (copies the schemas' lockdown end state): RLS enabled on
-- both tables; NO grants to anon/authenticated (the app reaches both
-- schemas server-side, as with every clinical/lms table since
-- 20261077). Idempotent: safe to re-apply.

CREATE TABLE IF NOT EXISTS clinical.consult_recordings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  session_id uuid NOT NULL,
  source text NOT NULL DEFAULT 'zoom_recording_completed',
  mux_asset_id text,
  mux_playback_id text,
  status text NOT NULL DEFAULT 'preparing',
  duration_seconds numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS consult_recordings_session_idx
  ON clinical.consult_recordings (tenant_id, session_id);
CREATE UNIQUE INDEX IF NOT EXISTS consult_recordings_mux_asset_uq
  ON clinical.consult_recordings (mux_asset_id) WHERE mux_asset_id IS NOT NULL;

ALTER TABLE clinical.consult_recordings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS lms.mux_video_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  lesson_id uuid,
  course_id uuid,
  mux_upload_id text,
  mux_asset_id text,
  mux_playback_id text,
  status text NOT NULL DEFAULT 'waiting_upload',
  duration_seconds numeric,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mux_video_assets_lesson_idx
  ON lms.mux_video_assets (tenant_id, lesson_id);
CREATE UNIQUE INDEX IF NOT EXISTS mux_video_assets_upload_uq
  ON lms.mux_video_assets (mux_upload_id) WHERE mux_upload_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS mux_video_assets_asset_uq
  ON lms.mux_video_assets (mux_asset_id) WHERE mux_asset_id IS NOT NULL;

ALTER TABLE lms.mux_video_assets ENABLE ROW LEVEL SECURITY;
