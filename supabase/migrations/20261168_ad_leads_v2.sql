-- 20261168 — ad_leads: leads for Ads v2 campaigns (Ads finish step 5;
-- RECORD ONLY — schema applies directly to live Supabase on the
-- owner's approval, with the 20261165 batch.)
--
-- The defect: ad_leads.campaign_id is uuid NOT NULL referencing
-- ad_campaigns — the table 20261165 renames to ad_legacy_campaigns
-- (the FK follows the rename, so historical lead rows stay valid
-- against the legacy campaigns they belong to). But every NEW lead
-- is captured from a v2 serve: the AdSlot posts the v2 creative id
-- (bigint), and the campaign behind it is a v2 ad_campaigns row.
-- There is nowhere to record that reference in the uuid column, and
-- the capture route's insert into ad_analytics (a table the v2
-- retirement drops) is gone with it.
--
-- The split, same pattern as 20261166: NEW leads write the v2
-- references (campaign_v2_id / creative_v2_id) with campaign_id
-- NULL; HISTORICAL rows keep their legacy uuid reference and stay
-- readable through ad_legacy_campaigns. The lead row itself is the
-- conversion record — the v2 event ledger (ad_events) has no
-- 'conversion' event type by design, and analytics reads count
-- leads from this table by campaign_v2_id.
--
-- No backfill is possible or attempted: a legacy lead's campaign
-- has no recorded v2 counterpart (see 20261166's note).

ALTER TABLE public.ad_leads
    ADD COLUMN IF NOT EXISTS campaign_v2_id BIGINT
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS creative_v2_id BIGINT
        REFERENCES public.ad_creatives(id) ON DELETE SET NULL;

ALTER TABLE public.ad_leads
    ALTER COLUMN campaign_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS ad_leads_campaign_v2_idx
    ON public.ad_leads (campaign_v2_id)
    WHERE campaign_v2_id IS NOT NULL;
