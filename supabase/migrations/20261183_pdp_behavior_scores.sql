-- 20261183 — PDP behaviour rollup (pdp_behavior_scores).
--
-- ROOT CAUSE 1b: the PDP's behaviorScores ran an uncached 60-day
-- analytics_events scan (jsonb array expansion + a session self-join)
-- inside every cold PDP render (the global trending/best half was
-- cached 10min as an interim step in 4509b8c3; the coViewed/coBought
-- pair self-join still ran raw per PDP). The PDP now reads this
-- table instead — one small indexed read — and never touches the
-- raw scan.
--
-- RECORD ONLY — the live table is created + filled by the
-- server-side runner (/api/cron/pdp-behavior-rollup, lib/shop/
-- pdp-behavior-rollup.ts) while the Supabase Management API SQL
-- endpoint is in 544 outage; this file records the DDL + the fill
-- shape so the table can be re-created from the repo alone.
-- Posture mirrors shop_grid_cards (20261181): PK (kind, item, peer)
-- with peer = '' for item-level rows (trending/best), RLS enabled
-- (zero policies — the app reaches it through the owner-role pool),
-- B-Tree on (item, kind) for the PDP's read.
--
-- REFRESH (idempotent, re-runnable): the runner fills a staging
-- table and swaps it in one transaction (TRUNCATE + INSERT...SELECT),
-- so readers never see a partial fill. Pair rows are capped at the
-- top 50 peers per item (the PDP renders at most 6 per rail from a
-- ≤60-item pool); item-level rows are uncapped.

CREATE TABLE IF NOT EXISTS public.pdp_behavior_scores (
  kind text NOT NULL,
  item text NOT NULL,
  peer text NOT NULL DEFAULT '',
  score numeric NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, item, peer)
);
CREATE INDEX IF NOT EXISTS pdp_behavior_scores_item_idx
  ON public.pdp_behavior_scores (item, kind);
ALTER TABLE public.pdp_behavior_scores ENABLE ROW LEVEL SECURITY;

-- REFRESH — the runner's fill, recorded here (same CTE the PDP used
-- to run raw, plus the per-item pair cap):
-- WITH ev AS (
--   SELECT e.event_name, e.session_id, e.created_at, it->>'item_id' AS item
--   FROM analytics_events e, jsonb_array_elements(CASE WHEN jsonb_typeof(e.event_data->'items') = 'array' THEN e.event_data->'items' ELSE '[]'::jsonb END) it
--   WHERE e.created_at > now() - interval '60 days'
--     AND e.event_name IN ('view_item','add_to_cart','purchase') AND it->>'item_id' IS NOT NULL
-- ),
-- item_scores AS (
--   SELECT 'trending', item, '', count(*) FROM ev
--     WHERE event_name IN ('view_item','add_to_cart') AND created_at > now() - interval '14 days' GROUP BY item
--   UNION ALL
--   SELECT 'best', item, '', sum(CASE event_name WHEN 'purchase' THEN 5 WHEN 'add_to_cart' THEN 2 ELSE 0 END) FROM ev GROUP BY item
-- ),
-- pair_scores AS (
--   SELECT 'coViewed', a.item, b.item, count(DISTINCT b.session_id) FROM ev a JOIN ev b ON a.session_id = b.session_id AND a.session_id <> ''
--     WHERE a.item <> b.item AND a.event_name = 'view_item' AND b.event_name = 'view_item' GROUP BY a.item, b.item
--   UNION ALL
--   SELECT 'coBought', a.item, b.item, count(DISTINCT b.session_id) FROM ev a JOIN ev b ON a.session_id = b.session_id AND a.session_id <> ''
--     WHERE a.item <> b.item AND a.event_name IN ('add_to_cart','purchase') AND b.event_name IN ('add_to_cart','purchase') GROUP BY a.item, b.item
-- ),
-- ranked_pairs AS (
--   SELECT kind, item, peer, score, ROW_NUMBER() OVER (PARTITION BY kind, item ORDER BY score DESC) AS rn FROM pair_scores
-- )
-- SELECT kind, item, peer, score FROM item_scores
-- UNION ALL SELECT kind, item, peer, score FROM ranked_pairs WHERE rn <= 50;
--
-- PDP READ (lib/shop/pdp-behavior-rollup.ts readBehaviorScores):
-- SELECT kind, item, peer, score FROM public.pdp_behavior_scores
--   WHERE (peer = '' AND kind IN ('trending', 'best'))
--      OR (item = $1 AND kind IN ('coViewed', 'coBought'));
