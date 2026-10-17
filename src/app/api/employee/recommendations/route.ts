import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// /api/employee/recommendations — SA-130 Recommend Products.
//
//   GET  ?appointment_id → recommendations already made on the appointment.
//   POST { appointment_id, product_name, catalog_item_id?, reason? }
//        → inserts a crm_product_recommendations row (status 'open' —
//          the live CHECK allows open|presented|accepted|declined|
//          purchased|expired; there is no 'pending' status)
//          for the appointment's customer + pet, recommended_by = the
//          caller's staff record. The appointment must be assigned to the
//          caller. When a catalog item is picked, its stored name wins
//          over the free-text name so the record matches the catalog.
// ============================================================================

async function resolveStaffId(client: any, tenant: string, userId: string | null, staffId: string | null) {
  if (staffId) return staffId;
  if (userId) {
    const s = await client.query(
      `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
      [tenant, userId],
    );
    return s.rows[0]?.id || null;
  }
  return null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const appointmentId = searchParams.get("appointment_id");
  const userId = await employeeUserId(searchParams.get("user_id"));
  const staffParam = searchParams.get("staff_id");
  if (!appointmentId) {
    return NextResponse.json({ error: "appointment_id required" }, { status: 400 });
  }
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaffId(client, tenant, userId, staffParam);
      if (!staffId) return NextResponse.json({ recommendations: [] });
      const own = await client.query(
        `SELECT 1 FROM public.crm_appointments
          WHERE id = $1::uuid AND tenant_id = $2 AND assigned_groomer_id = $3::uuid`,
        [appointmentId, tenant, staffId],
      );
      if (own.rows.length === 0) return NextResponse.json({ recommendations: [] });
      const r = await client.query(
        `SELECT id::text AS id, product_name, catalog_item_id::text AS catalog_item_id,
                reason, status, created_at::text AS created_at
           FROM public.crm_product_recommendations
          WHERE tenant_id = $1 AND appointment_id = $2::uuid
          ORDER BY created_at DESC`,
        [tenant, appointmentId],
      );
      return NextResponse.json({ recommendations: r.rows });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/recommendations GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load recommendations" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const appointmentId = body?.appointment_id ? String(body.appointment_id) : "";
  const catalogItemId = body?.catalog_item_id ? String(body.catalog_item_id) : null;
  const productName = String(body?.product_name || "").trim();
  const reason = String(body?.reason || "").trim().slice(0, 1000) || null;
  const userId = await employeeUserId(body?.user_id ? String(body.user_id) : null);
  const staffParam = body?.staff_id ? String(body.staff_id) : null;
  if (!appointmentId || (!productName && !catalogItemId)) {
    return NextResponse.json({ error: "appointment_id and a product (name or catalog item) are required" }, { status: 400 });
  }
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaffId(client, tenant, userId, staffParam);
      if (!staffId) return NextResponse.json({ error: "Groomer not found" }, { status: 404 });

      const appt = await client.query(
        `SELECT a.customer_id::text AS customer_id,
                (SELECT ap.pet_id::text FROM public.crm_appointment_pets ap
                  WHERE ap.appointment_id = a.id LIMIT 1) AS pet_id
           FROM public.crm_appointments a
          WHERE a.id = $1::uuid AND a.tenant_id = $2 AND a.assigned_groomer_id = $3::uuid`,
        [appointmentId, tenant, staffId],
      );
      if (appt.rows.length === 0) {
        return NextResponse.json({ error: "Appointment not found or not assigned to you" }, { status: 404 });
      }

      let name = productName;
      if (catalogItemId) {
        const item = await client.query(
          `SELECT name FROM public.commerce_catalog_items WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, catalogItemId],
        );
        if (item.rows.length === 0) {
          return NextResponse.json({ error: "Catalog item not found" }, { status: 400 });
        }
        name = String(item.rows[0].name || productName);
      }
      if (!name) {
        return NextResponse.json({ error: "A product name is required" }, { status: 400 });
      }

      const ins = await client.query(
        `INSERT INTO public.crm_product_recommendations
           (id, tenant_id, customer_id, pet_id, appointment_id, catalog_item_id, product_name,
            recommended_by, reason, status, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7::uuid, $8, 'open', now(), now())
         RETURNING id::text AS id, product_name, status, created_at::text AS created_at`,
        [tenant, appt.rows[0].customer_id, appt.rows[0].pet_id || null, appointmentId, catalogItemId, name, staffId, reason],
      );
      return NextResponse.json({ ok: true, recommendation: ins.rows[0] }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/recommendations POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to save recommendation" }, { status: 500 });
  }
}
