import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { getActorIdFromRequest } from "@/lib/quick-actions/audit";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

const STATUSES = ["active", "deprecated", "experimental"];

// PATCH /api/admin/ai-ops/models/[id] -> set model status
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
  const actorId = await getActorIdFromRequest(req).catch(() => null);
  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `UPDATE public.ai_models SET status = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid RETURNING id, status`,
        [tenant, id, status]
      );
      if (rows[0]) {
        await writeSellerAudit(c, {
          tenantId: tenant,
          actorId,
          action: "ai_model.status_changed",
          entityType: "ai_model",
          entityId: id,
          afterState: { status },
          ipAddress: requestIp(req),
        });
      }
      return rows[0] || null;
    });
    if (out === null) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if (!out) return NextResponse.json({ error: "model not found" }, { status: 404 });
    return NextResponse.json({ model: out });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "ai model update failed" }, { status: 500 });
  }
}
