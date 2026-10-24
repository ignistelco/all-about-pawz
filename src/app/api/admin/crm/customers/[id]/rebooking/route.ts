import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg, platformAudit } from "@/lib/crm/enterprise";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/crm/customers/[id]/rebooking — save a next-visit
// recommendation for the customer (the Grooming History tab's
// "Recommend Next Visit"). [id] is the CRM customer id
// (crm_customers.id); the profile passes its known CRM link.
// Body: { pet_id?, recommended_date (YYYY-MM-DD), reason? }
// Writes a real crm_rebooking_recommendations row, status 'open'
// (the table's CHECK vocabulary).
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("customers", "write");
  if (gate) return gate;
  const { id: customerId } = await ctx.params;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const recommendedDate = String(body?.recommended_date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(recommendedDate)) {
    return NextResponse.json({ error: "recommended_date (YYYY-MM-DD) is required" }, { status: 400 });
  }
  const petId = body?.pet_id ? String(body.pet_id) : null;
  const reason = body?.reason ? String(body.reason) : null;

  const result = await withPg(async (client) => {
    const tenant = resolveTenantId(req);
    const cust = await client.query(
      `SELECT id FROM public.crm_customers WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenant, customerId],
    );
    if (!cust.rows[0]) return NextResponse.json({ error: "Customer not found for this tenant" }, { status: 404 });
    await client.query("BEGIN");
    try {
      const ins = await client.query(
        `INSERT INTO public.crm_rebooking_recommendations
           (tenant_id, customer_id, pet_id, recommended_date, reason, status)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::date, $5, 'open')
         RETURNING id::text AS id`,
        [tenant, customerId, petId, recommendedDate, reason],
      );
      if (!ins.rows[0]) { await client.query("ROLLBACK").catch(() => {}); return NextResponse.json({ error: "Rebooking recommendation could not be created" }, { status: 500 }); }
      try {
        await client.query("SAVEPOINT audit_sp");
        await platformAudit(client, { action: "crm.rebooking.recommended", targetType: "crm_customer", targetId: customerId, actorRole: "admin", metadata: { recommendedDate, petId } });
        await client.query("RELEASE SAVEPOINT audit_sp");
      } catch { await client.query("ROLLBACK TO SAVEPOINT audit_sp").catch(() => {}); }
      await client.query("COMMIT");
      return NextResponse.json({ ok: true, id: ins.rows[0].id, recommended_date: recommendedDate }, { status: 201 });
    } catch (e: any) {
      await client.query("ROLLBACK").catch(() => {});
      return NextResponse.json({ error: e?.message }, { status: 500 });
    }
  });
  return result ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 });
}
