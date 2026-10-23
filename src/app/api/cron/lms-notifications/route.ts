import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";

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
// Per-row failures increment retry_count and record error_message; a row
// that exhausts max_retries is marked failed — recorded, never hidden.
// Non-in_app channels (email/sms) are left queued: no sender is wired for
// them in this surface, and the fanout only ever produces in_app rows.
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

type QueueRow = {
  id: string;
  tenant_id: string;
  user_id: string;
  notification_type: string;
  channel: string;
  subject: string | null;
  body: string | null;
  payload: Record<string, unknown>;
  priority: string;
  retry_count: number;
  max_retries: number;
};

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const limit = Math.min(500, Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? 200)));

  const due = await pgQuery<QueueRow>(
    `SELECT id, tenant_id, user_id, notification_type, channel, subject, body,
            payload, priority, retry_count, max_retries
       FROM lms.notification_queue
      WHERE channel = 'in_app'
        AND sent_at IS NULL
        AND status NOT IN ('sent', 'delivered', 'failed', 'cancelled')
        AND scheduled_for <= now()
      ORDER BY scheduled_for ASC
      LIMIT $1`,
    [limit],
  );

  let delivered = 0;
  let failed = 0;
  const failures: { id: string; error: string }[] = [];

  for (const row of due.rows) {
    const title = row.subject ?? row.notification_type;
    try {
      await pgQuery(
        `INSERT INTO lms.user_notifications
           (tenant_id, user_id, notification_type, title, body, priority, is_read, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, false, $7::jsonb)`,
        [row.tenant_id, row.user_id, row.notification_type, title, row.body, row.priority, JSON.stringify(row.payload ?? {})],
      );
      await pgQuery(
        `INSERT INTO lms.notification_center
           (tenant_id, user_id, notification_type, title, body, priority, is_read, is_archived, category, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, false, false, $3, $7::jsonb)`,
        [row.tenant_id, row.user_id, row.notification_type, title, row.body, row.priority, JSON.stringify(row.payload ?? {})],
      );
      await pgQuery(
        `INSERT INTO lms.notification_delivery_log
           (tenant_id, user_id, notification_type, channel, status, sent_at, delivered_at, payload)
         VALUES ($1, $2, $3, 'in_app', 'delivered', now(), now(), $4::jsonb)`,
        [row.tenant_id, row.user_id, row.notification_type, JSON.stringify({ queue_id: row.id, ...(row.payload ?? {}) })],
      );
      await pgQuery(
        `UPDATE lms.notification_queue SET status = 'sent', sent_at = now(), updated_at = now() WHERE id = $1`,
        [row.id],
      );
      delivered += 1;
    } catch (err) {
      failed += 1;
      const message = err instanceof Error ? err.message : String(err);
      failures.push({ id: row.id, error: message });
      const exhausted = row.retry_count + 1 >= Math.max(1, row.max_retries);
      await pgQuery(
        `UPDATE lms.notification_queue
            SET retry_count = retry_count + 1,
                error_message = $2,
                status = CASE WHEN $3 THEN 'failed' ELSE status END,
                updated_at = now()
          WHERE id = $1`,
        [row.id, message, exhausted],
      ).catch(() => {});
    }
  }

  return NextResponse.json({ ok: true, scanned: due.rows.length, delivered, failed, failures });
}
