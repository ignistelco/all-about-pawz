-- 20261180 — per-seller live video provider (owner ruling 2026-10-24):
-- LiveKit stays as an OPTION, not the only path. The seller picks, for
-- her own lives, one of: livekit (the platform's LiveKit rooms),
-- webrtc (standard browser WebRTC, no SFU), bitmovin (the Bitmovin
-- player over a seller-supplied HLS/DASH stream URL). The choice lives
-- in ONE row per seller — seller_live_settings — and the discovery
-- feed + watch page read it at render time (LEFT JOIN, falling back
-- to 'livekit' when no settings row exists, so every seller who never
-- picks keeps the shipped LiveKit path exactly). No per-live provider
-- column: a seller's choice governs her lives, and changing it flips
-- every live she runs — there is no second provider record to drift.
--
-- RECORD ONLY — applied directly against the live Supabase database
-- via the Management API SQL endpoint, per the house migration rule;
-- verified in the LIVE catalog, never from this file alone.
-- Posture: FK to sellers (ON DELETE CASCADE), RLS enabled (zero
-- policies — the app reaches it through the owner-role pool, the
-- house discipline), B-Tree index on tenant_id; seller_id is the PK
-- so the FK column is already index-covered.

CREATE TABLE IF NOT EXISTS public.seller_live_settings (
  seller_id uuid PRIMARY KEY REFERENCES public.sellers(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL,
  video_provider text NOT NULL DEFAULT 'livekit'
    CHECK (video_provider IN ('livekit', 'webrtc', 'bitmovin')),
  stream_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_live_settings_tenant_idx
  ON public.seller_live_settings (tenant_id);
ALTER TABLE public.seller_live_settings ENABLE ROW LEVEL SECURITY;
