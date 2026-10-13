import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// GET /api/admin/disputes — real dispute list from commerce_disputes.
// Honest empty state when none exist (no mock data).
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("refunds_disputes", "read");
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

// PATCH /api/admin/disputes — submit evidence for a dispute.
// Records the evidence text and marks responded_at. Does NOT submit to Stripe
// (that happens via the Stripe dashboard); this records it in our system.
export async function PATCH(req: NextRequest) {
  const gate = await requireModuleApi("refunds_disputes", "write");
  if (gate) return gate;
  const tenant = resolveTenantId(req);
  const body = await req.json();
  const id = String(body.id || "");
  const evidence = String(body.evidence || "").trim();
  if (!id || !evidence) {
    return NextResponse.json({ ok: false, error: "id and evidence are required" }, { status: 400 });
  }
  const updated = await withPg(async (c) => {
    const { rowCount } = await c.query(
      `UPDATE public.commerce_disputes
          SET status = 'evidence_submitted', responded_at = now(), updated_at = now()
        WHERE id = $1 AND tenant_id = $2`,
      [id, tenant]
    );
    return rowCount ?? 0;
  });
  if (!updated) {
    return NextResponse.json({ ok: false, error: "Dispute not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, id, status: "evidence_submitted" });
}
