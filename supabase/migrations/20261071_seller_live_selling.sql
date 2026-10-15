-- 20261071 · Seller LIVE SELLING (Mux) — the live promotion layer over
-- the static marketplace (Sunny, 2026-10-14 ~19:35 CDT: "live selling
-- from the seller page. its hybrid — static marketplace that can
-- promote live like tiktok shop").
--
-- RECORD ONLY — this file is kept on the branch as the record of the
-- DDL. The schema itself was applied DIRECTLY against the live
-- Supabase database (Management API) on 2026-10-14, per Sunny's
-- ruling: schema lives in Supabase; migration files never push schema
-- live.
--
-- Why these stores exist: the census found NO live/stream store for
-- selling anywhere in the schema (the only live_* family is
-- lms.live_sessions — the classroom's, Zoom's domain, not reused).
-- The hybrid model needs exactly two records:
--   * seller_live_streams — one seller live: its Mux seats (live
--     stream id, public playback id, recording asset for the replay)
--     and its lifecycle (provisioning → idle → active → ended, the
--     stamps riding Mux's webhook states). The stream_key column is a
--     CREDENTIAL: it is read by exactly one owner-only ingest read
--     and never serialized anywhere else.
--   * seller_live_promotions — which of the seller's OWN
--     seller_listings are promoted in the live, in order. Eligibility
--     (approved + non-suppressed + not opt-out-blocked) is enforced
--     at the write in the application layer, on the storefront
--     loader's own predicates.
-- RLS ENABLED with zero policies on both (the telemed/seller house
-- discipline: the app reaches them through the owner-role pool).

CREATE TABLE public.seller_live_streams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  title text NOT NULL CHECK (btrim(title) <> ''),
  status text NOT NULL DEFAULT 'provisioning'
    CHECK (status IN ('provisioning', 'idle', 'active', 'ended')),
  mux_live_stream_id text UNIQUE,
  mux_playback_id text,
  stream_key text,
  recording_asset_id text,
  recording_playback_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  provisioned_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  replay_ready_at timestamptz,
  last_event_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_live_streams_tenant_seller_idx
  ON public.seller_live_streams (tenant_id, seller_id, created_at DESC);
CREATE INDEX seller_live_streams_tenant_status_idx
  ON public.seller_live_streams (tenant_id, status);
ALTER TABLE public.seller_live_streams ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.seller_live_promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  live_stream_id uuid NOT NULL
    REFERENCES public.seller_live_streams(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES public.seller_listings(id),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (live_stream_id, listing_id)
);
CREATE INDEX seller_live_promotions_stream_idx
  ON public.seller_live_promotions (live_stream_id, sort_order);
ALTER TABLE public.seller_live_promotions ENABLE ROW LEVEL SECURITY;
