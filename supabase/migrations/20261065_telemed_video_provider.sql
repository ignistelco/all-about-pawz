-- 20261065 — §2.4.1 THE VIDEO PROVIDER PLUG: tenant video settings
-- (telemed_video_settings) + the session video record columns on
-- consultation_sessions.
--
-- RECORD ONLY (Sunny's ruling, refined 2026-10-14): schema applies
-- directly in Supabase; this file is the branch record of the DDL that
-- was executed live via the Management API under this number.
--
-- SUNNY'S RULING (2026-10-14 ~18:23 CDT, verbatim): "you still haven't
-- given us a way to plug in a Google meet key so that the
-- telemedicine has an actual portal. Or Zoom key for video
-- conferences." §2.4.1 video stops being "provider pending": the
-- provider is ADMIN-CONFIGURED — the platform ships the plug (a
-- per-tenant settings record + face, the franchise_email_settings /
-- Twilio-credentials pattern), the admin plugs in whichever
-- provider's credentials they choose, and sessions get real video
-- doors from it. No key is entered by anyone but the admin, in the
-- shipped face; credential values are write-only (never returned by
-- any read, never logged, never in an audit payload).
--
-- EVIDENCE (live information_schema / pg_constraint / pg_class
-- reads, 2026-10-14, firsthand — the CODIFY RULE: his text is the
-- ruling):
--   * public.consultation_sessions (36 cols): status CHECK
--     (booked | in_progress | completed | cancelled | no_show |
--     failed — verified verbatim from pg_constraint); its only
--     video-shaped columns are another provider's
--     legacy pair (daily_room_url / daily_room_name) + stream_
--     channel_id — no provider / meeting / join record exists for
--     the Meet/Zoom plug. consent_recording + consent_at ride the
--     row (§10.3's writer is consent.ts) — the video door READS
--     them; consent is not rebuilt here.
--   * Credential precedents: public.franchise_email_settings is a
--     dedicated per-tenant credential table whose API returns only
--     configured + a last-4 mask (the write-only idiom this build
--     mirrors). public.policy_settings carries single TEXT values
--     (deposits / refunds / payout_delay scopes) — it cannot
--     honestly carry two providers' structured credential sets, so
--     the plug gets its own tenant-scoped table in the email
--     precedent's shape. Per-tenant per the franchise principle:
--     configuration is never global-from-first-tenant.
--   * §2.4.2 Consultation Events: NO consultation-events store
--     exists in any schema (the events tables are commerce / crm /
--     seller / support). Consultation events ride
--     telemed_audit_log (§20.4's two-store trail); this build
--     registers video.meeting_recorded there.
--
-- THE CREDENTIAL DESIGN (each provider's actual minting shape — no
-- invented unified "key"):
--   * Zoom mints meetings server-side via Server-to-Server OAuth:
--     zoom_account_id + zoom_client_id + zoom_client_secret →
--     POST zoom.us/oauth/token (grant_type=account_credentials) →
--     access token → POST api.zoom.us/v2/users/me/meetings →
--     { id, join_url, start_url }.
--   * Google Meet mints spaces via the Meet REST API on an OAuth
--     client set: google_client_id + google_client_secret +
--     google_refresh_token → POST oauth2.googleapis.com/token
--     (grant_type=refresh_token) → access token →
--     POST meet.googleapis.com/v2/spaces → { name, meetingUri }.
--
-- telemed_video_settings: ONE row per tenant (UNIQUE tenant_id);
-- both providers' sets may be stored; `provider` names the active
-- one; is_enabled is the plug's switch. RLS enabled, zero policies
-- (the telemed store discipline — the app reads via the owner-role
-- pool). The session columns record the minted meeting's facts:
-- video_provider + video_meeting_id + video_join_url (the
-- participant link both parties use) + video_host_url (Zoom's
-- host-only start_url; NULL for Meet, which has one link) +
-- video_recorded_at.

CREATE TABLE public.telemed_video_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id),
  provider text CHECK (provider IN ('zoom','google_meet')),
  is_enabled boolean NOT NULL DEFAULT false,
  zoom_account_id text,
  zoom_client_id text,
  zoom_client_secret text,
  google_client_id text,
  google_client_secret text,
  google_refresh_token text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.telemed_video_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.consultation_sessions
  ADD COLUMN video_provider text CHECK (video_provider IN ('zoom','google_meet')),
  ADD COLUMN video_meeting_id text,
  ADD COLUMN video_join_url text,
  ADD COLUMN video_host_url text,
  ADD COLUMN video_recorded_at timestamptz;
