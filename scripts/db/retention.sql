-- ===========================================================================
-- retention.sql — unbounded-table defense (audit root cause ④)
-- Apply once in the Supabase SQL editor (or via psql as postgres).
--
-- WHY: the production database carries append-only tables that grow with
-- every pageview, email, webhook and event — analytics_events,
-- commerce_outbox_events, email_messages, customer_notifications — with no
-- retention policy. Growth alone explains the creeping saturation: every
-- index widens, every scan slows, every upgrade gets eaten. This script:
--
--   1. installs pg_cron (present on every Supabase project),
--   2. defines ONE generic batched pruner that deletes in LIMIT-sized
--      chunks (a 50k-row DELETE in one statement locks + bloats; 5k-row
--      batches keep autovacuum ahead),
--   3. schedules it daily per table with per-table retention windows,
--   4. is IDEMPOTENT and table-safe — missing tables are skipped, so the
--      same script is safe on any database state.
--
-- ROLLUP NOTE: analytics_events is pruned at 90 days below. When the
-- behaviorScores rollup table lands (daily aggregation of
-- views → carts → purchases per product), tighten analytics_events to 30
-- days by re-running cron.schedule with the same job name.
-- ===========================================================================

create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- Generic batched pruner: deletes rows older than the cutoff in batches,
-- returning the total deleted. Stops when a batch comes back under budget.
-- ---------------------------------------------------------------------------
create or replace function public.prune_older_than_batched(
  p_table        text,      -- fully qualified: 'public.analytics_events'
  p_column       text,      -- timestamp column: 'created_at'
  p_older_than   interval,  -- e.g. interval '90 days'
  p_batch_size   int default 5000,
  p_max_batches  int default 40   -- per-run ceiling: one cron tick prunes at
                                 -- most 200k rows; the next tick continues
) returns int
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_deleted_total int := 0;
  v_deleted_batch int;
  v_batches       int := 0;
begin
  -- Only allow real tables in the public schema (guards the dynamic SQL).
  if not exists (
    select 1 from information_schema.tables
     where table_schema = 'public' and table_name = p_table
  ) then
    return 0;
  end if;

  while v_batches < p_max_batches loop
    execute format(
      'with victims as (
         select ctid from public.%I where %I < now() - %L::interval limit %s
       ) delete from public.%I t using victims v where t.ctid = v.ctid',
      p_table, p_column, p_older_than::text, p_batch_size, p_table
    );
    get diagnostics v_deleted_batch = row_count;
    v_deleted_total := v_deleted_total + v_deleted_batch;
    v_batches := v_batches + 1;
    exit when v_deleted_batch < p_batch_size;  -- table is caught up
  end loop;

  return v_deleted_total;
end;
$$;

-- ---------------------------------------------------------------------------
-- Schedules — one cron entry per append-only table. Names are stable so
-- re-running cron.schedule with the same name replaces (never duplicates).
-- Off-peak hour (04:50 UTC ≈ 23:50 Chicago) to stay clear of traffic peaks.
-- ---------------------------------------------------------------------------

select cron.unschedule('retention-analytics-events')
 where exists (select 1 from cron.job where jobname = 'retention-analytics-events');
select cron.schedule(
  'retention-analytics-events', '50 4 * * *',
  $$ select public.prune_older_than_batched('public.analytics_events', 'created_at', interval '90 days') $$
);

select cron.unschedule('retention-commerce-outbox')
 where exists (select 1 from cron.job where jobname = 'retention-commerce-outbox');
select cron.schedule(
  'retention-commerce-outbox', '50 4 * * *',
  $$ select public.prune_older_than_batched('public.commerce_outbox_events', 'created_at', interval '14 days') $$
);

select cron.unschedule('retention-email-messages')
 where exists (select 1 from cron.job where jobname = 'retention-email-messages');
select cron.schedule(
  'retention-email-messages', '50 4 * * *',
  $$ select public.prune_older_than_batched('public.email_messages', 'created_at', interval '180 days') $$
);

select cron.unschedule('retention-customer-notifications')
 where exists (select 1 from cron.job where jobname = 'retention-customer-notifications');
select cron.schedule(
  'retention-customer-notifications', '50 4 * * *',
  $$ select public.prune_older_than_batched('public.customer_notifications', 'created_at', interval '90 days') $$
);

-- One-off BACKLOG PRUNE — run manually once; the first pass may take a
-- few minutes on a large analytics_events. Everything after rides cron.
--   select public.prune_older_than_batched('public.analytics_events', 'created_at', interval '90 days', 5000, 400);

-- VERIFY:
--   select jobname, schedule, active from cron.job;
--   -- watch a run:
--   select * from cron.job_run_details order by start_time desc limit 10;
