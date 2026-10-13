import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { getActorIdFromRequest } from "@/lib/quick-actions/audit";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET /api/admin/trust-safety/investigations -> real investigations list
export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("trust_safety", "read");
  if (denied) return denied;
  const sp = req.nextUrl.searchParams;
  const tenant = resolveTenantId(req);
  const status = (sp.get("status") || "").trim();

  try {
    const out = await withPg(async (c) => {
      const conds = ["i.tenant_id = $1"];
      const params: any[] = [tenant];
      if (status && status !== "all") {
        params.push(status);
        conds.push(`i.status = $${params.length}`);
      }
      const { rows } = await c.query(
        `SELECT i.id, i.tenant_id, i.seller_id, i.status, i.priority, i.findings, i.notes,
                i.violation_id, i.investigator_id, i.created_at, i.updated_at,
                s.display_name AS seller_name
           FROM public.seller_investigations i
           LEFT JOIN public.sellers s ON s.id = i.seller_id AND s.tenant_id = i.tenant_id
          WHERE ${conds.join(" AND ")}
          ORDER BY i.created_at DESC LIMIT 200`,
        params
      );
      return { investigations: rows };
    });
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "investigations list failed" }, { status: 500 });
  }
}

// PATCH /api/admin/trust-safety/investigations -> update investigation status/findings
export async function PATCH(req: NextRequest) {
  const denied = await requireModuleApi("trust_safety", "write");
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const tenant = resolveTenantId(req);
  const sets: string[] = [];
  const params: any[] = [tenant, id];
  if (body.status) {
    params.push(String(body.status));
    sets.push(`status = $${params.length}`);
  }
  if (body.findings !== undefined) {
    params.push(body.findings === null ? null : String(body.findings));
    sets.push(`findings = $${params.length}`);
  }
  if (body.priority !== undefined) {
    params.push(body.priority === null ? null : String(body.priority));
    sets.push(`priority = $${params.length}`);
  }
  if (body.notes !== undefined) {
    params.push(body.notes === null ? null : String(body.notes));
    sets.push(`notes = $${params.length}`);
  }
  if (!sets.length) return NextResponse.json({ error: "nothing to update" }, { status: 400 });
  sets.push("updated_at = now()");
  const actorId = await getActorIdFromRequest(req).catch(() => null);
  const ipAddress = requestIp(req);
  const changedFields = ["status", "findings", "priority", "notes"].filter(
    (k) => (body as Record<string, unknown>)[k] !== undefined
  );

  try {
    const out = await withPg(async (c) => {
      const { rows: before } = await c.query(
        `SELECT seller_id, status, priority FROM public.seller_investigations
          WHERE tenant_id = $1 AND id = $2::uuid`,
        [tenant, id]
      );
      const { rows } = await c.query(
        `UPDATE public.seller_investigations SET ${sets.join(", ")}
          WHERE tenant_id = $1 AND id = $2::uuid RETURNING id, status, priority, updated_at`,
        params
      );
      if (rows[0]) {
        await writeSellerAudit(c, {
          tenantId: tenant, sellerId: before[0]?.seller_id ?? null, actorId, ipAddress,
          action: "investigation.updated", entityType: "seller_investigation", entityId: id,
          beforeState: { status: before[0]?.status ?? null, priority: before[0]?.priority ?? null },
          afterState: { status: rows[0].status, priority: rows[0].priority, fields: changedFields },
        });
      }
      return { updated: rows.length > 0, investigation: rows[0] || null };
    });
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "investigation update failed" }, { status: 500 });
  }
}
