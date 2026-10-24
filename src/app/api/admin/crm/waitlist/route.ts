import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg, platformAudit } from "@/lib/crm/enterprise";

// GET /api/admin/crm/waitlist — the REAL waitlist queue (crm_waitlist),
// enriched with the customer / pet / service / location / groomer names the
// row actually references. Only active queue states are returned
// ('waiting' | 'offered' — the crm_waitlist status CHECK vocabulary);
// converted rows land in 'booked', removed rows in 'cancelled'.
export async function GET(req: NextRequest) {
  const g = await requireModuleApi("customers", "read"); if (g) return g;
  return withPg(async (c) => {
    const r = await c.query(
      `SELECT w.id::text, w.customer_id::text, w.pet_id::text, w.service_id::text,
              w.location_id::text, w.preferred_groomer_id::text,
              w.priority, w.status, w.notes, w.requested_start_at, w.requested_end_at,
              w.expires_at, w.created_at,
              NULLIF(trim(COALESCE(cu.first_name, '') || ' ' || COALESCE(cu.last_name, '')), '') AS customer_name,
              cu.email AS customer_email, cu.phone AS customer_phone,
              p.name AS pet_name, p.breed AS pet_breed,
              sv.name AS service_name,
              l.name AS location_name,
              COALESCE(s.display_name, NULLIF(trim(COALESCE(s.first_name, '') || ' ' || COALESCE(s.last_name, '')), '')) AS groomer_name
         FROM public.crm_waitlist w
         LEFT JOIN public.crm_customers cu ON cu.id = w.customer_id AND cu.tenant_id = w.tenant_id
         LEFT JOIN public.crm_pets p ON p.id = w.pet_id AND p.tenant_id = w.tenant_id
         LEFT JOIN public.crm_services sv ON sv.id = w.service_id AND sv.tenant_id = w.tenant_id
         LEFT JOIN public.crm_locations l ON l.id = w.location_id AND l.tenant_id = w.tenant_id
         LEFT JOIN public.crm_staff s ON s.id = w.preferred_groomer_id
        WHERE w.tenant_id = $1 AND w.status IN ('waiting', 'offered')
        ORDER BY w.priority DESC, w.created_at ASC`,
      [resolveTenantId(req)],
    );
    return NextResponse.json({ waitlist: r.rows, data: r.rows, total: r.rows.length });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 })).catch((e) => NextResponse.json({ error: e?.message }, { status: 500 }));
}

export async function POST(req: NextRequest) {
  const g = await requireModuleApi("customers", "write"); if (g) return g;
  let body: any; try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  return withPg(async (c) => {
    await c.query("BEGIN");
    try {
      // crm_waitlist.status CHECK allows waiting|offered|booked|expired|cancelled
      // only — the old insert used 'pending', which the constraint rejects.
      const ins = await c.query("INSERT INTO public.crm_waitlist (tenant_id, customer_id, pet_id, service_id, priority, status, notes, requested_start_at) VALUES ($1, $2, $3, $4, $5, 'waiting', $6, $7) RETURNING id::text", [resolveTenantId(req), body.customerId || body.customer_id || null, body.petId || body.pet_id || null, body.serviceId || body.service_id || null, body.priority || 5, body.notes || null, body.requestedStartAt || body.requested_start_at || null]);
      if (!ins.rows[0]) { await c.query("ROLLBACK").catch(() => {}); return NextResponse.json({ error: "Waitlist entry could not be created" }, { status: 500 }); }
      try { await c.query("SAVEPOINT audit_sp"); await platformAudit(c, { action: "crm.waitlist.added", targetType: "crm_waitlist", targetId: ins.rows[0].id, actorRole: "admin", metadata: { customerId: body.customerId || body.customer_id } }); await c.query("RELEASE SAVEPOINT audit_sp"); } catch { await c.query("ROLLBACK TO SAVEPOINT audit_sp").catch(() => {}); }
      await c.query("COMMIT");
      return NextResponse.json({ id: ins.rows[0].id }, { status: 201 });
    } catch (e: any) { await c.query("ROLLBACK").catch(() => {}); return NextResponse.json({ error: e?.message }, { status: 500 }); }
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 })).catch((e) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
