import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import { pgConnectionString } from "@/lib/pg";
import { refreshPdpBehaviorScores } from "@/lib/shop/pdp-behavior-rollup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET/POST /api/cron/pdp-behavior-rollup — rebuild the PDP behaviour
//        rollup (pdp_behavior_scores, 20261183) from the 60-day
//        analytics_events log. The PDP reads the rollup, never the raw
//        scan; this job is the rollup's only writer, on the same
//        pattern as /api/cron/seller-kpi-rollup (table + compute +
//        gated runner). Runs on the Vercel runtime with a dedicated
//        long-timeout client, never the shared 8s render pool; the
//        fill goes to a staging table and swaps atomically (see
//        lib/shop/pdp-behavior-rollup), so a partial fill is never
//        served.
//
// Gate: CRON_SECRET — the same rule as /api/cron/seller-kpi-rollup
// (Authorization: Bearer <secret> or ?secret=<secret>; when
// CRON_SECRET is not set the route is open, matching the platform's
// cron pattern). Scheduling in vercel.json is NOT added here — cron
// registration belongs to the crons slice.
// ---------------------------------------------------------------------------

function authorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return true;
  const auth = req.headers.get("authorization");
  const querySecret = req.nextUrl.searchParams.get("secret");
  return auth === `Bearer ${cronSecret}` || querySecret === cronSecret;
}

async function run() {
  if (!pgConnectionString) return NextResponse.json({ error: "DB unavailable" }, { status: 503 });
  const pool = new Pool({
    connectionString: pgConnectionString,
    max: 1,
    ssl: pgConnectionString.includes("supabase.com") ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 30_000,
    statement_timeout: 270_000,
  });
  try {
    // The Supavisor transaction pooler intermittently refuses NEW
    // connections under load (ECHECKOUTTIMEOUT / ECIRCUITBREAKER —
    // the same distress behind the Management API 544s), while the
    // app's warm render pool keeps serving. Retry acquisition with
    // backoff before giving up: a refresh that dies on the first
    // checkout helps nobody, and the work itself is idempotent.
    let client = null as Awaited<ReturnType<typeof pool.connect>> | null;
    let lastConnectErr: unknown = null;
    for (let attempt = 0; attempt < 6 && !client; attempt++) {
      try {
        client = await pool.connect();
      } catch (e) {
        lastConnectErr = e;
        if (attempt < 5) await new Promise((r) => setTimeout(r, 10_000 * (attempt + 1)));
      }
    }
    if (!client) throw lastConnectErr;
    try {
      const outcome = await refreshPdpBehaviorScores(client);
      if (outcome.status === "busy") return NextResponse.json({ ok: false, ...outcome }, { status: 409 });
      if (outcome.status === "failed") return NextResponse.json({ ok: false, ...outcome }, { status: 500 });
      return NextResponse.json({ ok: true, ...outcome });
    } finally {
      client.release();
    }
  } catch (e) {
    return NextResponse.json({ ok: false, status: "failed", error: e instanceof Error ? e.message.slice(0, 500) : "rollup refresh failed" }, { status: 500 });
  } finally {
    await pool.end().catch(() => null);
  }
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return run();
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return run();
}
