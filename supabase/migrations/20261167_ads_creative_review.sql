-- ============================================================================
-- 20261167 — Ads v2: creative review gate (W9).
--
-- Record only (coordinator applies live, AFTER 20261165_ads_v2_subsystem).
--
-- v2 shipped creatives with status IN ('active','paused','archived') and
-- a default of 'active': any advertiser-submitted creative could serve
-- the moment its campaign activated, with no review act anywhere in the
-- system. The W9 operations console needs a real approval gate, and the
-- serving contract already provides it — serve (and preflight) only
-- ever read status = 'active'. This record adds the two review states
-- and makes 'pending_review' the birth state of every new creative:
--
--   pending_review -> active    (admin approval in the W9 console)
--   pending_review -> rejected  (admin rejection in the W9 console)
--   active/paused/archived      (unchanged lifecycle thereafter)
--
-- Existing rows are untouched (the house port and any already-created
-- creatives keep the status they were written with; the house port
-- inserts 'active' explicitly, so house inventory is never gated).
-- ============================================================================

ALTER TABLE public.ad_creatives
    DROP CONSTRAINT ad_creatives_status_chk;

ALTER TABLE public.ad_creatives
    ADD CONSTRAINT ad_creatives_status_chk
    CHECK (status IN ('pending_review', 'active', 'paused', 'archived',
                      'rejected'));

ALTER TABLE public.ad_creatives
    ALTER COLUMN status SET DEFAULT 'pending_review';
