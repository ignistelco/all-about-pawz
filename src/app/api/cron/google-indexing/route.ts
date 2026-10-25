import { NextRequest, NextResponse } from "next/server"
import { runGoogleIndexingSweep } from "@/lib/google-indexing/client"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

// ---------------------------------------------------------------------------
// GET /api/cron/google-indexing — the Google Indexing API sweep.
//
// Submits recently created/updated indexable URLs (products,
// categories, articles — the sitemap's own inventory, never a second
// list) to Google's Indexing API as URL_UPDATED notifications, in
// batches of ≤100, under the published daily quota (200/day, counted
// from the submission ledger so every run shares one budget). A URL
// is never resubmitted inside its 24h freshness window; failures are
// recorded with their error and back off. A 429 / quota response
// stops the run and reports why — nothing is hammered.
//
// Pre-arming states are reported honestly, not as failures:
//   armed=false     — no service-account credentials in app_settings
//                     (google.indexing_service_account_json) or env yet
//   installed=false — migration record 20261199 not applied yet
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=<secret>),
// the platform cron rule — when CRON_SECRET is not set, the route is
// open (local/dev convenience, matching the webhook-worker pattern).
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

  const summary = await runGoogleIndexingSweep()
  return NextResponse.json({ ok: true, ...summary })
}
