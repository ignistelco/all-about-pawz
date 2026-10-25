import { NextRequest, NextResponse } from "next/server"
import { processStripeWebhookQueue } from "@/lib/stripe-webhook/worker"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

// ---------------------------------------------------------------------------
// GET /api/cron/stripe-webhook-worker — the contract step-7 worker pass.
//
// Claims persisted Stripe events from the durable inbox and finalizes
// them (receipts, inventory, ledger, GL, every legacy finalization
// leg) with event-id dedup + business idempotency. This cron is the
// retry / crash-recovery engine: the intake route kicks a pass after
// each persist, and anything that pass misses — failures backing off,
// claims orphaned by a dead invocation, events that arrived during a
// deploy — is picked up here. Scheduled every minute in vercel.json;
// the pass is idempotent and safe under overlap (SKIP LOCKED claims).
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=<secret>),
// the platform cron rule — when CRON_SECRET is not set, the route is
// open (local/dev convenience, matching the event-drain pattern).
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret
    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  const summary = await processStripeWebhookQueue()
  if (!summary.available) {
    // Inbox not installed yet (migration 20261194 pending) — a
    // pre-cutover state, reported honestly rather than as a failure.
    return NextResponse.json({ ok: true, available: false, reason: "stripe_webhook_events not installed" })
  }
  return NextResponse.json({ ok: true, ...summary })
}
