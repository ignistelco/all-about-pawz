-- 20261068 — §2.4 THE CONSULT ENCOUNTER LEG: in-visit chat +
-- document upload enabled for Zoom consults, and the meeting's
-- chat transcript + attendance recorded onto the consult record.
--
-- RECORD ONLY (Sunny's ruling, refined 2026-10-14): schema applies
-- directly in Supabase; this file is the branch record of the DDL
-- that was executed live via the Management API under this number.
-- (The API's transport retried the payload; the first execution
-- landed and the retry surfaced 42P07 — verified by catalog reads.)
--
-- WHY (Sunny's correction, 2026-10-14 ~19:10 CDT): "We then enable
-- chat. Where they can upload documents. That's critical… you're
-- not thinking like a healthcare [platform]. Traditional healthcare
-- telemedicine platform." In a healthcare consult the in-visit chat
-- and the document exchange through it ARE part of the encounter —
-- and the chat transcript belongs to the clinical record, in OUR
-- storage. Zoom is transport, never the record store (the boundary
-- Sunny drew the same hour for the file cabinet build).
--
-- EVIDENCE (live information_schema / pg_constraint reads,
-- 2026-10-14, firsthand; Zoom shapes from Zoom's published API
-- reference, developers.zoom.us, read the same day):
--   * public.consultation_sessions carries the consult's own
--     content as columns (soap_note_* + soap_finalized_at) — there
--     is NO transcript-shaped store in any schema (a name census
--     over soap/transcript/consult-note/clinical tables returned
--     zero rows). A meeting chat transcript is a distinct artifact
--     (provider file id, fetch stamp, message/character counts);
--     it gets its own store, one row per consult.
--   * Zoom's create-meeting settings object carries NO chat or
--     file-transfer switch: its only chat-shaped field is
--     continuous_meeting_chat (a Team Chat channel for scheduled /
--     recurring meetings), wired ON in video.ts by this build.
--     Chat availability, private chat, chat auto-saving and
--     in-meeting file transfer live in the in_meeting settings
--     object (chat / private_chat / auto_saving_chat /
--     file_transfer), served by GET/PATCH /users/{userId}/settings
--     — host-level, API-reachable (video-encounter.ts carries the
--     builders + the production seam), and lockable at the ACCOUNT
--     level, where only the account admin's own settings page can
--     move them (named for Sunny in the build report).
--   * A cloud-recorded meeting's chat is a recording file:
--     GET /meetings/{meetingId}/recordings returns recording_files
--     whose file_type 'CHAT' (recording_type 'chat_file') is the
--     in-meeting chat TXT + its download_url. The transcript leg
--     exists only because §10.3's recorded consent already drives
--     auto_recording='cloud' in the mint descriptor.
--   * Attendance: GET /past_meetings/{meetingId}/participants
--     returns who joined, join/leave times and per-participant
--     duration — the facts this build's participants store holds.
--
-- DISCIPLINE carried from 20261065/66, unchanged: the transcript
-- TEXT is clinical content — it lives only on the consult record
-- (this store); the audit trail carries IDs + counts, never text,
-- and a recording download URL (a bearer credential) is never
-- written anywhere. RLS enabled, zero policies on both new stores
-- (the telemed discipline; the app reaches them through the
-- owner-role pool). Participants carry NO unique constraint —
-- Zoom's participant 'id' can be an empty string — the record
-- act converges by replacing the session's set in one act.

CREATE TABLE public.consultation_chat_transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  consultation_session_id uuid NOT NULL REFERENCES public.consultation_sessions(id),
  provider text NOT NULL CHECK (provider IN ('zoom')),
  source text NOT NULL CHECK (source IN ('zoom_recording_chat_file')),
  provider_file_id text,
  transcript_text text NOT NULL CHECK (btrim(transcript_text) <> ''),
  message_count integer,
  character_count integer NOT NULL CHECK (character_count >= 0),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, consultation_session_id)
);
ALTER TABLE public.consultation_chat_transcripts ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.consultation_video_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  consultation_session_id uuid NOT NULL REFERENCES public.consultation_sessions(id),
  provider text NOT NULL CHECK (provider IN ('zoom')),
  provider_participant_id text,
  provider_user_id text,
  display_name text,
  email text,
  join_time timestamptz,
  leave_time timestamptz,
  duration_seconds integer,
  status text,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.consultation_video_participants ENABLE ROW LEVEL SECURITY;
CREATE INDEX consultation_video_participants_session_idx
  ON public.consultation_video_participants (tenant_id, consultation_session_id);

ALTER TABLE public.consultation_sessions
  ADD COLUMN video_attendance_recorded_at timestamptz;
