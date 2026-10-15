-- 20261066 — §2.4.2 THE VIDEO EVENTS LEG: Zoom event subscriptions
-- (webhooks) for the §2.4.1 video provider plug — the webhook secret
-- token on telemed_video_settings, the meeting started/ended stamps
-- on consultation_sessions, and the 'zoom_webhook' actor on
-- telemed_audit_log.
--
-- RECORD ONLY (Sunny's ruling, refined 2026-10-14): schema applies
-- directly in Supabase; this file is the branch record of the DDL
-- that was executed live via the Management API under this number.
--
-- WHY (Sunny, live in the Zoom console 2026-10-14 ~19:04 CDT,
-- creating the tenant's Server-to-Server OAuth app): the app's Event
-- Subscriptions feature is how Zoom reports meeting events back to
-- the platform. Zoom validates the subscription endpoint URL by
-- challenge-response (it posts an endpoint.url_validation event
-- carrying a plainToken; the endpoint must answer its HMAC-SHA256
-- digest) and signs every event delivery with the subscription's
-- Secret Token. §2.4.2 (consultation events) was census-closed by
-- the §2.4.1 build as "events ride telemed_audit_log" — this leg
-- builds the real inbound source those events arrive through:
-- POST /api/telemed/video/events.
--
-- EVIDENCE (live information_schema / pg_constraint reads,
-- 2026-10-14, firsthand):
--   * public.telemed_video_settings (20261065): the three Zoom
--     credentials are the minting set (account_id + client_id +
--     client_secret). The webhook Secret Token is a FOURTH,
--     distinct Zoom credential — issued per event subscription in
--     the Zoom app console, not part of the OAuth set — and no
--     column carried it.
--   * public.consultation_sessions carries the plug's video record
--     (video_provider / video_meeting_id / video_join_url /
--     video_host_url / video_recorded_at) but no stamp for when the
--     meeting actually started or ended; meeting.started /
--     meeting.ended need a home on the row they describe.
--   * public.telemed_audit_log actor_type CHECK is
--     ('pet_owner','vet','pharmacy','admin','system'). A Zoom event
--     delivery is none of those actors; the HIPAA-standard trail
--     tags it honestly as 'zoom_webhook' rather than letting it
--     masquerade as 'system'.
--
-- DISCIPLINE carried from 20261065, unchanged: the token is a
-- credential — write-only in the admin face (GET returns configured
-- + last-4 mask only, blank-keeps on save, cleared with the row),
-- never logged, never in an audit payload (the settings audit names
-- the field only). The endpoint refuses honestly when no tenant has
-- plugged a token (503, the B14 inbound precedent), refuses forged
-- deliveries (403), and records an event ONLY on the session whose
-- recorded video_meeting_id it names, in the tenant whose token
-- verified the delivery — events never cross tenants. A recording's
-- download/play URL is a bearer credential and never enters the
-- trail; recording.completed records the fact only.

ALTER TABLE public.telemed_video_settings
  ADD COLUMN zoom_webhook_secret_token text;

ALTER TABLE public.consultation_sessions
  ADD COLUMN video_started_at timestamptz,
  ADD COLUMN video_ended_at timestamptz;

ALTER TABLE public.telemed_audit_log
  DROP CONSTRAINT telemed_audit_log_actor_type_check;
ALTER TABLE public.telemed_audit_log
  ADD CONSTRAINT telemed_audit_log_actor_type_check
  CHECK (actor_type IN ('pet_owner','vet','pharmacy','admin','system','zoom_webhook'));
