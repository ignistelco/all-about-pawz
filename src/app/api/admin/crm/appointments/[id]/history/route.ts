import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgQuery } from "@/lib/pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/crm/appointments/[id]/history — the appointment's REAL
// status history (crm_appointment_status_history), newest first. The
// detail view's Service Timeline tab reads this; an appointment with no
// recorded transitions returns an honest empty list.
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("appointments", "read");
  if (gate) return gate;
  const { id } = await ctx.params;
  const tenant = resolveTenantId(req);
  try {
    const rows = await pgQuery(
      `SELECT h.id::text, h.from_status, h.to_status, h.reason, h.changed_at,
              COALESCE(s.display_name, NULLIF(trim(COALESCE(s.first_name, '') || ' ' || COALESCE(s.last_name, '')), '')) AS changed_by_name
         FROM public.crm_appointment_status_history h
         LEFT JOIN public.crm_staff s ON s.id = h.changed_by
        WHERE h.appointment_id = $1::uuid AND h.tenant_id = $2
        ORDER BY h.changed_at DESC
        LIMIT 100`,
      [id, tenant],
    );
    return NextResponse.json({ data: rows, history: rows, total: rows.length });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load status history" }, { status: 500 });
  }
}
