import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { accrueCommissionsForAppointment, runnerFromClient } from "@/lib/crm/commissions";
import { applyBookingFee, type BookingFeeResult } from "@/lib/crm/booking-fees";
import { sendAppointmentCanceled, sendAppointmentRescheduled } from "@/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/modules/appointments/[id] — one appointment on the §7.2
// scoped surface: GET the front-desk detail, PATCH the front-desk actions.
//
// GATE: the same 'appointments' grant as the day book — read to view,
// write and above to act ('owner' staff = full). The appointment is read
// and written with the tenant as a predicate; another location's
// appointment is a 404, not a leak.
//
// ACTIONS mirror the platform's existing appointment machinery — no new
// write shapes are invented here:
//   - Status transitions use the native pipeline's vocabulary and guards
//     (src/app/api/employee/appointments TRANSITIONS: check_in,
//     in_service, hold, resume, complete — same FROM sets, same timestamp
//     columns), plus the admin face's confirm / no_show / cancel over the
//     same status CHECK vocabulary. Every transition writes the native
//     status-history row (gen_random_uuid(), tenant, appointment,
//     from_status, to_status, changed_by = the acting staff member,
//     reason "Front desk: <action>" or the caller's stated reason).
//   - Completing accrues the groomer's commission through the shared
//     accrual, exactly as the native completion does (best-effort).
//   - no_show / cancel run the tenant's booking-fee enforcement through
//     the shared applyBookingFee, exactly as the admin actions do
//     (best-effort; the outcome rides in the response) — a front-desk
//     cancel never bypasses the location's fee rules — and cancel sends
//     the same branded cancellation email the admin action sends.
//   - reschedule is the admin action's shape: new slot + status
//     'rescheduled' + a history row naming the new time + the branded
//     reschedule email.
//   - add_note writes the admin face's follow-up note store (crm_notes,
//     note_type 'appointment'), with the acting staff member as author.
// The groomer's own sub-steps, release, and thank-you pipeline (§4.2)
// are NOT here — they belong to the native surface and its gate.
// ============================================================================

const MODULE_CODE = "appointments";

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Appointments area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

const APPT_SELECT = `
  SELECT a.id::text AS id, a.appointment_number, a.starts_at, a.ends_at, a.status,
         a.starts_at::text AS starts_at_text,
         a.deposit_amount::float8 AS deposit_amount, a.subtotal::float8 AS subtotal,
         a.tax_total::float8 AS tax_total, a.total::float8 AS total,
         a.amount_paid::float8 AS amount_paid, a.outstanding_amount::float8 AS outstanding_amount,
         a.customer_notes, a.internal_notes, a.cancellation_reason, a.no_show_reason,
         a.service_type_confirmed, a.payment_method_confirmed,
         a.checked_in_at, a.started_at, a.completed_at, a.reminder_sent_at,
         a.pickup_notification_sent_at, a.processed_payment_sent_at, a.thank_you_sent_at,
         a.customer_id::text AS customer_id, a.source_appointment_id,
         NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS customer_name,
         c.email AS customer_email, COALESCE(c.phone, c.mobile_phone) AS customer_phone,
         (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
            JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
           WHERE ap.appointment_id = a.id) AS pet_names,
         (SELECT string_agg(sv.name, ', ') FROM public.crm_appointment_services aps
            JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
           WHERE aps.appointment_id = a.id) AS service_names,
         (SELECT COALESCE(s.display_name, NULLIF(trim(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')), ''))
            FROM public.crm_staff s WHERE s.id = a.assigned_groomer_id) AS groomer_name,
         (SELECT l.name FROM public.crm_locations l WHERE l.id = a.location_id) AS location_name
    FROM public.crm_appointments a
    LEFT JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
   WHERE a.id = $1::uuid AND a.tenant_id = $2`;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const r = await client.query(APPT_SELECT, [id, tenant]);
      const appt = r.rows[0];
      if (!appt) {
        return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
      }

      const [services, pets, history, notes] = await Promise.all([
        client.query(
          `SELECT sv.name, aps.quantity, aps.unit_price::float8 AS unit_price,
                  aps.total::float8 AS total, aps.status
             FROM public.crm_appointment_services aps
             JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = aps.tenant_id
            WHERE aps.appointment_id = $1::uuid AND aps.tenant_id = $2
            ORDER BY sv.name`,
          [id, tenant],
        ),
        client.query(
          `SELECT p.name, p.breed FROM public.crm_appointment_pets ap
             JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = ap.tenant_id
            WHERE ap.appointment_id = $1::uuid AND ap.tenant_id = $2
            ORDER BY ap.sequence_no NULLS LAST, p.name`,
          [id, tenant],
        ),
        client.query(
          `SELECT h.from_status, h.to_status, h.reason, h.changed_at,
                  (SELECT COALESCE(s.display_name, NULLIF(trim(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')), ''))
                     FROM public.crm_staff s WHERE s.id = h.changed_by) AS changed_by_name
             FROM public.crm_appointment_status_history h
            WHERE h.appointment_id = $1::uuid AND h.tenant_id = $2
            ORDER BY h.changed_at ASC`,
          [id, tenant],
        ),
        client.query(
          `SELECT n.id::text AS id, n.body, n.note_type, n.created_at,
                  (SELECT COALESCE(s.display_name, NULLIF(trim(COALESCE(s.first_name,'') || ' ' || COALESCE(s.last_name,'')), ''))
                     FROM public.crm_staff s WHERE s.id = n.created_by) AS author_name
             FROM public.crm_notes n
            WHERE n.appointment_id = $1::uuid AND n.tenant_id = $2
            ORDER BY n.created_at ASC`,
          [id, tenant],
        ),
      ]);

      const { starts_at_text, source_appointment_id, ...pub } = appt;
      return NextResponse.json({
        appointment: pub,
        services: services.rows,
        pets: pets.rows,
        history: history.rows,
        notes: notes.rows,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/appointments/[id] GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load appointment" }, { status: 500 });
  }
}

// Status transitions — check_in / in_service / hold / resume / complete
// carry the native pipeline's FROM sets verbatim; confirm / no_show /
// cancel are the admin face's remaining front-desk verbs, guarded to the
// pre-terminal states. Timestamp columns match both faces.
const TRANSITIONS: Record<string, { to: string; tsCol: string | null; from: string[] }> = {
  check_in: { to: "checked_in", tsCol: "checked_in_at", from: ["scheduled", "confirmed", "precheck", "rescheduled", "assigned", "waiting_checkin", "deposit_paid"] },
  in_service: { to: "in_service", tsCol: "started_at", from: ["checked_in"] },
  hold: { to: "hold", tsCol: null, from: ["checked_in", "in_service"] },
  resume: { to: "in_service", tsCol: null, from: ["hold"] },
  complete: { to: "completed", tsCol: "completed_at", from: ["in_service", "checked_in", "hold"] },
  confirm: { to: "confirmed", tsCol: null, from: ["precheck", "deposit_paid", "scheduled", "assigned", "rescheduled"] },
  no_show: { to: "no_show", tsCol: null, from: ["precheck", "deposit_paid", "scheduled", "assigned", "waiting_checkin", "confirmed", "rescheduled"] },
  cancel: { to: "cancelled", tsCol: null, from: ["precheck", "deposit_paid", "scheduled", "assigned", "waiting_checkin", "confirmed", "rescheduled", "checked_in", "hold"] },
};

const TERMINAL = ["completed", "cancelled", "no_show"];

const clean = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
};

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const userId = await employeeUserId(
    typeof body.user_id === "string" ? body.user_id : new URL(req.url).searchParams.get("user_id"),
  );
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const action = String(body.action || "");
  const transition = TRANSITIONS[action];
  if (!transition && action !== "reschedule" && action !== "add_note") {
    return NextResponse.json(
      { error: "action must be one of check_in | in_service | hold | resume | complete | confirm | no_show | cancel | reschedule | add_note" },
      { status: 400 },
    );
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const cur = await client.query(APPT_SELECT, [id, tenant]);
      const appt = cur.rows[0];
      if (!appt) {
        return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
      }
      const fromStatus = appt.status as string;

      // ── ADD NOTE — the admin face's follow-up note store (crm_notes). ──
      if (action === "add_note") {
        const noteBody = clean(body.body);
        if (!noteBody) {
          return NextResponse.json({ error: "A note body is required" }, { status: 400 });
        }
        const ins = await client.query(
          `INSERT INTO public.crm_notes (id, tenant_id, customer_id, appointment_id, note_type, body, is_pinned, created_by)
           SELECT gen_random_uuid(), $1, customer_id, $2::uuid, 'appointment', $3, false, $4::uuid
             FROM public.crm_appointments WHERE id = $2::uuid AND tenant_id = $1
           RETURNING id::text AS id`,
          [tenant, id, noteBody, gate.staffId],
        );
        if (!ins.rows[0]) {
          return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
        }
        return NextResponse.json({ ok: true, appointment_id: id, noteId: ins.rows[0].id });
      }

      // ── RESCHEDULE — the admin action's shape: slot moves, status
      // becomes 'rescheduled', the history row names the new time. ──
      if (action === "reschedule") {
        if (TERMINAL.includes(fromStatus)) {
          return NextResponse.json(
            { error: `Cannot reschedule an appointment in status "${fromStatus}"` },
            { status: 409 },
          );
        }
        const newStartsAt = clean(body.starts_at);
        if (!newStartsAt || Number.isNaN(Date.parse(newStartsAt))) {
          return NextResponse.json({ error: "starts_at (ISO timestamp) is required" }, { status: 400 });
        }
        const newEndsAt = clean(body.ends_at);
        if (newEndsAt && Number.isNaN(Date.parse(newEndsAt))) {
          return NextResponse.json({ error: "ends_at must be an ISO timestamp" }, { status: 400 });
        }
        await client.query(
          `UPDATE public.crm_appointments
              SET starts_at = $1::timestamptz,
                  ends_at = COALESCE($2::timestamptz, ends_at),
                  status = 'rescheduled',
                  updated_at = now()
            WHERE id = $3::uuid AND tenant_id = $4`,
          [newStartsAt, newEndsAt, id, tenant],
        );
        await client.query(
          `INSERT INTO public.crm_appointment_status_history
             (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, 'rescheduled', $4::uuid, now(), $5)`,
          [tenant, id, fromStatus, gate.staffId, `Rescheduled to ${newStartsAt}`],
        );
        // The branded reschedule confirmation (old → new) — the admin
        // action sends it fire-and-forget; a mail failure never unmoves
        // the appointment and is only logged.
        if (appt.customer_email) {
          const old = new Date(appt.starts_at_text as string);
          const next = new Date(newStartsAt);
          const dayFmt = (d: Date) =>
            d.toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long", month: "long", day: "numeric" });
          const timeFmt = (d: Date) =>
            d.toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
          void sendAppointmentRescheduled({
            customerId: appt.customer_id || undefined,
            email: String(appt.customer_email),
            ownerName: appt.customer_name || "",
            dogName: appt.pet_names || null,
            service: appt.service_names || "Grooming appointment",
            oldDate: dayFmt(old),
            oldTime: timeFmt(old),
            date: dayFmt(next),
            time: timeFmt(next),
            bookingId: id,
          }).catch((e: any) => console.error("[employee/modules/appointments reschedule email]", e?.message));
        }
        return NextResponse.json({ ok: true, appointment_id: id, status: "rescheduled" });
      }

      // ── STATUS TRANSITIONS ──
      if (!transition!.from.includes(fromStatus)) {
        return NextResponse.json(
          { error: `Cannot ${action} an appointment in status "${fromStatus}"` },
          { status: 409 },
        );
      }
      const reason = clean(body.reason);
      const params: unknown[] = [transition!.to, id, tenant];
      let extraSet = "";
      if (transition!.tsCol) extraSet += `, ${transition!.tsCol} = now()`;
      if (action === "no_show") {
        params.push(reason);
        extraSet += `, no_show_reason = $${params.length}`;
      }
      if (action === "cancel") {
        params.push(reason);
        extraSet += `, cancellation_reason = $${params.length}`;
      }
      await client.query(
        `UPDATE public.crm_appointments SET status = $1, updated_at = now()${extraSet}
          WHERE id = $2::uuid AND tenant_id = $3`,
        params,
      );
      await client.query(
        `INSERT INTO public.crm_appointment_status_history
           (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::uuid, now(), $6)`,
        [tenant, id, fromStatus, transition!.to, gate.staffId, reason ?? `Front desk: ${action}`],
      );

      // Commission accrual on completion — the same shared accrual the
      // native pipeline and the admin action run. Best-effort: an
      // accrual failure never fails the completion itself.
      let commission: unknown = undefined;
      if (transition!.to === "completed") {
        try {
          commission = await accrueCommissionsForAppointment(
            runnerFromClient(client), tenant, id, "employee_front_desk_complete",
          );
        } catch (e) {
          console.error("[employee/modules/appointments] commission accrual failed:", e instanceof Error ? e.message : e);
        }
      }

      // Booking-fee enforcement on no-show / cancel — the tenant's own
      // rules through the shared machinery, as the admin action applies
      // them. Best-effort like the admin's: the status change stands and
      // the outcome rides in the response.
      let bookingFee: BookingFeeResult | null = null;
      if (action === "no_show" || action === "cancel") {
        try {
          bookingFee = await applyBookingFee({
            tenantId: tenant,
            appointmentId: id,
            customerId: appt.customer_id || null,
            appointmentNumber: appt.appointment_number || null,
            startsAt: (appt.starts_at_text as string) || null,
            sourceAppointmentId: appt.source_appointment_id || null,
            kind: action === "no_show" ? "no_show" : "late_cancellation",
          });
        } catch (e: any) {
          console.error("[employee/modules/appointments] booking fee failed:", e?.message);
          bookingFee = {
            applied: false,
            kind: action === "no_show" ? "no_show" : "late_cancellation",
            fee: 0,
            reason: `fee failed: ${e?.message || "unknown"}`,
          };
        }
      }

      // The branded cancellation email — the admin action sends it
      // fire-and-forget; a mail failure never un-cancels the appointment.
      if (action === "cancel" && appt.customer_email) {
        const when = new Date(appt.starts_at_text as string);
        void sendAppointmentCanceled({
          customerId: appt.customer_id || undefined,
          email: String(appt.customer_email),
          ownerName: appt.customer_name || "",
          dogName: appt.pet_names || null,
          service: appt.service_names || "Grooming appointment",
          date: when.toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long", month: "long", day: "numeric" }),
          time: when.toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }),
          reason,
          canceledBy: "salon",
          bookingId: id,
        }).catch((e: any) => console.error("[employee/modules/appointments cancel email]", e?.message));
      }

      return NextResponse.json({
        ok: true,
        appointment_id: id,
        status: transition!.to,
        ...(commission ? { commission } : {}),
        ...(bookingFee ? { bookingFee } : {}),
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/appointments/[id] PATCH]", e.message);
    return NextResponse.json({ error: e.message || "Failed to update appointment" }, { status: 500 });
  }
}
