-- 20261182 — Slice 4: retention pruning + locked queue claims.
--
-- PART 1 — RETENTION. Ten append-only / terminal-accumulating tables grow
-- by insert with no delete path anywhere in the app. Each rule below was
-- checked against the table's LIVE readers before its window was set, so
-- pruning never deletes a row a live feature still reads:
--
--   public.analytics_events (180d -> 540d, see below)
--     Readers: /api/analytics/events (days capped at 90), admin insights
--     (60d funnel), seller reports (RANGE_DAYS max "12m" = 365d, traffic
--     report reads analytics_events directly). 540d keeps every live
--     window, including the 12-month seller report, with headroom, while
--     still bounding the table the PDP-adjacent analytics scans pay for.
--     The claim scan the PDP pays is the analytics funnel's full-window
--     aggregation, not a point lookup — shrinking the heap is the fix.
--   public.email_messages
--     Readers: admin notifications (7d counts + recent-10 feed; note its
--     sent_total is ALL-TIME, so SENT rows older than 730d rolling off
--     lowers that total — a stated consequence of retention, not a bug).
--     Vet notifications page reads recent sends. Live send work is
--     QUEUED/SENDING and is NEVER pruned.
--   public.commerce_outbox_events
--     The event drain reads pending/failed/publishing ONLY (drain.ts);
--     the admin audit surface reads the latest 100 rows. Only terminal
--     published (90d) / dead_letter (180d) rows are pruned. Its child
--     rows in commerce_event_consumptions ride along via the FK
--     ON DELETE CASCADE (20261078) — no separate rule needed.
--   public.social_outbox_events
--     The social worker reads pending/processing ONLY (engine.ts);
--     admin social overview reads the latest 50 dead rows. Only terminal
--     done (90d) / dead (180d) rows are pruned.
--   public.social_publish_attempts
--     Readers: admin social overview (latest 50 attempts) and the seller
--     post-detail page (attempts of one post). Attempts are diagnostic
--     history; finished attempts older than 365d roll off. Unfinished
--     attempts (finished_at NULL, i.e. in flight) are NEVER pruned.
--   public.crm_activity
--     NO live reader exists in src/ (only the tenant-backup engine
--     snapshots it). Business timeline history: 365d by occurred_at.
--   public.onboarding_events
--     The case-detail surface reads the FULL event history of a case
--     (getCaseEvents, no window) — so pruning is restricted to cases in
--     terminal states (REJECTED, OFFBOARDED) AND events older than 365d.
--     Live cases keep their complete history, always.
--   lms.notification_delivery_log
--     Admin list surface, paginated newest-first. Terminal statuses
--     only (sent/delivered/read/failed/bounced), 180d. 'queued' rows are
--     NEVER pruned by this rule.
--   lms.notification_queue
--     The LMS drainer reads queued/processing rows only; learner
--     surfaces read user_notifications/notification_center, never the
--     queue. Only terminal sent (by sent_at) / failed / cancelled (by
--     updated_at) rows older than 90d are pruned.
--   public.sync_jobs
--     The runner reads queued/running ONLY; the admin surface reads the
--     newest 200 per tenant. Only terminal succeeded/failed/dead rows
--     older than 180d are pruned.
--
-- SAFETY POSTURE (owner constraint): these functions are the mechanism.
-- They delete real rows, so NOTHING here runs on its own: the cron route
-- /api/cron/retention-prune reports counts by default and deletes only
-- when RETENTION_PRUNE_APPLY=true is set AND ?apply=1 is passed. The
-- owner approves the reported counts before any live prune runs.
-- Every DELETE is batched (10k rows per statement, per-table cap) and
-- idempotent: re-running a rule deletes only rows that have since aged
-- into the window; it can never re-delete or touch live rows.
--
-- PART 2 — LOCKED CLAIMS for the social worker (PostgREST has no
-- FOR UPDATE, so claims move into these SQL functions, called via RPC):
--   social_claim_due_posts(p_limit)
--     Atomically claims due 'scheduled' posts AND enqueues their outbox
--     events in ONE statement. The old code selected due posts, then
--     updated status, then inserted events in three separate steps — a
--     second overlapping worker re-claimed the same posts and enqueued
--     duplicate outbox events. The claim is now a single atomic
--     UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)
--     with the outbox insert in the same statement, so a post is claimed
--     exactly once; a crash between claim and enqueue is impossible.
--   social_claim_outbox_events(p_limit)
--     Same shape for the outbox: claims due 'pending' rows, plus
--     'processing' rows whose lease expired. The old code re-selected
--     'processing' rows every minute with no lease at all, so an
--     overlapping worker re-processed rows the first worker was still
--     publishing. claimed_at is the lease (15 minutes); a worker that
--     dies mid-publish has its rows reclaimed after the lease, never
--     while it is still working.
--
-- PART 3 — PRUNE INDEXES. One covering index per prune predicate that
-- lacks one, so a prune pass is an index-range delete, not a seq scan.
-- All IF NOT EXISTS, following the repo's migration pattern.

-- ---------------------------------------------------------------------------
-- Part 3: indexes (created first so the functions below can rely on them)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS email_messages_prune_idx
  ON public.email_messages (status, "createdAt");
CREATE INDEX IF NOT EXISTS social_outbox_prune_idx
  ON public.social_outbox_events (status, created_at);
CREATE INDEX IF NOT EXISTS social_attempts_prune_idx
  ON public.social_publish_attempts (finished_at);
CREATE INDEX IF NOT EXISTS crm_activity_prune_idx
  ON public.crm_activity (occurred_at);
CREATE INDEX IF NOT EXISTS sync_jobs_prune_idx
  ON public.sync_jobs (status, created_at);
CREATE INDEX IF NOT EXISTS lms_delivery_log_prune_idx
  ON lms.notification_delivery_log (status, created_at);
CREATE INDEX IF NOT EXISTS lms_notification_queue_prune_idx
  ON lms.notification_queue (status, sent_at, updated_at);
-- analytics_events (created_at), commerce_outbox_events (status,
-- available_at, created_at), onboarding_events (case_id, created_at) and
-- the LMS pending indexes already cover their prune predicates.

-- ---------------------------------------------------------------------------
-- Part 1: retention — counts (read-only) and batched prune
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.retention_prune_counts()
RETURNS TABLE(table_name text, rule text, prunable_rows bigint)
LANGUAGE sql STABLE AS $$
  SELECT 'public.analytics_events', 'created_at < now() - 540 days',
    (SELECT count(*) FROM public.analytics_events WHERE created_at < now() - interval '540 days')
  UNION ALL SELECT 'public.email_messages', 'SENT and createdAt < now() - 730 days',
    (SELECT count(*) FROM public.email_messages WHERE status = 'SENT' AND "createdAt" < now() - interval '730 days')
  UNION ALL SELECT 'public.email_messages', 'FAILED and createdAt < now() - 90 days',
    (SELECT count(*) FROM public.email_messages WHERE status = 'FAILED' AND "createdAt" < now() - interval '90 days')
  UNION ALL SELECT 'public.commerce_outbox_events', 'published < 90d or dead_letter < 180d',
    (SELECT count(*) FROM public.commerce_outbox_events
      WHERE (status = 'published' AND created_at < now() - interval '90 days')
         OR (status = 'dead_letter' AND created_at < now() - interval '180 days'))
  UNION ALL SELECT 'public.social_outbox_events', 'done < 90d or dead < 180d',
    (SELECT count(*) FROM public.social_outbox_events
      WHERE (status = 'done' AND created_at < now() - interval '90 days')
         OR (status = 'dead' AND created_at < now() - interval '180 days'))
  UNION ALL SELECT 'public.social_publish_attempts', 'finished_at < now() - 365 days',
    (SELECT count(*) FROM public.social_publish_attempts
      WHERE finished_at IS NOT NULL AND finished_at < now() - interval '365 days')
  UNION ALL SELECT 'public.crm_activity', 'occurred_at < now() - 365 days',
    (SELECT count(*) FROM public.crm_activity WHERE occurred_at < now() - interval '365 days')
  UNION ALL SELECT 'public.onboarding_events', 'terminal case (REJECTED/OFFBOARDED) and created_at < now() - 365 days',
    (SELECT count(*) FROM public.onboarding_events e
       JOIN public.onboarding_cases c ON c.id = e.case_id
      WHERE c.state IN ('REJECTED', 'OFFBOARDED') AND e.created_at < now() - interval '365 days')
  UNION ALL SELECT 'lms.notification_delivery_log', 'terminal status and created_at < now() - 180 days',
    (SELECT count(*) FROM lms.notification_delivery_log
      WHERE status IN ('sent', 'delivered', 'read', 'failed', 'bounced')
        AND created_at < now() - interval '180 days')
  UNION ALL SELECT 'lms.notification_queue', 'sent/failed/cancelled older than 90 days',
    (SELECT count(*) FROM lms.notification_queue
      WHERE (status = 'sent' AND sent_at < now() - interval '90 days')
         OR (status IN ('failed', 'cancelled') AND updated_at < now() - interval '90 days'))
  UNION ALL SELECT 'public.sync_jobs', 'succeeded/failed/dead and created_at < now() - 180 days',
    (SELECT count(*) FROM public.sync_jobs
      WHERE status IN ('succeeded', 'failed', 'dead') AND created_at < now() - interval '180 days');
$$;

CREATE OR REPLACE FUNCTION public.retention_prune(p_max_per_table integer DEFAULT 100000)
RETURNS TABLE(table_name text, deleted_rows bigint)
LANGUAGE plpgsql AS $$
DECLARE
  batch integer;
  n integer;
  total bigint;
BEGIN
  -- analytics_events (540d)
  total := 0;
  LOOP
    DELETE FROM public.analytics_events WHERE ctid IN (
      SELECT ctid FROM public.analytics_events
       WHERE created_at < now() - interval '540 days' LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'public.analytics_events', total;

  -- email_messages: SENT 730d, FAILED 90d; QUEUED/SENDING never touched
  total := 0;
  LOOP
    DELETE FROM public.email_messages WHERE ctid IN (
      SELECT ctid FROM public.email_messages
       WHERE (status = 'SENT' AND "createdAt" < now() - interval '730 days')
          OR (status = 'FAILED' AND "createdAt" < now() - interval '90 days')
       LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'public.email_messages', total;

  -- commerce_outbox_events: terminal only; consumptions cascade
  total := 0;
  LOOP
    DELETE FROM public.commerce_outbox_events WHERE ctid IN (
      SELECT ctid FROM public.commerce_outbox_events
       WHERE (status = 'published' AND created_at < now() - interval '90 days')
          OR (status = 'dead_letter' AND created_at < now() - interval '180 days')
       LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'public.commerce_outbox_events', total;

  -- social_outbox_events: terminal only
  total := 0;
  LOOP
    DELETE FROM public.social_outbox_events WHERE ctid IN (
      SELECT ctid FROM public.social_outbox_events
       WHERE (status = 'done' AND created_at < now() - interval '90 days')
          OR (status = 'dead' AND created_at < now() - interval '180 days')
       LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'public.social_outbox_events', total;

  -- social_publish_attempts: finished only
  total := 0;
  LOOP
    DELETE FROM public.social_publish_attempts WHERE ctid IN (
      SELECT ctid FROM public.social_publish_attempts
       WHERE finished_at IS NOT NULL AND finished_at < now() - interval '365 days'
       LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'public.social_publish_attempts', total;

  -- crm_activity
  total := 0;
  LOOP
    DELETE FROM public.crm_activity WHERE ctid IN (
      SELECT ctid FROM public.crm_activity
       WHERE occurred_at < now() - interval '365 days' LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'public.crm_activity', total;

  -- onboarding_events: terminal cases only
  total := 0;
  LOOP
    DELETE FROM public.onboarding_events WHERE ctid IN (
      SELECT e.ctid FROM public.onboarding_events e
       JOIN public.onboarding_cases c ON c.id = e.case_id
      WHERE c.state IN ('REJECTED', 'OFFBOARDED') AND e.created_at < now() - interval '365 days'
      LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'public.onboarding_events', total;

  -- lms.notification_delivery_log: terminal statuses only
  total := 0;
  LOOP
    DELETE FROM lms.notification_delivery_log WHERE ctid IN (
      SELECT ctid FROM lms.notification_delivery_log
       WHERE status IN ('sent', 'delivered', 'read', 'failed', 'bounced')
         AND created_at < now() - interval '180 days'
       LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'lms.notification_delivery_log', total;

  -- lms.notification_queue: terminal only
  total := 0;
  LOOP
    DELETE FROM lms.notification_queue WHERE ctid IN (
      SELECT ctid FROM lms.notification_queue
       WHERE (status = 'sent' AND sent_at < now() - interval '90 days')
          OR (status IN ('failed', 'cancelled') AND updated_at < now() - interval '90 days')
       LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'lms.notification_queue', total;

  -- sync_jobs: terminal only
  total := 0;
  LOOP
    DELETE FROM public.sync_jobs WHERE ctid IN (
      SELECT ctid FROM public.sync_jobs
       WHERE status IN ('succeeded', 'failed', 'dead') AND created_at < now() - interval '180 days'
       LIMIT 10000);
    GET DIAGNOSTICS n = ROW_COUNT;
    total := total + n;
    EXIT WHEN n = 0 OR total >= p_max_per_table;
  END LOOP;
  RETURN QUERY SELECT 'public.sync_jobs', total;
END;
$$;

-- ---------------------------------------------------------------------------
-- Part 2: social worker locked claims
-- ---------------------------------------------------------------------------
ALTER TABLE public.social_outbox_events
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

-- Claim due scheduled posts and enqueue their outbox events atomically.
-- Returns the claimed posts (id, tenant_id, seller_id). A post whose
-- scheduled_at is due but already claimed by another worker is skipped
-- by SKIP LOCKED; the outbox insert rides in the same statement, so a
-- claim can never exist without its event.
CREATE OR REPLACE FUNCTION public.social_claim_due_posts(p_limit integer DEFAULT 25)
RETURNS TABLE(id uuid, tenant_id uuid, seller_id uuid)
LANGUAGE sql AS $$
  WITH claimed AS (
    UPDATE public.social_posts p
       SET status = 'publishing'
     WHERE p.id IN (
       SELECT sp.id FROM public.social_posts sp
        WHERE sp.status = 'scheduled' AND sp.scheduled_at <= now()
        ORDER BY sp.scheduled_at ASC, sp.id ASC
        LIMIT p_limit
        FOR UPDATE SKIP LOCKED
     )
     RETURNING p.id, p.tenant_id, p.seller_id
  ),
  enqueued AS (
    INSERT INTO public.social_outbox_events
      (tenant_id, seller_id, aggregate_type, aggregate_id, event_type, payload)
    SELECT tenant_id, seller_id, 'post', id, 'post.publish',
           jsonb_build_object('postId', id)
      FROM claimed
    RETURNING aggregate_id
  )
  SELECT id, tenant_id, seller_id FROM claimed;
$$;

-- Claim due outbox events: pending rows, plus processing rows whose
-- 15-minute lease expired (claimed_at NULL = pre-lease rows, claimable).
-- Returns the claimed rows; the caller settles them by id with a
-- status='processing' guard (see engine.ts).
CREATE OR REPLACE FUNCTION public.social_claim_outbox_events(p_limit integer DEFAULT 25)
RETURNS TABLE(
  id uuid, tenant_id uuid, seller_id uuid, aggregate_type text,
  aggregate_id uuid, event_type text, payload jsonb, attempts integer
)
LANGUAGE sql AS $$
  UPDATE public.social_outbox_events e
     SET status = 'processing', attempts = e.attempts + 1, claimed_at = now()
   WHERE e.id IN (
     SELECT so.id FROM public.social_outbox_events so
      WHERE so.status IN ('pending', 'processing')
        AND so.next_attempt_at <= now()
        AND (so.status = 'pending'
             OR so.claimed_at IS NULL
             OR so.claimed_at < now() - interval '15 minutes')
      ORDER BY so.next_attempt_at ASC, so.id ASC
      LIMIT p_limit
      FOR UPDATE SKIP LOCKED
   )
   RETURNING e.id, e.tenant_id, e.seller_id, e.aggregate_type,
             e.aggregate_id, e.event_type, e.payload, e.attempts;
$$;

-- The cron worker runs as the service role through PostgREST RPC; the
-- retention job runs as the service role through pg. Grants are for the
-- service role only — no anon/authenticated access to either function.
GRANT EXECUTE ON FUNCTION public.retention_prune_counts() TO service_role;
GRANT EXECUTE ON FUNCTION public.retention_prune(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_claim_due_posts(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_claim_outbox_events(integer) TO service_role;
