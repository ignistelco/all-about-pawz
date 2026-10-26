import { NextRequest, NextResponse } from "next/server"
import { runGooglePropertiesSync } from "@/lib/google-properties/client"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

// ---------------------------------------------------------------------------
// GET /api/cron/google-properties — the daily Google property sync.
//
// Three independent legs, one run (lib/google-properties): Merchant
// Center per-product approval statuses + issues (the read-back the
// XML feed can never give), Search Console per page/day analytics
// for the trailing window + sitemap states, and GA4's headline
// commerce report + top landing pages. One leg's failure never
// blocks the others; every leg's outcome is recorded in
// google_property_sync_runs and reported here.
//
// Pre-arming / pre-enablement states are reported honestly, not as
// failures:
//   armed=false      — no service-account credentials in
//                      app_settings (google.indexing_service_account_json)
//                      or env yet (the ONE google credential gate)
//   status=skipped   — migration record 20261200 not applied yet
//   status=disabled  — the leg's API is not enabled in the Cloud
//                      project (403 SERVICE_DISABLED). The moment
//                      it is enabled, the leg lights up on the next
//                      run: discovery resolves the account/property,
//                      stores the ids in app_settings, pulls begin.
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=<secret>),
// the platform cron rule — when CRON_SECRET is not set, the route is
// open (local/dev convenience, matching the indexing pattern).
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

  const summary = await runGooglePropertiesSync()
  return NextResponse.json({ ok: true, ...summary })
}
