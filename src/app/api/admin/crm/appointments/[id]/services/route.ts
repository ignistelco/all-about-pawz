import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg, platformAudit } from "@/lib/crm/enterprise";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/crm/appointments/[id]/services — add a real service
// (public.crm_services) to an existing appointment. Body: { service_id }.
// Inserts the crm_appointment_services row at the service's stored price
// and adds it to the appointment's subtotal / total / outstanding math —
// the same row shape the appointment-creation path writes.
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("customers", "write");
  if (gate) return gate;
  const { id: appointmentId } = await ctx.params;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const serviceId = String(body?.service_id || "");
  if (!serviceId) return NextResponse.json({ error: "service_id is required" }, { status: 400 });

  const result = await withPg(async (client) => {
    const tenant = resolveTenantId(req);
    const appt = await client.query(
      `SELECT id, subtotal, total, amount_paid FROM public.crm_appointments WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenant, appointmentId],
    );
    if (!appt.rows[0]) return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
    const svc = await client.query(
      `SELECT id, name, default_price::float8 AS price, default_duration_minutes FROM public.crm_services WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
      [tenant, serviceId],
    );
    if (!svc.rows[0]) return NextResponse.json({ error: "Service not found" }, { status: 404 });
    const price = Number(svc.rows[0].price) || 0;

    await client.query("BEGIN");
    try {
      const ins = await client.query(
        `INSERT INTO public.crm_appointment_services
           (tenant_id, appointment_id, service_id, quantity, duration_minutes, unit_price, total, status)
         VALUES ($1, $2::uuid, $3::uuid, 1, $4, $5, $5, 'scheduled')
         RETURNING id::text AS id`,
        [tenant, appointmentId, serviceId, svc.rows[0].default_duration_minutes ?? null, price],
      );
      if (!ins.rows[0]) { await client.query("ROLLBACK").catch(() => {}); return NextResponse.json({ error: "Service link could not be created" }, { status: 500 }); }
      const newSubtotal = Number(appt.rows[0].subtotal || 0) + price;
      const newTotal = Number(appt.rows[0].total || 0) + price;
      const newOutstanding = Math.max(0, newTotal - Number(appt.rows[0].amount_paid || 0));
      await client.query(
        `UPDATE public.crm_appointments SET subtotal = $2, total = $3, outstanding_amount = $4, updated_at = now() WHERE tenant_id = $1 AND id = $5::uuid`,
        [tenant, newSubtotal, newTotal, newOutstanding, appointmentId],
      );
      try {
        await client.query("SAVEPOINT audit_sp");
        await platformAudit(client, { action: "crm.appointment.service_added", targetType: "crm_appointment", targetId: appointmentId, actorRole: "admin", metadata: { serviceId, serviceName: svc.rows[0].name, price } });
        await client.query("RELEASE SAVEPOINT audit_sp");
      } catch { await client.query("ROLLBACK TO SAVEPOINT audit_sp").catch(() => {}); }
      await client.query("COMMIT");
      return NextResponse.json({ ok: true, id: ins.rows[0].id, serviceName: svc.rows[0].name, price, total: newTotal, outstanding: newOutstanding }, { status: 201 });
    } catch (e: any) {
      await client.query("ROLLBACK").catch(() => {});
      return NextResponse.json({ error: e?.message }, { status: 500 });
    }
  });
  return result ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 });
}
