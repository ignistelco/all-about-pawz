import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { accrueCommissionsForAppointment, runnerFromClient } from "@/lib/crm/commissions";

// GET /api/employee/appointments — appointments assigned to the logged-in groomer.
// Resolves the groomer via crm_staff.user_id matched to the session user.
// For now, accepts ?staff_id directly (the groomer portal passes it from session).
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const staffId = searchParams.get("staff_id");
  const userId = searchParams.get("user_id");

  if (!staffId && !userId) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      // Resolve the staff ID: direct, or via the linked auth user.
      let resolvedStaffId: string | null = staffId;
      if (!resolvedStaffId && userId) {
        const s = await client.query(
          `SELECT id::text FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId]
        );
        resolvedStaffId = s.rows[0]?.id || null;
      }
      if (!resolvedStaffId) {
        return NextResponse.json({ appointments: [], total: 0 });
      }

      const r = await client.query(
        `SELECT a.id::text, a.appointment_number, a.starts_at, a.ends_at, a.status,
                a.deposit_amount, a.subtotal, a.total, a.amount_paid, a.customer_notes,
                c.id::text AS customer_id, c.first_name, c.last_name, c.phone, c.email,
                (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                   JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                  WHERE ap.appointment_id = a.id) AS pet_names,
                (SELECT string_agg(sv.name, ', ') FROM public.crm_appointment_services aps
                   JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                  WHERE aps.appointment_id = a.id) AS service_names
         FROM public.crm_appointments a
         LEFT JOIN public.crm_customers c ON c.id = a.customer_id
         WHERE a.tenant_id = $1 AND a.assigned_groomer_id = $2::uuid
           AND a.status NOT IN ('cancelled', 'no_show')
         ORDER BY a.starts_at ASC
         LIMIT 200`,
        [tenant, resolvedStaffId]
      );

      return NextResponse.json({
        appointments: r.rows,
        total: r.rows.length,
        staff_id: resolvedStaffId,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/appointments]", e.message);
    return NextResponse.json({ error: e.message || "Failed to fetch appointments" }, { status: 500 });
  }
}

// Groomer lifecycle transitions — same status values + timestamp columns the
// admin actions route uses (check_in → checked_in_at, in_service →
// started_at, complete → completed_at), scoped to appointments assigned to
// the signed-in groomer, with the transition recorded in
// crm_appointment_status_history.
const TRANSITIONS: Record<string, { to: string; tsCol: string | null; from: string[] }> = {
  check_in: { to: "checked_in", tsCol: "checked_in_at", from: ["scheduled", "confirmed", "precheck", "rescheduled"] },
  in_service: { to: "in_service", tsCol: "started_at", from: ["checked_in"] },
  complete: { to: "completed", tsCol: "completed_at", from: ["in_service", "checked_in"] },
};

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const appointmentId = body?.appointment_id ? String(body.appointment_id) : "";
  const action = body?.action ? String(body.action) : "";
  const staffId = body?.staff_id ? String(body.staff_id) : null;
  const userId = body?.user_id ? String(body.user_id) : null;

  const transition = TRANSITIONS[action];
  if (!appointmentId || !transition) {
    return NextResponse.json({ error: "appointment_id and a valid action (check_in | in_service | complete) are required" }, { status: 400 });
  }
  if (!staffId && !userId) {
    return NextResponse.json({ error: "staff_id or user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      let resolvedStaffId: string | null = staffId;
      let staffUserId: string | null = userId;
      if (!resolvedStaffId && userId) {
        const s = await client.query(
          `SELECT id::text, user_id::text FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId]
        );
        resolvedStaffId = s.rows[0]?.id || null;
        staffUserId = s.rows[0]?.user_id || userId;
      }
      if (!resolvedStaffId) {
        return NextResponse.json({ error: "Groomer not found" }, { status: 404 });
      }

      const cur = await client.query(
        `SELECT status FROM public.crm_appointments
          WHERE id = $1::uuid AND tenant_id = $2 AND assigned_groomer_id = $3::uuid`,
        [appointmentId, tenant, resolvedStaffId]
      );
      if (cur.rows.length === 0) {
        return NextResponse.json({ error: "Appointment not found or not assigned to you" }, { status: 404 });
      }
      const fromStatus = cur.rows[0].status as string;
      if (!transition.from.includes(fromStatus)) {
        return NextResponse.json(
          { error: `Cannot ${action} an appointment in status "${fromStatus}"` },
          { status: 409 }
        );
      }

      const tsUpdate = transition.tsCol ? `, ${transition.tsCol} = now()` : "";
      await client.query(
        `UPDATE public.crm_appointments SET status = $1, updated_at = now()${tsUpdate}
          WHERE id = $2::uuid AND tenant_id = $3`,
        [transition.to, appointmentId, tenant]
      );
      await client.query(
        `INSERT INTO public.crm_appointment_status_history
           (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::uuid, now(), $6)`,
        [tenant, appointmentId, fromStatus, transition.to, staffUserId || resolvedStaffId, `Groomer portal: ${action}`]
      );

      // Commission accrual — completing the appointment earns commission
      // for commission-paid groomers at the rate on their staff profile.
      // Best-effort: an accrual failure never fails the completion itself.
      let commission: unknown = undefined;
      if (transition.to === "completed") {
        try {
          commission = await accrueCommissionsForAppointment(
            runnerFromClient(client), tenant, appointmentId, "employee_portal_complete",
          );
        } catch (e) {
          console.error("[employee/appointments] commission accrual failed:", e instanceof Error ? e.message : e);
        }
      }

      return NextResponse.json({ ok: true, appointment_id: appointmentId, status: transition.to, ...(commission ? { commission } : {}) });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[groomer/appointments PATCH]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update appointment" }, { status: 500 });
  }
}
