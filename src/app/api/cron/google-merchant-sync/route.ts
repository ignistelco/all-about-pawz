import { NextRequest, NextResponse } from "next/server"
import { runGoogleMerchantSync, type MerchantSyncMode } from "@/lib/google-merchant/sync"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

// ---------------------------------------------------------------------------
// /api/cron/google-merchant-sync — the Merchant API v1 product sync.
//
// Pushes the whole catalog (the Google feed's own item set) into
// the platform's Merchant Center API-input data source, so every
// product flows to Google Shopping through the API:
//
//   ?mode=incremental (default; the 6-hourly schedule) — new items,
//     content-hash changes, retried failures, and deletes for items
//     that left the catalog.
//   ?mode=full — every item re-pushed + departed items deleted.
//     THE FIRST FULL PUSH is a single call to this route in full
//     mode once the branch is merged + deployed and record 20261200
//     is applied (the ledger tables are the arming step).
//
// POST is the operator trigger; GET is the same handler because
// Vercel cron invokes with GET. Both are CRON_SECRET-gated the
// platform way (Authorization: Bearer <secret> or ?secret=<secret>;
// open when CRON_SECRET is unset — local/dev, matching the sibling
// crons).
//
// Pre-arming states are reported honestly, not as failures:
//   armed=false     — no service-account credentials at the ONE
//                     Google gate (app_settings
//                     google.indexing_service_account_json or env)
//   installed=false — migration record 20261200 not applied yet
// Per-item failures never abort the run; they land on their ledger
// rows (state=failed) and in the summary counts here.
// ---------------------------------------------------------------------------

async function handle(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret
    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  const modeParam = new URL(req.url).searchParams.get("mode")
  const mode: MerchantSyncMode = modeParam === "full" ? "full" : "incremental"
  const summary = await runGoogleMerchantSync(mode)
  return NextResponse.json({ ok: true, ...summary })
}

export async function GET(req: NextRequest) {
  return handle(req)
}

export async function POST(req: NextRequest) {
  return handle(req)
}
