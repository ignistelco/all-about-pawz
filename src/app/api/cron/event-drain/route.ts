import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { drainOutbox } from "@/lib/events/drain"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET /api/cron/event-drain — the §1.3 event-bus publisher pass (I-1).
// Drains commerce_outbox_events: Realtime broadcast per the channel map
// (src/lib/events/channels.ts), registered in-process consumers, §9.4
// retry profile (1s/10s/1min/10min/1hr), dead-letter + alert after the
// 5th retry. Scheduled every minute in vercel.json; the pass is
// idempotent and safe under overlap (claims are SKIP LOCKED).
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=<secret>),
// the platform cron rule — when CRON_SECRET is not set, the route is
// open (local/dev convenience, matching the pattern).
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

  const summary = await withPg(async (c) => drainOutbox(c))
  if (!summary) {
    return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 })
  }
  return NextResponse.json({ ok: true, ...summary })
}
