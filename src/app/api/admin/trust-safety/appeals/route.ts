import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// GET /api/admin/trust-safety/appeals -> real appeals queue
export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("trust_safety", "read");
  if (denied) return denied;
  const sp = req.nextUrl.searchParams;
  const tenant = resolveTenantId(req);
  const status = (sp.get("status") || "").trim();

  try {
    const out = await withPg(async (c) => {
      const conds = ["a.tenant_id = $1"];
      const params: any[] = [tenant];
      if (status && status !== "all") {
        params.push(status);
        conds.push(`a.status = $${params.length}`);
      }
      const { rows } = await c.query(
        `SELECT a.id, a.tenant_id, a.seller_id, a.violation_id, a.status, a.appeal_text, a.created_at,
                s.business_name AS seller_name,
                v.violation_type AS violation_type
           FROM public.seller_appeals a
           LEFT JOIN public.sellers s ON s.id = a.seller_id AND s.tenant_id = a.tenant_id
           LEFT JOIN public.seller_violations v ON v.id = a.violation_id AND v.tenant_id = a.tenant_id
          WHERE ${conds.join(" AND ")}
          ORDER BY a.created_at DESC LIMIT 200`,
        params
      );
      return { appeals: rows };
    });
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "appeals list failed" }, { status: 500 });
  }
}

// PATCH /api/admin/trust-safety/appeals -> approve or deny an appeal
export async function PATCH(req: NextRequest) {
  const denied = await requireModuleApi("trust_safety", "write");
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "");
  const status = String(body.status || "");
  if (!id || !["approved", "denied", "pending"].includes(status)) {
    return NextResponse.json({ error: "id and valid status (approved|denied|pending) required" }, { status: 400 });
  }
  const tenant = resolveTenantId(req);

  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `UPDATE public.seller_appeals SET status = $1 WHERE id = $2::uuid AND tenant_id = $3 RETURNING id, status, violation_id`,
        [status, id, tenant]
      );
      // If approved, also resolve the underlying violation
      if (rows[0] && status === "approved" && rows[0].violation_id) {
        await c.query(
          `UPDATE public.seller_violations SET status = 'dismissed' WHERE id = $1::uuid AND tenant_id = $2`,
          [rows[0].violation_id, tenant]
        );
      }
      return { updated: rows.length > 0, appeal: rows[0] || null };
    });
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "appeal update failed" }, { status: 500 });
  }
}
