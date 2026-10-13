import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

const STATUSES = ["open", "investigating", "resolved"];

// PATCH /api/admin/ai-ops/incidents/[id] -> move incident status
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireModuleApi("ai_ops", "write");
  if (denied) return denied;
  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({}));
  const status = String(b.status || "").trim();
  if (!STATUSES.includes(status)) {
    return NextResponse.json({ error: `status must be one of: ${STATUSES.join(", ")}` }, { status: 400 });
  }
  const tenant = resolveTenantId(req);
  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `UPDATE public.ai_incidents SET status = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid RETURNING id, status`,
        [tenant, id, status]
      );
      return rows[0] || null;
    });
    if (out === null) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if (!out) return NextResponse.json({ error: "incident not found" }, { status: 404 });
    return NextResponse.json({ incident: out });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "ai incident update failed" }, { status: 500 });
  }
}
