import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// I2/I3 · Search event recording. The header search beacons two moments:
// a submitted search (query + how many product results it was shown) and
// a result click (query + the result's href). Events land in
// public.search_events (migration 20261090), the store the I2/I3 admin
// analytics read. No identity is recorded — the query, the surface, the
// count, the click target. Recording is best-effort by design: a failed
// write answers 202 and never breaks the shopper's search.

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}));
  const query = String(b.query || "").trim().slice(0, 200);
  if (!query) return NextResponse.json({ error: "query is required" }, { status: 400 });
  const surface = String(b.surface || "header").slice(0, 40) || "header";
  const resultCount =
    b.result_count === null || b.result_count === undefined
      ? null
      : Math.max(0, Math.min(100000, Math.trunc(Number(b.result_count)) || 0));
  const clickedRef = b.clicked_ref ? String(b.clicked_ref).slice(0, 500) : null;
  const tenant = resolveTenantId(req);
  try {
    await withPg(async (c) => {
      await c.query(
        `INSERT INTO public.search_events (tenant_id, query, surface, result_count, clicked_ref)
         VALUES ($1, $2, $3, $4, $5)`,
        [tenant, query, surface, resultCount, clickedRef]
      );
    });
    return NextResponse.json({ recorded: true }, { status: 202 });
  } catch {
    return NextResponse.json({ recorded: false }, { status: 202 });
  }
}
