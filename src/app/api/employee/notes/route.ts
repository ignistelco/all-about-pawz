import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// /api/employee/notes — SA-09 Add Groomer Notes, employee side.
//
//   GET  → notes attached to appointments assigned to the signed-in
//          employee (newest first), with appointment + pet context.
//   POST → { appointment_id, body } — writes a crm_notes row
//          (note_type 'appointment') on an appointment assigned to the caller.
//          Ownership is checked against assigned_groomer_id: a groomer
//          cannot annotate someone else's appointment (404, same as the
//          appointments route).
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
  const userId = await employeeUserId(searchParams.get("user_id"));
  const staffParam = searchParams.get("staff_id");
  if (!userId && !staffParam) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaffId(client, tenant, userId, staffParam);
      if (!staffId) return NextResponse.json({ notes: [] });
      const r = await client.query(
        `SELECT n.id::text AS id, n.body, n.note_type, n.is_pinned, n.created_at::text AS created_at,
                n.appointment_id::text AS appointment_id,
                a.appointment_number, a.starts_at::text AS appointment_starts_at,
                c.first_name, c.last_name,
                (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                   JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                  WHERE ap.appointment_id = a.id) AS pet_names
           FROM public.crm_notes n
           JOIN public.crm_appointments a ON a.id = n.appointment_id AND a.tenant_id = n.tenant_id
           LEFT JOIN public.crm_customers c ON c.id = a.customer_id
          WHERE n.tenant_id = $1 AND a.assigned_groomer_id = $2::uuid
          ORDER BY n.created_at DESC
          LIMIT 100`,
        [tenant, staffId],
      );
      return NextResponse.json({ notes: r.rows });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/notes GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load notes" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const appointmentId = body?.appointment_id ? String(body.appointment_id) : "";
  const text = String(body?.body || "").trim();
  const userId = await employeeUserId(body?.user_id ? String(body.user_id) : null);
  const staffParam = body?.staff_id ? String(body.staff_id) : null;
  if (!appointmentId || !text) {
    return NextResponse.json({ error: "appointment_id and a non-empty note body are required" }, { status: 400 });
  }
  if (text.length > 4000) {
    return NextResponse.json({ error: "Note is too long (4000 characters max)" }, { status: 400 });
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

      // crm_notes.created_by FKs to crm_staff.id — the staff id, never the
      // auth user id (an auth-id value violates the FK and the insert dies).
      const createdBy = staffId;

      const ins = await client.query(
        `INSERT INTO public.crm_notes
           (id, tenant_id, customer_id, pet_id, appointment_id, created_by, note_type, body, is_pinned, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'appointment', $6, false, now(), now())
         RETURNING id::text AS id, created_at::text AS created_at`,
        [tenant, appt.rows[0].customer_id, appt.rows[0].pet_id || null, appointmentId, createdBy, text],
      );
      return NextResponse.json({ ok: true, note: ins.rows[0] }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/notes POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to save note" }, { status: 500 });
  }
}
