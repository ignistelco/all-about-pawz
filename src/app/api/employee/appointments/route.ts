import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { accrueCommissionsForAppointment, runnerFromClient } from "@/lib/crm/commissions";
import { employeeUserId } from "@/lib/employee/staff";
import { sendEmail } from "@/lib/email";
import { pickupReadyHtml, thankYouHtml } from "@/lib/email/templates/appointments";

// GET /api/employee/appointments — appointments assigned to the logged-in groomer.
// Resolves the groomer via crm_staff.user_id matched to the session user.
// The session is the identity authority (employeeUserId): identity comes
// ONLY from the session user id. A client-supplied staff_id was previously
// honoured as the identity and let a caller read — and transition, with
// commission accrual — another groomer's appointments; no client ever
// sent it, so it is gone (employee audit 2026-10-17, the same fix applied
// across the /api/employee routes).
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));

  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      // Resolve the staff ID: direct, or via the linked auth user.
      let resolvedStaffId: string | null = null;
      let resolvedStaffRole: string | null = null;
      if (!resolvedStaffId && userId) {
        const s = await client.query(
          `SELECT id::text, role FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId]
        );
        resolvedStaffId = s.rows[0]?.id || null;
        resolvedStaffRole = s.rows[0]?.role ?? null;
      }
      if (!resolvedStaffId) {
        return NextResponse.json({ appointments: [], total: 0 });
      }

      const r = await client.query(
        `SELECT a.id::text, a.appointment_number, a.starts_at, a.ends_at, a.status,
                a.pickup_notification_sent_at,
                a.deposit_amount, a.subtotal, a.total, a.amount_paid, a.customer_notes,
                c.id::text AS customer_id, c.first_name, c.last_name, c.phone, c.email,
                (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                   JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                  WHERE ap.appointment_id = a.id) AS pet_names,
                (SELECT string_agg(sv.name, ', ') FROM public.crm_appointment_services aps
                   JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                  WHERE aps.appointment_id = a.id) AS service_names,
                (SELECT COALESCE(string_agg(DISTINCT substring(h.reason FROM 'Groomer portal sub-step: (.+)$'), ', '), '')
                   FROM public.crm_appointment_status_history h
                  WHERE h.appointment_id = a.id AND h.tenant_id = a.tenant_id
                    AND h.reason LIKE 'Groomer portal sub-step:%') AS sub_steps_done
         FROM public.crm_appointments a
         LEFT JOIN public.crm_customers c ON c.id = a.customer_id
         WHERE a.tenant_id = $1 AND a.assigned_groomer_id = $2::uuid
           AND a.status NOT IN ('cancelled', 'no_show')
         ORDER BY a.starts_at ASC
         LIMIT 200`,
        [tenant, resolvedStaffId]
      );

      return NextResponse.json({
        appointments: r.rows.map((row: any) => ({
          ...row,
          sub_steps_done: row.sub_steps_done
            ? String(row.sub_steps_done).split(", ").filter(Boolean)
            : [],
        })),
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
  check_in: { to: "checked_in", tsCol: "checked_in_at", from: ["scheduled", "confirmed", "precheck", "rescheduled", "assigned", "waiting_checkin", "deposit_paid"] },
  in_service: { to: "in_service", tsCol: "started_at", from: ["checked_in"] },
  hold: { to: "hold", tsCol: null, from: ["checked_in", "in_service"] },
  resume: { to: "in_service", tsCol: null, from: ["hold"] },
  complete: { to: "completed", tsCol: "completed_at", from: ["in_service", "checked_in", "hold"] },
};

// Grooming sub-steps (B.7.3) — the designed in-service checklist (Wash
// Complete, Trimming In Progress, Nails Manicure Completed, Groomer Notes
// Completed). The DB status enum has no home for them (B.1 ruling): a
// sub-step is recorded as a status-history row naming the step while the
// appointment stays in_service — the same history-reason pattern the admin
// actions route uses. Never a parallel status store.
const SUB_STEPS: Record<string, string> = {
  wash_complete: "Wash Complete",
  trimming_in_progress: "Trimming In Progress",
  nails_complete: "Nails Manicure Completed",
  notes_complete: "Groomer Notes Completed",
};

// Message steps (employee tree 4.2.7 / 4.2.10) — real send actions, not
// checklist ticks: 4.2.7 publishes the appointment's grooming photos
// (crm_grooming_photos.customer_visible) in one act; 4.2.10 sends the
// standalone thank-you email and records ONLY when the send lands. Both
// record in the same status-history reason pattern as the sub-steps, so
// the GET read-back (sub_steps_done) and the page chips treat them like
// every other step.
const IMAGES_SENT_LABEL = "Images Sent";
const THANK_YOU_LABEL = "Thank You Note & Images Sent";
const IMAGES_SENT_REASON = `Groomer portal sub-step: ${IMAGES_SENT_LABEL}`;
const THANK_YOU_REASON = `Groomer portal sub-step: ${THANK_YOU_LABEL}`;

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const appointmentId = body?.appointment_id ? String(body.appointment_id) : "";
  const action = body?.action ? String(body.action) : "";
  const userId = await employeeUserId(body?.user_id ? String(body.user_id) : null);

  const transition = TRANSITIONS[action];
  const subStepLabel = action === "sub_step" ? SUB_STEPS[String(body?.step || "")] : undefined;
  if (action === "sub_step" && !subStepLabel) {
    return NextResponse.json({ error: `step must be one of ${Object.keys(SUB_STEPS).join(", ")}` }, { status: 400 });
  }
  if (!appointmentId || (!transition && action !== "release" && action !== "sub_step" && action !== "send_images" && action !== "send_thank_you")) {
    return NextResponse.json({ error: "appointment_id and a valid action (check_in | in_service | hold | resume | complete | release | sub_step | send_images | send_thank_you) are required" }, { status: 400 });
  }
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      let resolvedStaffId: string | null = null;
      let resolvedStaffRole: string | null = null;
      if (!resolvedStaffId && userId) {
        const s = await client.query(
          `SELECT id::text, role FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
          [tenant, userId]
        );
        resolvedStaffId = s.rows[0]?.id || null;
        resolvedStaffRole = s.rows[0]?.role ?? null;
      }
      if (!resolvedStaffId) {
        return NextResponse.json({ error: "Groomer not found" }, { status: 404 });
      }

      const cur = await client.query(
        `SELECT status, pickup_notification_sent_at, customer_id::text AS customer_id FROM public.crm_appointments
          WHERE id = $1::uuid AND tenant_id = $2 AND assigned_groomer_id = $3::uuid`,
        [appointmentId, tenant, resolvedStaffId]
      );
      if (cur.rows.length === 0) {
        return NextResponse.json({ error: "Appointment not found or not assigned to you" }, { status: 404 });
      }
      const fromStatus = cur.rows[0].status as string;

      // M3: provider-lens capability + transition-matrix gate. The
      // appointment query above already enforces assigned-to-me (the
      // matrix's ◐ self condition for the provider lens), so self is
      // evidenced here by construction. Capability: the staff role
      // must map to a defined role holding commitment.transition
      // (groomer, salon hats — an accountant staffer, who holds no
      // transition verb, is refused even when assigned). Matrix:
      //   check_in — booked-equivalence: precheck/held/assigned read
      //     as the scheduled row's ◐ self (same as the admin route);
      //   in_service — the matrix provider row, verbatim;
      //   hold/resume — flag acts (transitions.ts), not matrix moves;
      //   complete — the collapse exception: the provider who did the
      //     work finishes it in one act (in_service → ready →
      //     completed), with the front-desk release as the
      //     operator-visible ready moment.
      // The route's own from-lists still run after this gate (409s
      // unchanged); this gate only ADDS the capability/matrix refusal
      // (403), it never widens a from-list.
      {
        const { definedRolesForWord } = await import("@/lib/capabilities/guards");
        const { capabilitiesForRole } = await import("@/lib/capabilities/roles");
        const { checkCommitmentTransition, checkCommitmentFlagAction, normalizeTransitionState } = await import("@/lib/capabilities/transitions");
        const roles = definedRolesForWord(resolvedStaffRole, "employee");
        const holdsTransition = roles.some((r) => (capabilitiesForRole(r) as readonly string[]).includes("commitment.transition"));
        const capabilityDenied = (capability: string) =>
          NextResponse.json({ ok: false, error: `This actor does not hold ${capability}.`, code: "capability_denied", capability }, { status: 403 });
        if (transition) {
          if (!holdsTransition) return capabilityDenied("commitment.transition");
          const fromNorm = normalizeTransitionState(fromStatus);
          const toNorm = normalizeTransitionState(transition.to);
          let allowed = false;
          let reason = "";
          if (action === "hold" || action === "resume") {
            const v = checkCommitmentFlagAction(action as "hold" | "resume", "provider");
            allowed = v.allowed; reason = v.reason;
          } else if (action === "complete" && ["in_service", "checked_in", "hold"].includes(fromNorm)) {
            allowed = true; // complete-collapse (see header above)
          } else {
            const effectiveFrom = action === "check_in" && ["precheck", "held", "assigned"].includes(fromNorm) ? "scheduled" : fromNorm;
            const v = checkCommitmentTransition(effectiveFrom, toNorm, "provider", { isSelf: true });
            allowed = v.allowed; reason = v.reason;
          }
          if (!allowed) {
            return NextResponse.json(
              { ok: false, error: reason || "Move refused by the transition matrix.", code: "transition_denied", from: fromStatus, to: transition.to, lens: "provider" },
              { status: 403 },
            );
          }
        } else {
          const NON_TRANSITION_CAPABILITY: Record<string, string> = {
            release: "commitment.converse",
            sub_step: "fulfillment.amend",
            send_images: "commitment.converse",
            send_thank_you: "commitment.converse",
          };
          const needed = NON_TRANSITION_CAPABILITY[action];
          if (needed) {
            const holds = roles.some((r) => (capabilitiesForRole(r) as readonly string[]).includes(needed));
            if (!holds) return capabilityDenied(needed);
          }
        }
      }

      // RELEASE TO FRONT DESK (SA-131) — the groom is complete and the pet
      // is waiting at the desk. Not a status change: it stamps the pickup
      // notification column (the flow's own "customer notified" marker) and
      // records the handoff in the status history. Requires completed;
      // a second release is a conflict, not a silent re-stamp.
      if (action === "release") {
        if (fromStatus !== "completed") {
          return NextResponse.json(
            { error: `Cannot release an appointment in status "${fromStatus}" — complete the groom first` },
            { status: 409 }
          );
        }
        if (cur.rows[0].pickup_notification_sent_at) {
          return NextResponse.json(
            { error: "This appointment was already released to the front desk" },
            { status: 409 }
          );
        }
        await client.query(
          `UPDATE public.crm_appointments
              SET pickup_notification_sent_at = now(), updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant]
        );
        await client.query(
          `INSERT INTO public.crm_appointment_status_history
             (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::uuid, now(), $6)`,
          [tenant, appointmentId, fromStatus, fromStatus, resolvedStaffId, "Groomer portal: released to front desk"]
        );

        // The pickup notification the stamp names: the customer actually
        // gets told — a pickup-ready + thank-you email through the real
        // Resend pipeline (sendEmail also lands the in-app copy). A failed
        // send never un-releases the appointment; it is reported honestly
        // in the response, and the stamp records the handoff either way.
        let emailed = false;
        let emailError: string | null = null;
        const cust = await client.query(
          `SELECT c.email, c.first_name,
                  (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                     JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                    WHERE ap.appointment_id = a.id) AS pet_names,
                  (SELECT string_agg(sv.name, ', ') FROM public.crm_appointment_services aps
                     JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                    WHERE aps.appointment_id = a.id) AS service_names,
                  a.appointment_number, s.display_name AS groomer_name
             FROM public.crm_appointments a
             LEFT JOIN public.crm_customers c ON c.id = a.customer_id
             LEFT JOIN public.crm_staff s ON s.id = a.assigned_groomer_id
            WHERE a.id = $1::uuid AND a.tenant_id = $2`,
          [appointmentId, tenant],
        );
        const crow = cust.rows[0] || {};
        if (crow.email) {
          try {
            const petName = crow.pet_names ? String(crow.pet_names).split(", ")[0] : undefined;
            const res = await sendEmail({
              to: String(crow.email),
              customerId: cur.rows[0].customer_id || undefined,
              template: "appointment_pickup_ready",
              tenantId: tenant,
              relatedBookingId: appointmentId,
              subject: `${petName || "Your pet"} is ready for pickup — thank you!`,
              html: pickupReadyHtml({
                firstName: crow.first_name || "there",
                dogName: petName,
                service: crow.service_names || "grooming",
                date: new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }),
                bookingRef: crow.appointment_number || undefined,
                groomerName: crow.groomer_name || undefined,
              }),
            });
            emailed = !!res?.ok;
            if (!emailed) emailError = res?.error || "Email send failed";
          } catch (e: any) {
            emailError = e?.message || "Email send failed";
          }
        } else {
          emailError = "No customer email on this appointment";
        }
        return NextResponse.json({ ok: true, appointment_id: appointmentId, status: fromStatus, released: true, emailed, emailError });
      }

      // GROOMING SUB-STEP (B.7.3) — record one checklist step in the status
      // history. Only meaningful mid-service: the appointment must be
      // in_service (or checked_in for an early wash). Re-recording the
      // same step is a conflict, not a duplicate row.
      if (action === "sub_step") {
        if (fromStatus !== "in_service" && fromStatus !== "checked_in") {
          return NextResponse.json(
            { error: `Cannot record a grooming step for an appointment in status "${fromStatus}" — check the pet in and start service first` },
            { status: 409 }
          );
        }
        const reason = `Groomer portal sub-step: ${subStepLabel}`;
        const dup = await client.query(
          `SELECT 1 FROM public.crm_appointment_status_history
            WHERE tenant_id = $1 AND appointment_id = $2::uuid AND reason = $3 LIMIT 1`,
          [tenant, appointmentId, reason],
        );
        if (dup.rows.length > 0) {
          return NextResponse.json({ error: `"${subStepLabel}" is already recorded for this appointment` }, { status: 409 });
        }
        await client.query(
          `INSERT INTO public.crm_appointment_status_history
             (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::uuid, now(), $6)`,
          [tenant, appointmentId, fromStatus, fromStatus, resolvedStaffId, reason]
        );
        return NextResponse.json({ ok: true, appointment_id: appointmentId, status: fromStatus, sub_step: subStepLabel });
      }

      // IMAGES SENT (tree 4.2.7) — the deliberate publish act for the
      // appointment's grooming photos. Uploads land internal
      // (crm_grooming_photos.customer_visible = false); this step flips
      // every photo on the appointment visible in ONE act — that flag is
      // what the customer's Pet Gallery reads — and records the step in
      // the status history. Re-running is a conflict, like every sub-step.
      if (action === "send_images") {
        if (fromStatus !== "checked_in" && fromStatus !== "in_service" && fromStatus !== "completed") {
          return NextResponse.json(
            { error: `Cannot send images for an appointment in status "${fromStatus}" — check the pet in first` },
            { status: 409 }
          );
        }
        const dup = await client.query(
          `SELECT 1 FROM public.crm_appointment_status_history
            WHERE tenant_id = $1 AND appointment_id = $2::uuid AND reason = $3 LIMIT 1`,
          [tenant, appointmentId, IMAGES_SENT_REASON],
        );
        if (dup.rows.length > 0) {
          return NextResponse.json({ error: `"${IMAGES_SENT_LABEL}" is already recorded for this appointment` }, { status: 409 });
        }
        const upd = await client.query(
          `UPDATE public.crm_grooming_photos ph
              SET customer_visible = true
             FROM public.crm_grooming_records gr
            WHERE gr.id = ph.grooming_record_id AND gr.tenant_id = ph.tenant_id
              AND ph.tenant_id = $1 AND gr.appointment_id = $2::uuid
            RETURNING ph.id`,
          [tenant, appointmentId],
        );
        const sentCount = upd.rows.length;
        if (sentCount === 0) {
          return NextResponse.json(
            { error: "No photos to send for this appointment yet — upload photos first" },
            { status: 409 }
          );
        }
        await client.query(
          `INSERT INTO public.crm_appointment_status_history
             (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::uuid, now(), $6)`,
          [tenant, appointmentId, fromStatus, fromStatus, resolvedStaffId, IMAGES_SENT_REASON]
        );
        return NextResponse.json({ ok: true, appointment_id: appointmentId, status: fromStatus, images_sent: sentCount });
      }

      // THANK YOU NOTE & IMAGES SENT (tree 4.2.10) — a standalone
      // thank-you email on its own template (appointment_thank_you),
      // separate from the pickup email fused into 'release' above (which
      // is untouched). The step IS the email: the status-history row is
      // written only after the send lands, so a failed send never marks
      // the step done — it is reported in the response instead (release
      // can stamp first because its stamp records a physical handoff;
      // here there is nothing to record but the send itself). Requires
      // the groom complete and Images Sent done first: the note points
      // the customer at those now-visible photos.
      if (action === "send_thank_you") {
        if (fromStatus !== "completed") {
          return NextResponse.json(
            { error: `Cannot send a thank-you note for an appointment in status "${fromStatus}" — complete the groom first` },
            { status: 409 }
          );
        }
        const dup = await client.query(
          `SELECT 1 FROM public.crm_appointment_status_history
            WHERE tenant_id = $1 AND appointment_id = $2::uuid AND reason = $3 LIMIT 1`,
          [tenant, appointmentId, THANK_YOU_REASON],
        );
        if (dup.rows.length > 0) {
          return NextResponse.json({ error: "The thank-you note was already sent for this appointment" }, { status: 409 });
        }
        const img = await client.query(
          `SELECT 1 FROM public.crm_appointment_status_history
            WHERE tenant_id = $1 AND appointment_id = $2::uuid AND reason = $3 LIMIT 1`,
          [tenant, appointmentId, IMAGES_SENT_REASON],
        );
        if (img.rows.length === 0) {
          return NextResponse.json(
            { error: `Send the visit images first — the thank-you note points your customer to them (step: ${IMAGES_SENT_LABEL})` },
            { status: 409 }
          );
        }
        const cust = await client.query(
          `SELECT c.email, c.first_name,
                  (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
                     JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
                    WHERE ap.appointment_id = a.id) AS pet_names,
                  (SELECT string_agg(sv.name, ', ') FROM public.crm_appointment_services aps
                     JOIN public.crm_services sv ON sv.id = aps.service_id AND sv.tenant_id = a.tenant_id
                    WHERE aps.appointment_id = a.id) AS service_names,
                  (SELECT count(*)::int FROM public.crm_grooming_photos ph
                     JOIN public.crm_grooming_records gr ON gr.id = ph.grooming_record_id AND gr.tenant_id = ph.tenant_id
                    WHERE ph.tenant_id = a.tenant_id AND gr.appointment_id = a.id AND ph.customer_visible) AS image_count,
                  a.appointment_number, s.display_name AS groomer_name
             FROM public.crm_appointments a
             LEFT JOIN public.crm_customers c ON c.id = a.customer_id
             LEFT JOIN public.crm_staff s ON s.id = a.assigned_groomer_id
            WHERE a.id = $1::uuid AND a.tenant_id = $2`,
          [appointmentId, tenant],
        );
        const crow = cust.rows[0] || {};
        if (!crow.email) {
          return NextResponse.json(
            { ok: false, emailed: false, emailError: "No customer email on this appointment", error: "No customer email on this appointment — the thank-you note was not sent and the step was not recorded" },
            { status: 502 }
          );
        }
        let emailed = false;
        let emailError: string | null = null;
        try {
          const petName = crow.pet_names ? String(crow.pet_names).split(", ")[0] : undefined;
          const res = await sendEmail({
            to: String(crow.email),
            customerId: cur.rows[0].customer_id || undefined,
            template: "appointment_thank_you",
            tenantId: tenant,
            relatedBookingId: appointmentId,
            subject: `Thank you! ${petName ? petName + "'s" : "Your pet's"} visit photos are ready`,
            html: thankYouHtml({
              firstName: crow.first_name || "there",
              dogName: petName,
              service: crow.service_names || "grooming",
              date: new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }),
              bookingRef: crow.appointment_number || undefined,
              groomerName: crow.groomer_name || undefined,
              imageCount: Number(crow.image_count || 0),
            }),
          });
          emailed = !!res?.ok;
          if (!emailed) emailError = res?.error || "Email send failed";
        } catch (e: any) {
          emailError = e?.message || "Email send failed";
        }
        if (!emailed) {
          return NextResponse.json(
            { ok: false, appointment_id: appointmentId, emailed: false, emailError, error: `Thank-you email failed to send (${emailError}) — the step was not recorded` },
            { status: 502 }
          );
        }
        await client.query(
          `INSERT INTO public.crm_appointment_status_history
             (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::uuid, now(), $6)`,
          [tenant, appointmentId, fromStatus, fromStatus, resolvedStaffId, THANK_YOU_REASON]
        );
        return NextResponse.json({ ok: true, appointment_id: appointmentId, status: fromStatus, thank_you_sent: true, emailed: true });
      }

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
        [tenant, appointmentId, fromStatus, transition.to, resolvedStaffId, `Groomer portal: ${action}`]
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
