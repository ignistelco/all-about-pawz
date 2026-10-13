import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// GET /api/admin/disputes — real dispute list from commerce_disputes.
// Honest empty state when none exist (no mock data).
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("accounting", "read");
  if (gate) return gate;
  const tenant = resolveTenantId(req);
  const rows = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT d.id, d.dispute_number, d.reason, d.status, d.amount, d.currency,
              d.opened_at, d.responded_at, d.due_at,
              p.id AS payment_id
         FROM public.commerce_disputes d
         LEFT JOIN public.commerce_payments p ON p.id = d.payment_id AND p.tenant_id = d.tenant_id
        WHERE d.tenant_id = $1
        ORDER BY d.opened_at DESC NULLS LAST
        LIMIT 100`,
      [tenant]
    );
    return rows;
  });
  return NextResponse.json({ disputes: rows ?? [] });
}
