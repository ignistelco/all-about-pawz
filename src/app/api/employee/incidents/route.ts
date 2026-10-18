import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// ============================================================================
// /api/employee/incidents — SA-138 Add Incident Report.
//
//   GET  → incident reports filed BY the signed-in employee (newest first).
//   POST → { severity, description, action_taken?, appointment_id?,
//            pet_id? } inserts a crm_staff_incident_reports row.
//          severity is the table's own vocabulary: low|medium|high|critical.
//          When an appointment is named it must be assigned to the caller,
//          and the pet defaults to that appointment's first pet.
// ============================================================================

const SEVERITIES = ["low", "medium", "high", "critical"];

async function resolveStaff(client: any, tenant: string, userId: string | null) {
  if (userId) {
    const s = await client.query(
      `SELECT id::text AS id, user_id::text AS user_id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
      [tenant, userId],
    );
    if (s.rows[0]) return s.rows[0];
  }
  return null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staff = await resolveStaff(client, tenant, userId);
      if (!staff) return NextResponse.json({ incidents: [] });
      const r = await client.query(
        `SELECT i.id::text AS id, i.severity, i.description, i.action_taken,
                i.appointment_id::text AS appointment_id, i.pet_id::text AS pet_id,
                i.created_at::text AS created_at,
                a.appointment_number,
                p.name AS pet_name
           FROM public.crm_staff_incident_reports i
           LEFT JOIN public.crm_appointments a ON a.id = i.appointment_id
           LEFT JOIN public.crm_pets p ON p.id = i.pet_id
          WHERE i.tenant_id = $1 AND i.staff_id = $2::uuid
          ORDER BY i.created_at DESC
          LIMIT 100`,
        [tenant, staff.id],
      );
      return NextResponse.json({ incidents: r.rows });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/incidents GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load incidents" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const severity = String(body?.severity || "low");
  const description = String(body?.description || "").trim();
  const actionTaken = String(body?.action_taken || "").trim().slice(0, 2000) || null;
  const appointmentId = body?.appointment_id ? String(body.appointment_id) : null;
  const userId = await employeeUserId(body?.user_id ? String(body.user_id) : null);

  if (!SEVERITIES.includes(severity)) {
    return NextResponse.json({ error: `severity must be one of ${SEVERITIES.join(", ")}` }, { status: 400 });
  }
  if (!description) {
    return NextResponse.json({ error: "A description of the incident is required" }, { status: 400 });
  }
  if (description.length > 4000) {
    return NextResponse.json({ error: "Description is too long (4000 characters max)" }, { status: 400 });
  }
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staff = await resolveStaff(client, tenant, userId);
      if (!staff) return NextResponse.json({ error: "No staff profile is linked to your login" }, { status: 404 });

      let petId: string | null = body?.pet_id ? String(body.pet_id) : null;
      if (appointmentId) {
        const appt = await client.query(
          `SELECT (SELECT ap.pet_id::text FROM public.crm_appointment_pets ap
                     WHERE ap.appointment_id = a.id LIMIT 1) AS pet_id
             FROM public.crm_appointments a
            WHERE a.id = $1::uuid AND a.tenant_id = $2 AND a.assigned_groomer_id = $3::uuid`,
          [appointmentId, tenant, staff.id],
        );
        if (appt.rows.length === 0) {
          return NextResponse.json({ error: "Appointment not found or not assigned to you" }, { status: 404 });
        }
        petId = petId || appt.rows[0].pet_id || null;
      }

      const ins = await client.query(
        `INSERT INTO public.crm_staff_incident_reports
           (id, tenant_id, staff_id, appointment_id, pet_id, severity, description, action_taken, created_by, created_at)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8::uuid, now())
         RETURNING id::text AS id, created_at::text AS created_at`,
        // created_by FKs to crm_staff.id (same landmine as the notes route).
        [tenant, staff.id, appointmentId, petId, severity, description, actionTaken, staff.id],
      );
      // Admin reflection (employee audit 2026-10-17): before this, an
      // employee-filed incident landed in a table NO admin surface read —
      // the §5.1 M13 leg went nowhere. The filing now writes the audit
      // trail the admin audit viewer reads (best-effort: the filing
      // stands even if the audit insert fails), and admins read the
      // reports themselves via GET /api/admin/crm/staff/incidents.
      try {
        await client.query(
          `INSERT INTO public.crm_audit_log (id, tenant_id, actor_user_id, actor_staff_id, entity_type, entity_id, action, after_data, occurred_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, 'crm_staff_incident_reports', $4::uuid, 'incident_reported', $5::jsonb, now())`,
          [tenant, staff.user_id || null, staff.id, ins.rows[0].id, JSON.stringify({ severity, appointmentId, petId })],
        );
      } catch { /* audit is best-effort; the incident itself is filed */ }
      return NextResponse.json({ ok: true, incident: ins.rows[0] }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/incidents POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to file incident report" }, { status: 500 });
  }
}
