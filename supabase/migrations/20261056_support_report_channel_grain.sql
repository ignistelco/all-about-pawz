-- 20261056_support_report_channel_grain.sql
-- Support Desk §17 completion: "volume by category/channel/team/tenant".
-- 20261039's rollup carries total/team/category/team_category grains —
-- channel was never a dimension. This adds it, mirroring the category
-- design exactly: grain='channel' rows carry `channel` alone (team_id
-- and category NULL), and every other grain carries channel NULL.
--
-- The table is a materialization, not a source of truth: the reporting
-- engine (src/lib/support/reporting.ts) rebuilds any (tenant, date)
-- slice from support_tickets + support_ticket_events, so historical
-- channel rows appear the next time their date is rebuilt — no data
-- backfill is needed or wanted here.

ALTER TABLE public.support_report_daily
  ADD COLUMN IF NOT EXISTS channel text;

-- Widen the grain vocabulary.
ALTER TABLE public.support_report_daily
  DROP CONSTRAINT IF EXISTS support_report_daily_grain_check;
ALTER TABLE public.support_report_daily
  ADD CONSTRAINT support_report_daily_grain_check
  CHECK (grain IN ('total','team','category','team_category','channel'));

-- Extend the grain/shape CHECK: each grain carries exactly its own key.
ALTER TABLE public.support_report_daily
  DROP CONSTRAINT IF EXISTS support_report_daily_check;
ALTER TABLE public.support_report_daily
  ADD CONSTRAINT support_report_daily_check
  CHECK ((grain = 'total'         AND team_id IS NULL     AND category IS NULL     AND channel IS NULL)
      OR (grain = 'team'          AND team_id IS NOT NULL AND category IS NULL     AND channel IS NULL)
      OR (grain = 'category'      AND team_id IS NULL     AND category IS NOT NULL AND channel IS NULL)
      OR (grain = 'team_category' AND team_id IS NOT NULL AND category IS NOT NULL AND channel IS NULL)
      OR (grain = 'channel'       AND team_id IS NULL     AND category IS NULL     AND channel IS NOT NULL));

-- The grain uniqueness key gains the channel component.
DROP INDEX IF EXISTS public.support_report_daily_grain_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS support_report_daily_grain_uidx
  ON public.support_report_daily (
    tenant_id, rollup_date, grain,
    COALESCE(team_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(category, ''),
    COALESCE(channel, ''));
CREATE INDEX IF NOT EXISTS support_report_daily_channel_idx
  ON public.support_report_daily (tenant_id, grain, channel, rollup_date);
