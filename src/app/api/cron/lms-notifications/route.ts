import { NextRequest, NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET /api/cron/lms-notifications — the LMS notification queue drainer
// (§13.10). Registered in vercel.json (every 15 minutes).
//
// THE GAP THIS CLOSES: the announcement fanout trigger
// (lms_announcements_fanout_notifications → fn_announcement_fanout_notifications)
// writes channel='in_app' rows into lms.notification_queue, and NOTHING read
// the queue back out — queued notifications sat forever and
// lms.notification_delivery_log had no writer. This job drains due in_app
// rows: each becomes a row in lms.user_notifications AND lms.notification_
// center (the two stores the learner notification surfaces read), a
// delivery-log row marked delivered, and the queue row is marked sent.
// Non-in_app channels (email/sms) are left queued: no sender is wired for
// them in this surface, and the fanout only ever produces in_app rows.
//
// SET-BASED DRAIN (slice 4): the previous version selected due rows and
// then ran FOUR statements per row (3 inserts + 1 status update) — at the
// 200-row default limit that is ~800 statements per pass, with no claim
// lock at all, so two overlapping passes delivered the same notification
// twice. This version runs ONE statement: a MATERIALIZED claim CTE
// (FOR UPDATE SKIP LOCKED, so concurrent passes divide work instead of
// colliding) feeds all three inserts and the queue update. MATERIALIZED
// matters: an inlined claim evaluated once per consumer would SKIP LOCKED
// its own rows on the second evaluation and silently short-deliver.
// ATOMICITY CHANGE, stated plainly: the old loop delivered per row and
// recorded per-row failures (retry_count + error_message, failed after
// max_retries). The single statement is all-or-nothing per batch: if any
// insert fails, NO row in the batch changes, the route answers 500, and
// the next 15-minute pass retries the whole batch — nothing is lost, and
// nothing is half-delivered. Per-row failure bookkeeping for a batch that
// fails as a unit does not exist anymore; a persistently failing row
// blocks its batchmates until it is fixed or cancelled, which is the
// visible failure mode (the 500 + the untouched queue rows), not a
// silent skip.
//
// Gate: CRON_SECRET — the platform cron pattern (Authorization: Bearer
// <secret> or ?secret=<secret>; open when CRON_SECRET is unset).
// ---------------------------------------------------------------------------

function authorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return true;
  const auth = req.headers.get("authorization") ?? "";
  if (auth === `Bearer ${cronSecret}`) return true;
  return req.nextUrl.searchParams.get("secret") === cronSecret;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const limit = Math.min(500, Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? 200)));

  // One statement: claim, fan out to the three stores, mark sent.
  // pgQueryStrict (not pgQuery) on purpose: pgQuery swallows errors and
  // returns [], which would masquerade a failed drain as "0 due". A
  // thrown error here means zero rows changed, and the 500 below says so.
  try {
    const rows = await pgQueryStrict<{
      scanned: number;
      delivered: number;
      user_rows: number;
      center_rows: number;
      log_rows: number;
    }>(
      `WITH due AS MATERIALIZED (
         SELECT id, tenant_id, user_id, notification_type, channel, subject, body,
                payload, priority
           FROM lms.notification_queue
          WHERE channel = 'in_app'
            AND sent_at IS NULL
            AND status NOT IN ('sent', 'delivered', 'failed', 'cancelled')
            AND scheduled_for <= now()
          ORDER BY scheduled_for ASC, id ASC
          LIMIT $1
          FOR UPDATE SKIP LOCKED
       ),
       ins_user AS (
         INSERT INTO lms.user_notifications
           (tenant_id, user_id, notification_type, title, body, priority, is_read, metadata)
         SELECT tenant_id, user_id, notification_type,
                COALESCE(subject, notification_type), body, priority, false, payload
           FROM due
         RETURNING id
       ),
       ins_center AS (
         INSERT INTO lms.notification_center
           (tenant_id, user_id, notification_type, title, body, priority, is_read, is_archived, category, metadata)
         SELECT tenant_id, user_id, notification_type,
                COALESCE(subject, notification_type), body, priority, false, false, notification_type, payload
           FROM due
         RETURNING id
       ),
       ins_log AS (
         INSERT INTO lms.notification_delivery_log
           (tenant_id, user_id, notification_type, channel, status, sent_at, delivered_at, payload)
         SELECT tenant_id, user_id, notification_type, channel, 'delivered', now(), now(),
                jsonb_build_object('queue_id', id) || payload
           FROM due
         RETURNING id
       ),
       upd AS (
         UPDATE lms.notification_queue q
            SET status = 'sent', sent_at = now(), updated_at = now()
           FROM due
          WHERE q.id = due.id
         RETURNING q.id
       )
       SELECT (SELECT count(*) FROM due)::int AS scanned,
              (SELECT count(*) FROM upd)::int AS delivered,
              (SELECT count(*) FROM ins_user)::int AS user_rows,
              (SELECT count(*) FROM ins_center)::int AS center_rows,
              (SELECT count(*) FROM ins_log)::int AS log_rows`,
      [limit],
    );
    const r = rows[0] ?? { scanned: 0, delivered: 0, user_rows: 0, center_rows: 0, log_rows: 0 };
    return NextResponse.json({ ok: true, scanned: r.scanned, delivered: r.delivered, failed: 0, failures: [], fanout: { user_notifications: r.user_rows, notification_center: r.center_rows, delivery_log: r.log_rows } });
  } catch (err) {
    // All-or-nothing: the statement rolled back, queue rows are untouched
    // and will be retried on the next pass. Report the failure, never a
    // fabricated partial count.
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
