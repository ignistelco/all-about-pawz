-- 20261039_support_report_rollups.sql
-- Support Desk enterprise schema, build-order STEP 5 — spec §17:
-- "Daily materialized rollups per (tenant, team, category)".
--
-- One row per (tenant, rollup_date, grain, team, category). `grain`
-- disambiguates the marginal rows: 'total' (team/category NULL),
-- 'team', 'category', 'team_category'. Team grains cover ASSIGNED
-- tickets only (a ticket with no team lives in the total + category
-- grains, never in a team row) — the read API documents this.
--
-- The table is a materialization, not a source of truth: the step-5
-- reporting engine (src/lib/support/reporting.ts) rebuilds any
-- (tenant, date) slice from support_tickets + support_ticket_events
-- and upserts. Rebuilding a past date overwrites that date's rows
-- wholesale, so rollup math fixes never need a data migration.
--
-- Metrics carried as sums + counts (never bare averages) so period
-- reads aggregate correctly: averages are derived at read time.

CREATE TABLE IF NOT EXISTS public.support_report_daily (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL,
  rollup_date              date NOT NULL,
  grain                    text NOT NULL DEFAULT 'total'
    CHECK (grain IN ('total','team','category','team_category')),
  team_id                  uuid REFERENCES public.support_teams(id) ON DELETE SET NULL,
  category                 text,  -- support_categories.code value; NULL = all categories
  tickets_created          integer NOT NULL DEFAULT 0,
  tickets_resolved         integer NOT NULL DEFAULT 0,
  tickets_closed           integer NOT NULL DEFAULT 0,
  tickets_reopened         integer NOT NULL DEFAULT 0,  -- 'reopened' events that day
  first_response_count     integer NOT NULL DEFAULT 0,
  first_response_minutes_sum numeric NOT NULL DEFAULT 0,
  resolution_count         integer NOT NULL DEFAULT 0,
  resolution_minutes_sum   numeric NOT NULL DEFAULT 0,
  sla_due_count            integer NOT NULL DEFAULT 0,  -- resolution_due_at fell on this date
  sla_met_count            integer NOT NULL DEFAULT 0,
  sla_breached_count       integer NOT NULL DEFAULT 0,
  messages_count           integer NOT NULL DEFAULT 0,  -- ticket.message_count lifetime sums for tickets created this date
  public_reply_count       integer NOT NULL DEFAULT 0,
  csat_count               integer NOT NULL DEFAULT 0,
  csat_score_sum           integer NOT NULL DEFAULT 0,
  time_spent_seconds       bigint NOT NULL DEFAULT 0,
  backlog_open_end         integer NOT NULL DEFAULT 0,  -- open+pending at end of rollup_date
  row_version              integer NOT NULL DEFAULT 1,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK ((grain = 'total'         AND team_id IS NULL     AND category IS NULL)
      OR (grain = 'team'          AND team_id IS NOT NULL AND category IS NULL)
      OR (grain = 'category'      AND team_id IS NULL     AND category IS NOT NULL)
      OR (grain = 'team_category' AND team_id IS NOT NULL AND category IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS support_report_daily_grain_uidx
  ON public.support_report_daily (
    tenant_id, rollup_date, grain,
    COALESCE(team_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(category, ''));
CREATE INDEX IF NOT EXISTS support_report_daily_tenant_date_idx
  ON public.support_report_daily (tenant_id, rollup_date);

-- RLS: archetype A (tenant-owned), identical shape to 20261033/20261038.
ALTER TABLE public.support_report_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_report_daily_select ON public.support_report_daily;
CREATE POLICY support_report_daily_select ON public.support_report_daily
  FOR SELECT TO public USING (public.platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_report_daily_insert ON public.support_report_daily;
CREATE POLICY support_report_daily_insert ON public.support_report_daily
  FOR INSERT TO public WITH CHECK (public.platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_report_daily_update ON public.support_report_daily;
CREATE POLICY support_report_daily_update ON public.support_report_daily
  FOR UPDATE TO public USING (public.platform_is_tenant_member(tenant_id))
  WITH CHECK (public.platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_report_daily_delete ON public.support_report_daily;
CREATE POLICY support_report_daily_delete ON public.support_report_daily
  FOR DELETE TO public USING (public.platform_is_tenant_member(tenant_id));
