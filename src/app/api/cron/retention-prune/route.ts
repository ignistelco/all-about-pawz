// ---------------------------------------------------------------------------
// GET /api/cron/retention-prune — Slice 4 retention mechanism (migration
// 20261182). SAFETY POSTURE (owner constraint): this route REPORTS counts
// by default and deletes NOTHING. It deletes only when BOTH conditions
// hold: RETENTION_PRUNE_APPLY=true in env AND ?apply=1 on the request.
// The owner approves the reported counts before any live prune runs.
// Every DELETE inside retention_prune() is batched (10k rows per
// statement, per-table cap) and idempotent, and only terminal/aged rows
// are ever eligible — live rows are never touched by any rule.
// Gate: CRON_SECRET — the platform cron pattern (Authorization: Bearer
// <secret> or ?secret=<secret>; open when CRON_SECRET is unset).
// If the migration functions are not installed live yet, the route
// answers 503 retention_not_installed instead of reporting zero counts.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return true;
  if (req.headers.get("authorization") === `Bearer ${cronSecret}`) return true;
  return req.nextUrl.searchParams.get("secret") === cronSecret;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const apply =
    req.nextUrl.searchParams.get("apply") === "1" &&
    process.env.RETENTION_PRUNE_APPLY === "true";
  try {
    if (!apply) {
      const counts = await pgQueryStrict(
        `SELECT * FROM public.retention_prune_counts()`,
      );
      return NextResponse.json({
        mode: "report",
        counts,
        note: "No rows deleted. Set RETENTION_PRUNE_APPLY=true and pass ?apply=1 to delete.",
      });
    }
    const deleted = await pgQueryStrict(
      `SELECT * FROM public.retention_prune()`,
    );
    return NextResponse.json({ mode: "apply", deleted });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (/does not exist|function .* does not exist/i.test(msg)) {
      return NextResponse.json(
        { error: "retention_not_installed", detail: "Migration 20261182 functions are not installed live yet." },
        { status: 503 },
      );
    }
    console.error("[retention-prune] failed:", msg);
    return NextResponse.json({ error: "retention_failed" }, { status: 500 });
  }
}
