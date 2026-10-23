-- 20261169 — retained ad features: v2 campaign/creative references
-- (Ads finish, retained-features sweep; RECORD ONLY — schema applies
-- directly to live Supabase on the owner's approval, with the
-- 20261165 batch.)
--
-- The same defect closed for seller_ad_destinations (20261166) and
-- ad_leads (20261168) exists in the four RETAINED feature tables
-- whose rows reference campaigns/creatives: their reference columns
-- are uuid into the tables 20261165 renames to ad_legacy_*, while
-- every picker in the portal now lists V2 campaigns/creatives
-- (bigint ids) — so attaching a sponsor, a smart link, a
-- campaign-scoped rebate, or a companion marker to any current
-- campaign/creative cannot be stored, and the routes' joins against
-- the renamed tables fail outright.
--
-- The split, identical in shape to 20261166/20261168: each table
-- gains a nullable bigint v2 reference; new rows write it;
-- historical rows keep their legacy uuid reference and stay
-- readable through the ad_legacy_* tables. No backfill: no recorded
-- correspondence exists between the legacy and v2 id spaces.
--
--   ad_sponsor_campaigns.campaign_id  uuid NOT NULL -> nullable
--   ad_smart_links.campaign_id        uuid (nullable already)
--   ad_rebates.campaign_id            uuid (nullable already)
--   ad_markers.content_ref            uuid, no FK (the creative ref)
--     -> gains creative_v2_id; content_ref stays for legacy refs.

ALTER TABLE public.ad_sponsor_campaigns
    ADD COLUMN IF NOT EXISTS campaign_v2_id BIGINT
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE;
ALTER TABLE public.ad_sponsor_campaigns
    ALTER COLUMN campaign_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS ad_sponsor_campaigns_v2_idx
    ON public.ad_sponsor_campaigns (campaign_v2_id)
    WHERE campaign_v2_id IS NOT NULL;

ALTER TABLE public.ad_smart_links
    ADD COLUMN IF NOT EXISTS campaign_v2_id BIGINT
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS ad_smart_links_v2_idx
    ON public.ad_smart_links (campaign_v2_id)
    WHERE campaign_v2_id IS NOT NULL;

ALTER TABLE public.ad_rebates
    ADD COLUMN IF NOT EXISTS campaign_v2_id BIGINT
        REFERENCES public.ad_campaigns(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ad_rebates_v2_idx
    ON public.ad_rebates (campaign_v2_id)
    WHERE campaign_v2_id IS NOT NULL;

ALTER TABLE public.ad_markers
    ADD COLUMN IF NOT EXISTS creative_v2_id BIGINT
        REFERENCES public.ad_creatives(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS ad_markers_creative_v2_idx
    ON public.ad_markers (creative_v2_id)
    WHERE creative_v2_id IS NOT NULL;
