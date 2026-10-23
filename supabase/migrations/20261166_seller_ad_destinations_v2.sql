-- 20261166 — seller_ad_destinations: destinations for Ads v2 campaigns
-- (Ads finish step 4; RECORD ONLY — schema applies directly to live
-- Supabase on the owner's approval, with the 20261165 batch.)
--
-- The defect: seller_ad_destinations.campaign_id is uuid NOT NULL
-- referencing the seller-door mini-system's seller_ad_campaigns.
-- Since the Ads v2 rebuild, the seller door's campaigns ARE v2
-- ad_campaigns rows (bigint ids, owned by the seller's
-- ad_advertisers row) — /api/seller/advertising/campaigns returns
-- those ids, so a destination for any current seller campaign
-- cannot be stored: the uuid column rejects the bigint id. The SEM
-- journey (create campaign -> set its destination) is broken for
-- every new campaign until this lands.
--
-- The fix is additive and split, exactly like the lead repoint
-- (20261168): a NEW nullable bigint column carries v2 references;
-- the legacy uuid column stays and becomes nullable so historical
-- rows keep pointing at seller_ad_campaigns, which still exists
-- and still owns those campaigns. There is NO defensible automatic
-- mapping from a legacy seller_ad_campaigns row to a v2
-- ad_campaigns row: the v2 seller-door step created fresh draft
-- campaigns and recorded no correspondence between the two id
-- spaces, and inventing one (by name, by date) would silently
-- re-attribute a seller's stored destinations to campaigns they
-- never chose. Existing rows therefore stay legacy references,
-- are read and labeled as legacy by the API, and the counts are:
--   mapped automatically: 0 (by design — no mapping exists)
--   legacy-resolvable:    every existing row (campaign_id ->
--                         seller_ad_campaigns, unchanged)
--   v2:                   rows written after this migration via
--                         campaign_v2_id.
-- The destinations API is defensive until this applies: it checks
-- for the column's existence and serves the legacy leg alone when
-- it is absent.

ALTER TABLE public.seller_ad_destinations
    ADD COLUMN IF NOT EXISTS campaign_v2_id BIGINT
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE;

ALTER TABLE public.seller_ad_destinations
    ALTER COLUMN campaign_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS seller_ad_destinations_campaign_v2_idx
    ON public.seller_ad_destinations (campaign_v2_id)
    WHERE campaign_v2_id IS NOT NULL;
