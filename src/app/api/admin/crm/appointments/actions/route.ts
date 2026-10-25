// ---------------------------------------------------------------------------
// /api/admin/crm/appointments/actions/route.ts
//
// Appointment pipeline quick actions — the status/operation handlers that
// the GlobalCommandPalette dispatches to via mutationKey: 'appointment:actions',
// including assign_groomer (partner → employee assignment).
//
// CHECK constraint on crm_appointments.status allows (M4):
//   precheck | deposit_paid | scheduled | assigned | waiting_checkin |
//   confirmed | checked_in | in_service | hold | completed | no_show |
//   cancelled | rescheduled | ready | held | draft | expired
// The pre-M4 values stay in the CHECK for old rows and old readers, but
// they are NOT states anymore: deposit_paid is a money fact, waiting_checkin
// is derived (now() vs starts_at), hold is held. The live STATUS_MAP below
// never writes them; the archived map keeps them for the record.
//
// Every handler:
//   1. Strips the module prefix (apt_check_in → check_in)
//   2. Runs a real UPDATE/INSERT against crm_appointments
//   3. INSERTs into crm_appointment_status_history (from_status + to_status)
//   4. Appends to crm_audit_log via auditAction()
//
// M3 GUARD (DOCX §7.4 / §3.3 — replaces the old module-only gate):
//   0. requireCapabilityApi("commitment.transition", module
//      "appointments" write): the actor must hold the capability AND
//      work in the appointments module. Denial is the OLD shape (401,
//      "Admin sign-in required.") — the shape requireModuleApi denied
//      with — so a previously-denied actor still fails identically.
//   0b. Per-action capability + transition-matrix check (below):
//      STATUS_MAP moves are verdicts from lib/capabilities/
//      transitions.ts across every lens the actor holds (a salon
//      admin holds manager + operator hats; either hat allowing is
//      allowing). Matrix denials are 403 { code: "transition_denied" }
//      — a NEW shape, because the old route never checked transitions
//      at all. Non-status acts carry their own capability
//      (reschedule/assign/amend → commitment.amend, duplicate →
//      commitment.draft, messages → commitment.converse, payments →
//      money.settle/verify); their denials are 403
//      { code: "capability_denied" }.
//   Intake exceptions (documented, operator/manager/platform only):
//      confirm writes the legacy 'confirmed' flag, not a machine move;
//      the 'assigned' write is a relation act; and moving an EARLY
//      (pre-service) booking back to precheck/scheduled is an intake
//      correction, not a pipeline move — the matrix governs the
//      service pipeline (scheduled → checked_in → in_service → ready
//      → completed) and its terminals, and never lets a started visit
//      regress to intake. The lens projector (M2) is untouched: this
//      route decides allow/deny, lenses decide what anyone sees.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { guardPayloadIds, guardRequiredFields } from "@/lib/quick-actions/validate";
import { resolveTenantId } from "@/lib/admin-api";
import {
  resolveCapabilityActor,
  actorTransitionLenses,
  actorHasCapability,
  requireCapabilityApi,
  type CapabilityActor,
} from "@/lib/capabilities/guards";
import {
  checkCommitmentTransition,
  checkCommitmentFlagAction,
  normalizeTransitionState,
  type LensAudience,
} from "@/lib/capabilities/transitions";
import { pgExec, pgQuery, pgQueryStrict } from "@/lib/pg";
import { auditAction, getActorIdFromRequest, logCustomerNote } from "@/lib/quick-actions/audit";
import { sendAppointmentCanceled, sendAppointmentRescheduled, sendAppointmentReminder } from "@/lib/email";
import { accrueCommissionsForAppointment, runnerFromPool } from "@/lib/crm/commissions";
import { applyBookingFee, type BookingFeeResult } from "@/lib/crm/booking-fees";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Existence reads in this route must NOT inherit pgQuery's soft-failure
// semantics ([] on error): under a stalled pooler the empty result was
// reported to the desk as "Appointment not found" / "Staff member not
// found" for records that exist (observed live 2026-10-25 — requests
// hanging ~60s returned false 404s; the identical call at ~1s returned
// the correct transition verdict). A failed existence read surfaces as
// 503 with nothing changed — the straight-line rule: a read succeeds or
// it throws, it never disguises a failure as an empty result.
async function mustRead<T>(text: string, params: unknown[]): Promise<T[] | null> {
  try {
    return await pgQueryStrict<T>(text, params);
  } catch {
    return null;
  }
}

function dbUnavailable() {
  return NextResponse.json(
    { ok: false, error: "Database unavailable — nothing was changed." },
    { status: 503 },
  );
}

// ---------------------------------------------------------------------------
// Customer email context for an appointment — joins the CRM record to the
// customer + pets (+ the originating wizard booking for service details).
// ---------------------------------------------------------------------------
interface ApptEmailContext {
  email: string | null;
  firstName: string;
  ownerName: string;
  dogName: string | null;
  service: string;
  size: string | null;
  dateLabel: string;
  timeLabel: string | null;
}

async function apptEmailContext(appointmentId: string, tenant: string){
  const rows = await pgQuery<{
    starts_at: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    booking_service: string | null;
    booking_size: string | null;
    dog_name: string | null;
    pet_names: string | null;
  }>(
    `SELECT a.starts_at,
            c.first_name, c.last_name, c.email,
            b.service AS booking_service, b.size AS booking_size, b."dogName" AS dog_name,
            (SELECT string_agg(p.name, ', ') FROM public.crm_appointment_pets ap
               JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = a.tenant_id
              WHERE ap.appointment_id = a.id) AS pet_names
       FROM public.crm_appointments a
       LEFT JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
       LEFT JOIN public.bookings b ON b.id::text = a.source_appointment_id
      WHERE a.id = $1::uuid AND a.tenant_id = $2`,
    [appointmentId, tenant],
  );
  const r = rows[0];
  if (!r) return null;
  const startsAt = r.starts_at ? new Date(r.starts_at) : null;
  return {
    email: r.email || null,
    firstName: (r.first_name || "").trim(),
    ownerName: [r.first_name, r.last_name].filter(Boolean).join(" ").trim(),
    dogName: r.dog_name || r.pet_names || null,
    service: r.booking_service || "Grooming appointment",
    size: r.booking_size || null,
    dateLabel: startsAt
      ? startsAt.toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long", month: "long", day: "numeric" })
      : "your appointment",
    timeLabel: startsAt
      ? startsAt.toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" })
      : null,
  };
}

export async function POST(req: NextRequest) {
  const tenant = resolveTenantId(req);
  // M3: capability + module gate (see header). The actor is resolved
  // once here and reused for every per-action check below.
  const capActor: CapabilityActor | null = await resolveCapabilityActor();
  const gate = await requireCapabilityApi("commitment.transition", {
    module: "appointments",
    level: "write",
    tenantId: tenant,
    actor: capActor,
  });
  if (gate) return gate;
  const actorLenses: LensAudience[] = capActor ? actorTransitionLenses(capActor) : [];
  const transitionDenied = (from: string, to: string, reason: string) =>
    NextResponse.json(
      { ok: false, error: reason, code: "transition_denied", from, to, lens: actorLenses.join(",") || null },
      { status: 403 },
    );
  const capabilityDenied = (capability: string) =>
    NextResponse.json(
      { ok: false, error: `This actor does not hold ${capability}.`, code: "capability_denied", capability },
      { status: 403 },
    );

  let action = "";
  let payload: Record<string, unknown> = {};
  let actorId: string | null = null;
  let ip: string | null = null;

  try {
    const body = await req.json();
    action = String(body.action || "");
    payload = body.payload ?? body;
    delete (payload as Record<string, unknown>).action;
    const idGuard = guardPayloadIds(payload);
    if (idGuard) return idGuard;
    const reqGuard = guardRequiredFields(action, payload);
    if (reqGuard) return reqGuard;
    actorId = await getActorIdFromRequest(req);
    ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  } catch (e) {
    return NextResponse.json({ error: `Invalid request body: ${e instanceof Error ? e.message : "unknown"}` }, { status: 400 });
  }

  // Normalize action names: hooks send prefixed actions ("apt_check_in"),
  // older UI code sends unprefixed ("check_in"). Only strip KNOWN prefixes —
  // the old greedy /^[a-z]+_/ stripped "check_" from "check_in" → "in",
  // silently breaking every unprefixed status transition.
  const shortAction = action.replace(/^(apt|appt|appointment|crm)_/, "");

  // changed_by on crm_appointment_status_history is FK'd to crm_staff
  // (tenant_id, changed_by) — the session actor is an auth user id, which is
  // never a staff id, so passing it straight through violated the FK on
  // every admin-driven action. pgExec swallows the error, so the
  // appointment flipped while its history row silently never landed (50
  // history rows live, 0 with an actor). Resolve to the actor's staff row
  // when one exists; otherwise NULL, which the FK permits.
  let historyActorId: string | null = null;
  if (actorId && /^[0-9a-f-]{36}$/i.test(actorId)) {
    try {
      const staffRows = await pgQuery<{ id: string }>(
        `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
        [tenant, actorId],
      );
      historyActorId = staffRows[0]?.id ?? null;
    } catch {
      historyActorId = null;
    }
  }

  try {
    // ───────────────────────────────────────────────────────────────────
    // STATUS CHANGE HANDLERS — flip crm_appointments.status + record
    // the transition in crm_appointment_status_history.
    // ───────────────────────────────────────────────────────────────────

    // Map of action → new status (must match the CHECK enum exactly).
    // -----------------------------------------------------------------
    // @deprecated (M4, archived — NOT deleted, standing no-deletion rule).
    // STATUS_MAP_ARCHIVED_M4 is the pre-M4 map, superseded by the live
    // STATUS_MAP below + lib/booking/commitment.ts (DOCX §7.5). What it
    // did wrong, kept here for the record: deposit_paid wrote a money
    // fact as a state (a refund then re-entered the promise machine),
    // waiting_checkin wrote a derived value that went stale, and hold
    // wrote a flag the UI already rendered as Scheduled.
    // -----------------------------------------------------------------
    const STATUS_MAP_ARCHIVED_M4: Record<string, string> = {
      check_in: "checked_in",
      in_service: "in_service",
      complete: "completed",
      hold: "hold",
      no_show: "no_show",
      cancel: "cancelled",
      confirm: "confirmed",
      precheck: "precheck",
      deposit_paid: "deposit_paid",
      scheduled: "scheduled",
      assigned: "assigned",
      waiting_checkin: "waiting_checkin",
    };
    void STATUS_MAP_ARCHIVED_M4;
    // Live map (M4): ready is a real state now; hold writes held; the
    // two non-states are handled as branches below, never as writes.
    const STATUS_MAP: Record<string, string> = {
      check_in: "checked_in",
      in_service: "in_service",
      complete: "completed",
      hold: "held",
      ready: "ready",
      no_show: "no_show",
      cancel: "cancelled",
      confirm: "confirmed",
      precheck: "precheck",
      scheduled: "scheduled",
      assigned: "assigned",
    };

    // M4 non-state branches — handled before STATUS_MAP, never written.
    if (shortAction === "deposit_paid") {
      // A deposit is money, not a state: the payment itself lands in
      // commerce_payments / commerce_deposits (take_payment, the Stripe
      // applier). The commitment state a deposit produces is held.
      const appointmentId = String(payload.appointment_id || "");
      if (!appointmentId) {
        return NextResponse.json({ ok: false, error: "appointment_id is required" }, { status: 400 });
      }
      const rows = await mustRead<{ status: string }>(
        `SELECT status FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
        [appointmentId, tenant],
      );
      if (rows === null) return dbUnavailable();
      if (rows.length === 0) {
        return NextResponse.json({ ok: false, error: "Appointment not found" }, { status: 404 });
      }
      const fromStatus = rows[0].status;
      // M3: a deposit moves requested -> held (DOCX §3.3) and is a
      // money act: the actor needs money.settle as well as the
      // transition. Either failure refuses the deposit branch.
      if (capActor && !(await actorHasCapability(capActor, "money.settle", { tenantId: tenant }))) {
        return capabilityDenied("money.settle");
      }
      {
        // Deposit-intake: the matrix's requested → held row covers
        // precheck; a deposit can also land while a booking is still
        // in intake (draft / scheduled / assigned — e.g. a deposit
        // taken when the booking is made). Those pre-service states
        // reach held for the working lenses, exactly as the old
        // branch did unconditionally; started or terminal visits
        // cannot take a deposit into held and fall to the matrix
        // verdict below (which denies them).
        const fromNorm = normalizeTransitionState(fromStatus);
        const intakeDeposit =
          ["draft", "precheck", "held", "scheduled", "assigned"].includes(fromNorm) &&
          actorLenses.some((l) => l === "operator" || l === "manager" || l === "platform");
        if (!intakeDeposit) {
          const verdicts = actorLenses.map((lens) =>
            checkCommitmentTransition(fromStatus, "held", lens, {}),
          );
          const ok = verdicts.find((v) => v.allowed);
          if (!ok) {
            return transitionDenied(fromStatus, "held", verdicts[0]?.reason ?? "Deposit move refused by the transition matrix.");
          }
        }
      }
      const updated = await pgExec(
        `UPDATE public.crm_appointments SET status = 'held', updated_at = now()
          WHERE id = $1::uuid AND tenant_id = $2`,
        [appointmentId, tenant],
      );
      if (!updated) {
        return NextResponse.json({ ok: false, error: "Appointment status could not be updated — the change was not saved" }, { status: 500 });
      }
      await pgExec(
        `INSERT INTO public.crm_appointment_status_history
           (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3, 'held', $4::uuid, now(), $5)`,
        [tenant, appointmentId, fromStatus, historyActorId, "Deposit held (M4: deposit_paid is a money fact, not a state)"],
      );
      return NextResponse.json({ ok: true, appointmentId, fromStatus, toStatus: "held", note: "deposit_paid is a money fact; the commitment state is held" });
    }
    if (shortAction === "waiting_checkin") {
      // Derived, never stored (DOCX §3.2): now() vs starts_at on a booked
      // commitment that has not checked in. Read-only by construction.
      const appointmentId = String(payload.appointment_id || "");
      if (!appointmentId) {
        return NextResponse.json({ ok: false, error: "appointment_id is required" }, { status: 400 });
      }
      const { isWaitingCheckin } = await import("@/lib/booking/commitment");
      const rows = await mustRead<{ status: string; starts_at: string | null; checked_in_at: string | null }>(
        `SELECT status, starts_at::text AS starts_at, checked_in_at::text AS checked_in_at
           FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
        [appointmentId, tenant],
      );
      if (rows === null) return dbUnavailable();
      if (rows.length === 0) {
        return NextResponse.json({ ok: false, error: "Appointment not found" }, { status: 404 });
      }
      return NextResponse.json({
        ok: true, appointmentId, derived: true,
        waiting_checkin: isWaitingCheckin(rows[0].status, rows[0].starts_at, rows[0].checked_in_at),
        status: rows[0].status,
      });
    }

    if (STATUS_MAP[shortAction]) {
      const newStatus = STATUS_MAP[shortAction];
      const appointmentId = String(payload.appointment_id || "");
      if (!appointmentId) {
        return NextResponse.json({ ok: false, error: "appointment_id is required" }, { status: 400 });
      }
      // Fetch the current status for the history record
      const currentRows = await mustRead<{ status: string; customer_id: string | null; starts_at: string | null; appointment_number: string | null; source_appointment_id: string | null; assigned_groomer_id: string | null }>(
        `SELECT status, customer_id, starts_at::text AS starts_at, appointment_number, source_appointment_id, assigned_groomer_id::text AS assigned_groomer_id FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
        [appointmentId, tenant],
      );
      if (currentRows === null) return dbUnavailable();
      if (currentRows.length === 0) {
        return NextResponse.json({ ok: false, error: "Appointment not found" }, { status: 404 });
      }
      const fromStatus = currentRows[0].status;
      const customerId = currentRows[0].customer_id;
      // M3: the transition-matrix verdict for this move, across every
      // lens the actor holds. Flag/relation acts and intake corrections
      // (see header) bypass the matrix; everything else must pass it.
      {
        const toState = newStatus;
        const isSelfOwner = !!(capActor?.customerId && customerId && capActor.customerId === customerId);
        const isSelfProvider = !!(capActor?.staffId && currentRows[0].assigned_groomer_id && capActor.staffId === currentRows[0].assigned_groomer_id);
        const fromNorm = normalizeTransitionState(fromStatus);
        const toNorm = normalizeTransitionState(toState);
        const earlyStates = ["draft", "precheck", "held", "scheduled", "assigned"];
        const intakeCorrection =
          (toNorm === "precheck" || toNorm === "scheduled") &&
          earlyStates.includes(fromNorm) &&
          actorLenses.some((l) => l === "operator" || l === "manager" || l === "platform");
        if (shortAction === "confirm") {
          const ok = actorLenses.some(
            (lens) => checkCommitmentFlagAction("confirm", lens).allowed,
          );
          if (!ok) return transitionDenied(fromStatus, toState, "Only the operator, manager and platform lenses confirm an appointment.");
        } else if (shortAction === "assigned") {
          const ok = actorLenses.some(
            (lens) => checkCommitmentFlagAction("assigned", lens).allowed,
          );
          if (!ok) return transitionDenied(fromStatus, toState, "Only the operator, manager and platform lenses assign an appointment.");
        } else if (shortAction === "hold") {
          // Hold is a FLAG act, not a matrix move (transitions.ts):
          // pausing a live visit. Allowed for the working lenses from
          // any non-terminal state; terminals cannot be held.
          const terminal = ["cancelled", "no_show", "completed", "expired"].includes(fromNorm);
          const ok = !terminal && actorLenses.some(
            (lens) => checkCommitmentFlagAction("hold", lens).allowed,
          );
          if (!ok) return transitionDenied(fromStatus, toState, terminal ? `A ${fromNorm} commitment cannot be held.` : "Only the provider, operator, manager and platform lenses hold a visit.");
        } else if (
          shortAction === "complete" &&
          (fromNorm === "in_service" || fromNorm === "checked_in") &&
          actorLenses.some((l) => l === "operator" || l === "manager" || l === "platform")
        ) {
          // Complete-collapse (same exception as the employee route):
          // the operator/manager/platform act finishes the work AND
          // checks it out in one act, traversing ready implicitly.
          // Completing a never-started booking is still refused below.
        } else if (
          shortAction === "check_in" &&
          (fromNorm === "precheck" || fromNorm === "held" || fromNorm === "assigned")
        ) {
          // Booked-equivalence (same as the employee route): precheck /
          // held / assigned are all "booked, not yet checked in" entry
          // points. Provider check-ins still need self (assigned visit);
          // the matrix check below runs for them.
          const workingLens = actorLenses.some((l) => l === "operator" || l === "manager" || l === "platform");
          if (!workingLens) {
            const verdicts = actorLenses.map((lens) =>
              checkCommitmentTransition(fromStatus, toState, lens, {
                isSelf: lens === "owner" ? isSelfOwner : lens === "provider" ? isSelfProvider : true,
                confirmed: payload.confirm === true || payload.confirmed === true,
              }),
            );
            // Booked-equivalence: scheduled's ◐ self row covers the
            // booked family when self is evidenced (owner's own
            // booking, or the provider's assigned visit).
            const selfOk =
              (isSelfOwner && actorLenses.includes("owner")) ||
              (isSelfProvider && actorLenses.includes("provider"));
            if (!selfOk) {
              return transitionDenied(fromStatus, toState, verdicts[0]?.reason ?? "Check-in refused by the transition matrix.");
            }
          }
        } else if (!intakeCorrection) {
          const verdicts = actorLenses.map((lens) =>
            checkCommitmentTransition(fromStatus, toState, lens, {
              isSelf: lens === "owner" ? isSelfOwner : lens === "provider" ? isSelfProvider : true,
              confirmed: payload.confirm === true || payload.confirmed === true,
            }),
          );
          const ok = verdicts.find((v) => v.allowed);
          if (!ok) {
            return transitionDenied(fromStatus, toState, verdicts[0]?.reason ?? "Move refused by the transition matrix.");
          }
        }
      }
      // Update the appointment status + relevant timestamp column
      // Map ACTION KEY (not status value) → timestamp column.
      // check_in → checked_in_at, in_service → started_at, complete → completed_at.
      // These keys MUST match the STATUS_MAP keys, NOT the status values.
      const timestampCol: Record<string, string> = {
        check_in: "checked_in_at",
        in_service: "started_at",
        complete: "completed_at",
      };
      const tsUpdate = timestampCol[shortAction] ? `, ${timestampCol[shortAction]} = now()` : "";
      // For no_show and cancel, capture the reason
      const reasonCol = shortAction === "no_show" ? ", no_show_reason = $4" : "";
      const reasonColCancel = shortAction === "cancel" ? ", cancellation_reason = $4" : "";
      const reason = (payload.reason ? String(payload.reason) : null);
      const params: unknown[] = [newStatus, appointmentId, tenant];
      if (shortAction === "no_show" || shortAction === "cancel") params.push(reason);
      const statusUpdated = await pgExec(
        `UPDATE public.crm_appointments
            SET status = $1, updated_at = now()${tsUpdate}${reasonCol}${reasonColCancel}
          WHERE id = $2::uuid AND tenant_id = $3`,
        params,
      );
      if (!statusUpdated) {
        return NextResponse.json({ ok: false, error: "Appointment status could not be updated — the change was not saved" }, { status: 500 });
      }
      // Record the status transition
      await pgExec(
        `INSERT INTO public.crm_appointment_status_history
           (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
         VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5::uuid, now(), $6)`,
        [tenant, appointmentId, fromStatus, newStatus, historyActorId, reason],
      );
      // Log a customer note for significant transitions
      if (customerId && (shortAction === "complete" || shortAction === "cancel" || shortAction === "no_show")) {
        await logCustomerNote({
          customerId,
          body: `Appointment ${appointmentId.slice(0, 8)} → ${newStatus}${reason ? ` (${reason})` : ""}`,
          noteType: "appointment",
        });
      }
      await auditAction({ action, domain: "crm", tableName: "crm_appointments", recordId: appointmentId, afterData: { fromStatus, toStatus: newStatus }, actorUserId: actorId, ipAddress: ip });

      // Branded cancellation email — fire-and-forget so the action never waits on mail.
      if (shortAction === "cancel" && customerId) {
        apptEmailContext(appointmentId, tenant)
          .then((ctx) => {
            if (!ctx?.email) return;
            return sendAppointmentCanceled({
              customerId,
              email: ctx.email,
              ownerName: ctx.ownerName,
              dogName: ctx.dogName,
              service: ctx.service,
              size: ctx.size,
              date: ctx.dateLabel,
              time: ctx.timeLabel,
              reason,
              canceledBy: "salon",
              bookingId: appointmentId,
            });
          })
          .catch((e) => console.error("[appointments/actions] cancel email failed:", e?.message));
      }

      // ─────────────────────────────────────────────────────────────────
      // PERKS — the appointment happened (salon marks it complete): post
      // the booking_completed points. The crm row links back to the
      // customer-facing booking via source_appointment_id; the amount is
      // the BOOKING's total (the register record). Idempotent on
      // (source='booking', source_id=booking.id) — completing twice never
      // double-posts.
      // ─────────────────────────────────────────────────────────────────
      if (shortAction === "complete" && newStatus === "completed") {
        try {
          const linkRows = await pgQuery<{ source_appointment_id: string | null }>(
            `SELECT source_appointment_id FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
            [appointmentId, tenant],
          );
          const bookingId = linkRows[0]?.source_appointment_id || null;
          if (bookingId) {
            const bookingRows = await pgQuery<{ email: string | null; total_cents: number | null }>(
              `SELECT email, totalCents as total_cents FROM public.bookings WHERE id = $1::text LIMIT 1`,
              [String(bookingId)],
            );
            const b = bookingRows[0];
            if (b?.email && (b.total_cents ?? 0) > 0) {
              const { earnForEmail } = await import("@/lib/perks");
              const earned = await earnForEmail({
                email: String(b.email),
                event: "booking_completed",
                amountCents: Number(b.total_cents),
                sourceId: String(bookingId),
                note: "grooming visit",
              });
              if (earned.posted) {
                console.log(`[appointments/actions] perks posted: +${earned.points} for booking ${bookingId}`);
              }
            }
          }
        } catch (e: any) {
          console.error("[appointments/actions] perks earn failed:", e?.message);
        }
      }

      // Commission accrual — the same completion earns the groomer's
      // commission into crm_commission_entries at their profile rate.
      // Best-effort like perks: never blocks the status change.
      if (shortAction === "complete" && newStatus === "completed") {
        try {
          const accrual = await accrueCommissionsForAppointment(runnerFromPool(), tenant, appointmentId, "admin_complete");
          if (accrual.gaps.length > 0) {
            console.warn(`[appointments/actions] commission gaps for ${appointmentId}:`, JSON.stringify(accrual.gaps));
          }
        } catch (e: any) {
          console.error("[appointments/actions] commission accrual failed:", e?.message);
        }
      }
      // Booking Rules enforcement — a no-show, or a cancellation inside
      // the tenant's cutoff window, charges the tenant's configured fee
      // to the customer's account as an open invoice (a held deposit is
      // applied first). Best-effort like perks/commissions: the status
      // change already committed and never rolls back on a fee failure,
      // but the outcome rides in the response so the UI can show it.
      let bookingFee: BookingFeeResult | null = null;
      if (shortAction === "no_show" || shortAction === "cancel") {
        try {
          bookingFee = await applyBookingFee({
            tenantId: tenant,
            appointmentId,
            customerId,
            appointmentNumber: currentRows[0].appointment_number,
            startsAt: currentRows[0].starts_at,
            sourceAppointmentId: currentRows[0].source_appointment_id,
            kind: shortAction === "no_show" ? "no_show" : "late_cancellation",
          });
          if (bookingFee.applied && customerId) {
            await logCustomerNote({
              customerId,
              body: `${bookingFee.kind === "no_show" ? "No-show" : "Late cancellation"} fee $${bookingFee.fee.toFixed(2)} charged on invoice ${bookingFee.invoiceNumber}${bookingFee.depositApplied ? ` (held deposit $${bookingFee.depositApplied.toFixed(2)} applied)` : ""}`,
              noteType: "appointment",
            });
          }
        } catch (e: any) {
          console.error("[appointments/actions] booking fee failed:", e?.message);
          bookingFee = {
            applied: false,
            kind: shortAction === "no_show" ? "no_show" : "late_cancellation",
            fee: 0,
            reason: `fee failed: ${e?.message || "unknown"}`,
          };
        }
      }
      return NextResponse.json({ ok: true, appointmentId, fromStatus, toStatus: newStatus, ...(bookingFee ? { bookingFee } : {}) });
    }

    // ───────────────────────────────────────────────────────────────────
    // NON-STATUS ACTIONS — reschedule, duplicate, send_reminder,
    // follow_up, add_to_waitlist. These don't fit the STATUS_MAP
    // pattern and need custom SQL.
    // ───────────────────────────────────────────────────────────────────

    // M3: non-status acts carry their own capability (the module gate
    // above is not a blank cheque for money or messaging acts).
    {
      const NON_STATUS_CAPABILITY: Record<string, string> = {
        reschedule: "commitment.amend",
        duplicate: "commitment.draft",
        send_reminder: "commitment.converse",
        follow_up: "commitment.converse",
        log_call: "commitment.converse",
        pickup_notification: "commitment.converse",
        thank_you: "commitment.converse",
        add_to_waitlist: "commitment.draft",
        take_payment: "money.settle",
        payment_processed: "money.settle",
        confirm_payment_method: "money.verify",
        confirm_service_type: "commitment.amend",
        add_service: "commitment.amend",
        set_service: "commitment.amend",
        assign_groomer: "commitment.amend",
      };
      const needed = NON_STATUS_CAPABILITY[shortAction];
      if (needed && capActor && !(await actorHasCapability(capActor, needed, { tenantId: tenant }))) {
        return capabilityDenied(needed);
      }
    }

    switch (shortAction) {
      // We use a nested switch for the non-status actions. The status
      // actions are handled by the STATUS_MAP above and return early.

      case "reschedule": {
        const appointmentId = String(payload.appointment_id || "");
        const newStartsAt = String(payload.new_starts_at || payload.starts_at || "");
        const newEndsAt = payload.new_ends_at ? String(payload.new_ends_at) : (payload.ends_at ? String(payload.ends_at) : null);
        if (!appointmentId || !newStartsAt) {
          return NextResponse.json({ ok: false, error: "appointment_id and new_starts_at are required" }, { status: 400 });
        }
        // Capture the OLD slot (and email context) BEFORE the update so the
        // reschedule email can show old → new.
        const oldRows = await pgQuery<{ starts_at: string; customer_id: string | null }>(
          `SELECT starts_at, customer_id FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        const oldStartsAt = oldRows[0]?.starts_at || null;
        const rescheduleCustomerId = oldRows[0]?.customer_id || null;
        const updated = await pgExec(
          `UPDATE public.crm_appointments
              SET starts_at = $1::timestamptz,
                  ends_at = COALESCE($2::timestamptz, ends_at),
                  status = 'rescheduled',
                  updated_at = now()
            WHERE id = $3::uuid AND tenant_id = $4`,
          [newStartsAt, newEndsAt, appointmentId, tenant],
        );
        await pgExec(
          `INSERT INTO public.crm_appointment_status_history
             (id, tenant_id, appointment_id, to_status, changed_by, changed_at, reason)
           VALUES (gen_random_uuid(), $1, $2::uuid, 'rescheduled', $3::uuid, now(), $4)`,
          [tenant, appointmentId, historyActorId, `Rescheduled to ${newStartsAt}`],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_appointments", recordId: appointmentId, afterData: { newStartsAt, newEndsAt, toStatus: "rescheduled", updated }, actorUserId: actorId, ipAddress: ip });

        // Branded reschedule confirmation (old → new) — fire-and-forget.
        if (rescheduleCustomerId) {
          apptEmailContext(appointmentId, tenant)
            .then((ctx) => {
              if (!ctx?.email) return;
              const oldDate = oldStartsAt
                ? new Date(oldStartsAt).toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long", month: "long", day: "numeric" })
                : "the original time";
              const oldTime = oldStartsAt
                ? new Date(oldStartsAt).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" })
                : null;
              return sendAppointmentRescheduled({
                customerId: rescheduleCustomerId,
                email: ctx.email,
                ownerName: ctx.ownerName,
                dogName: ctx.dogName,
                service: ctx.service,
                size: ctx.size,
                oldDate,
                oldTime,
                date: ctx.dateLabel,
                time: ctx.timeLabel,
                bookingId: appointmentId,
              });
            })
            .catch((e) => console.error("[appointments/actions] reschedule email failed:", e?.message));
        }
        return NextResponse.json({ ok: true, appointmentId, toStatus: "rescheduled", updated });
      }

      case "duplicate": {
        const appointmentId = String(payload.appointment_id || "");
        const origRows = await mustRead<{
          customer_id: string | null; location_id: string | null; assigned_groomer_id: string | null;
          starts_at: string; ends_at: string; service_type_confirmed: string | null;
          deposit_amount: string | null; subtotal: string | null; total: string | null;
          currency: string | null; source_channel: string | null;
          internal_notes: string | null; customer_notes: string | null;
        }>(
          `SELECT customer_id, location_id, assigned_groomer_id, starts_at, ends_at,
                  service_type_confirmed, deposit_amount, subtotal, total, currency,
                  source_channel, internal_notes, customer_notes
             FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        if (origRows === null) return dbUnavailable();
        if (origRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Appointment not found" }, { status: 404 });
        }
        const o = origRows[0];
        const cloneRows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_appointments
             (id, tenant_id, customer_id, location_id, assigned_groomer_id,
              appointment_number, starts_at, ends_at, status,
              service_type_confirmed, deposit_amount, subtotal, total, currency,
              source_channel, internal_notes, customer_notes, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4,
                  'APT-' || upper(to_hex(extract(epoch from now())::bigint)),
                  $5, $6, 'precheck',
                  $7, $8, $9, $10, $11, $12, $13, $14, now(), now())
           RETURNING id`,
          [tenant, o.customer_id, o.location_id, o.assigned_groomer_id,
           o.starts_at, o.ends_at, o.service_type_confirmed,
           o.deposit_amount, o.subtotal, o.total, o.currency || "USD",
           o.source_channel, o.internal_notes, o.customer_notes],
        );
        const newId = cloneRows[0]?.id ?? null;
        if (!newId) {
          return NextResponse.json({ ok: false, error: "Appointment could not be duplicated — the copy was not saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_appointments", recordId: newId, afterData: { clonedFrom: appointmentId }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, originalId: appointmentId, newAppointmentId: newId, message: "Appointment duplicated" });
      }

      case "send_reminder": {
        const appointmentId = String(payload.appointment_id || "");
        const updated = await pgExec(
          `UPDATE public.crm_appointments SET reminder_sent_at = now(), updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        // Log a customer-facing note about the reminder
        const custRows = await pgQuery<{ customer_id: string | null }>(
          `SELECT customer_id FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        if (custRows[0]?.customer_id) {
          await logCustomerNote({
            customerId: custRows[0].customer_id,
            body: `Appointment reminder sent for ${appointmentId.slice(0, 8)}.`,
            noteType: "appointment",
          });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_appointments", recordId: appointmentId, afterData: { reminderSent: true, updated }, actorUserId: actorId, ipAddress: ip });

        // Actually SEND the branded reminder email — fire-and-forget.
        let reminderSent = false;
        if (custRows[0]?.customer_id) {
          try {
            const ctx = await apptEmailContext(appointmentId, tenant);
            if (ctx?.email) {
              const result = await sendAppointmentReminder({
                customerId: custRows[0].customer_id,
                email: ctx.email,
                ownerName: ctx.ownerName,
                dogName: ctx.dogName,
                service: ctx.service,
                size: ctx.size,
                date: ctx.dateLabel,
                time: ctx.timeLabel,
                bookingId: appointmentId,
              });
              reminderSent = result.ok;
            }
          } catch (e: any) {
            console.error("[appointments/actions] reminder email failed:", e?.message);
          }
        }
        return NextResponse.json({ ok: true, appointmentId, updated, reminderSent, message: reminderSent ? "Reminder email sent" : "Reminder logged (no email on file)" });
      }

      case "follow_up": {
        const appointmentId = String(payload.appointment_id || "");
        const noteBody = payload.note ? String(payload.note) : "Follow-up call needed for this appointment.";
        // crm_notes.note_type CHECK allows: internal, customer_visible, appointment, pet_handling, system
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_notes (id, tenant_id, customer_id, appointment_id, note_type, body, is_pinned)
           SELECT gen_random_uuid(), $1, customer_id, $2::uuid, 'appointment', $3, false
             FROM public.crm_appointments WHERE id = $2::uuid AND tenant_id = $1
           RETURNING id`,
          [tenant, appointmentId, noteBody],
        );
        const noteId = rows[0]?.id ?? null;
        if (!noteId) {
          return NextResponse.json({ ok: false, error: "Follow-up note could not be saved" }, { status: 500 });
        }
        // Audit §1.4.6i — a follow-up is a TASK, not just a note: write the
        // crm_tasks row (the store had no writer on any leg) with a due
        // date. It reads back through the needs-attention feed and the
        // /api/admin/crm/tasks route, and completes there.
        const dueAt = payload.due_at ? String(payload.due_at) : null;
        const taskRows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_tasks
             (id, tenant_id, customer_id, appointment_id, created_by, task_type, priority, title, description, due_at, status)
           SELECT gen_random_uuid(), $1, customer_id, $2::uuid,
                  CASE WHEN $4 ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN $4::uuid ELSE NULL END,
                  'follow_up', 'normal', 'Follow-up: appointment', $3,
                  COALESCE($5::timestamptz, now() + interval '1 day'), 'open'
             FROM public.crm_appointments WHERE id = $2::uuid AND tenant_id = $1
           RETURNING id`,
          [tenant, appointmentId, noteBody, actorId, dueAt],
        );
        const taskId = taskRows[0]?.id ?? null;
        await auditAction({ action, domain: "crm", tableName: "crm_notes", recordId: noteId, afterData: { appointmentId, noteBody: noteBody.slice(0, 80), taskId }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, noteId, taskId, appointmentId, message: "Follow-up logged" });
      }

      case "log_call": {
        // Audit §1.5.2b / §1.24.2 — "Call Customer" is a tel: handoff (the
        // staff member's own phone places the call; there is no telephony
        // provider in the codebase). What the CRM owes is the LOG: one
        // crm_messages row (channel 'call') on the customer's record, so
        // the call appears in the profile's communication history like
        // every other contact. The client fires this, then hands off to
        // tel: — the log write never blocks the call itself.
        const appointmentId = String(payload.appointment_id || "");
        if (!appointmentId) {
          return NextResponse.json({ ok: false, error: "appointment_id is required" }, { status: 400 });
        }
        const apptRows = await pgQuery<{ customer_id: string | null; phone: string | null }>(
          `SELECT a.customer_id::text AS customer_id,
                  COALESCE(c.mobile_phone, c.phone) AS phone
             FROM public.crm_appointments a
             LEFT JOIN public.crm_customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
            WHERE a.id = $1::uuid AND a.tenant_id = $2`,
          [appointmentId, tenant],
        );
        const customerId = apptRows[0]?.customer_id ?? null;
        if (!customerId) {
          return NextResponse.json({ ok: false, error: "Appointment has no linked customer to log the call against" }, { status: 400 });
        }
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_messages
             (id, tenant_id, customer_id, channel, direction, status, from_address,
              to_address, subject, body, provider, sent_at, metadata, created_by, created_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, 'call', 'outbound', 'completed', NULL,
                   $3, 'Call to customer', $4, 'tel', now(), $5::jsonb,
                   CASE WHEN $6 ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN $6::uuid ELSE NULL END, now())
           RETURNING id`,
          [tenant, customerId, apptRows[0]?.phone ?? null,
           `Staff called the customer from the appointment record (tel: handoff).`,
           JSON.stringify({ source: "appointment_action", action: "log_call", appointment_id: appointmentId }),
           actorId],
        );
        const messageId = rows[0]?.id ?? null;
        if (!messageId) {
          return NextResponse.json({ ok: false, error: "Call could not be logged" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_messages", recordId: messageId, afterData: { appointmentId, customerId, channel: "call" }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, messageId, appointmentId, customerId });
      }

      case "add_to_waitlist": {
        const customerId = payload.customer_id ? String(payload.customer_id) : null;
        const petId = payload.pet_id ? String(payload.pet_id) : null;
        const serviceId = payload.service_id ? String(payload.service_id) : null;
        const preferredDate = payload.preferred_date ? String(payload.preferred_date) : null;
        const notes = payload.notes ? String(payload.notes) : null;
        if (!customerId) {
          return NextResponse.json({ ok: false, error: "customer_id is required" }, { status: 400 });
        }
        // crm_waitlist columns: requested_start_at (not preferred_date), priority NOT NULL
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_waitlist
             (id, tenant_id, customer_id, pet_id, service_id, requested_start_at,
              notes, status, priority, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::uuid, $5::timestamptz,
                   $6, 'waiting', 5, now(), now())
           RETURNING id`,
          [tenant, customerId, petId, serviceId, preferredDate, notes],
        );
        const waitlistId = rows[0]?.id ?? null;
        if (!waitlistId) {
          return NextResponse.json({ ok: false, error: "Waitlist entry could not be saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_waitlist", recordId: waitlistId, afterData: { customerId, petId, serviceId, preferredDate }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, waitlistId, customerId, message: "Added to waitlist" });
      }

      case "take_payment": {
        // Record a counter payment against this appointment — the same
        // money record the finance take_payment action writes
        // (commerce_payments, manual tender), plus the appointment's real
        // amount_paid / outstanding_amount math. This records a payment
        // taken at the counter; live card charging lives in the POS
        // register (the four-tender build), never here.
        const appointmentId = String(payload.appointment_id || "");
        const amountCents = Number(payload.amount_cents || 0);
        const tipCents = Number(payload.tip_cents || 0);
        const tender = String(payload.payment_method || "cash");
        if (!appointmentId || amountCents <= 0) {
          return NextResponse.json({ ok: false, error: "appointment_id and a positive amount are required" }, { status: 400 });
        }
        const apptRows = await mustRead<{ customer_id: string; total: string; amount_paid: string; appointment_number: string | null }>(
          `SELECT customer_id::text, total::text, amount_paid::text, appointment_number
             FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        if (apptRows === null) return dbUnavailable();
        if (apptRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Appointment not found" }, { status: 404 });
        }
        const appt = apptRows[0];
        // commerce_payments.payment_method_id is NOT NULL — same fallback
        // chain as finance take_payment: caller's method, else the tenant's
        // manual_cash method, else any active method.
        let methodId = payload.payment_method_id ? String(payload.payment_method_id) : null;
        if (!methodId) {
          const fallback = await pgQuery<{ id: string }>(
            `SELECT id FROM public.commerce_payment_methods
              WHERE tenant_id = $1 AND active = true
              ORDER BY (code = 'manual_cash') DESC,
                       (method_type = 'cash') DESC,
                       id
              LIMIT 1`,
            [tenant],
          );
          methodId = fallback[0]?.id ?? null;
        }
        if (!methodId) {
          return NextResponse.json({ ok: false, error: "No payment method available — configure one in /admin/financial-settings" }, { status: 400 });
        }
        const amount = amountCents / 100;
        const payNum = `PAY-${Date.now().toString(36).toUpperCase()}`;
        const tenderLabel: Record<string, string> = {
          card: "Card (recorded manually)",
          contactless: "Apple / Google Pay (recorded manually)",
          cash: "Cash",
          giftcard: "Gift Card (recorded manually)",
          check: "Check",
        };
        const reference = `Appointment ${appt.appointment_number || appointmentId.slice(0, 8)} · ${tenderLabel[tender] || tender}${tipCents > 0 ? ` · tip $${(tipCents / 100).toFixed(2)}` : ""}`;
        const inserted = await pgExec(
          `INSERT INTO public.commerce_payments
             (id, tenant_id, payment_number, customer_id, payment_method_id, amount, currency, status, external_reference, created_at)
           VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid, $5, 'USD', 'succeeded', $6, now())`,
          [tenant, payNum, appt.customer_id, methodId, amount, reference],
        );
        if (!inserted) {
          return NextResponse.json({ ok: false, error: `Payment ${payNum} could not be recorded — the payment was not saved` }, { status: 500 });
        }
        const newPaid = Number(appt.amount_paid || 0) + amount;
        const newOutstanding = Math.max(0, Number(appt.total || 0) - newPaid);
        // Audit §1.4.5q — "Processed Payment Sent" is a flow state, and
        // THIS is the moment payment is processed: stamp it in the same
        // write (first processing wins) so the milestone the task
        // checklist renders reflects the payment event, not a manual
        // click after the fact. The discrete payment_processed milestone
        // case below remains for surfaces that record it separately.
        await pgExec(
          `UPDATE public.crm_appointments
              SET amount_paid = $1, outstanding_amount = $2,
                  processed_payment_sent_at = COALESCE(processed_payment_sent_at, now()),
                  updated_at = now()
            WHERE id = $3::uuid AND tenant_id = $4`,
          [newPaid, newOutstanding, appointmentId, tenant],
        );
        await auditAction({ action, domain: "commerce", tableName: "commerce_payments", recordId: payNum, afterData: { amount, appointmentId, customerId: appt.customer_id, tender, tipCents }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, paymentNumber: payNum, amount, amountPaid: newPaid, outstanding: newOutstanding, appointmentId });
      }

      // ── B.1.4.5 milestones that are NOT statuses ─────────────────────
      // Service Type Confirmed / Payment Method Confirmed are BOOLEAN
      // columns on crm_appointments; Pick Up Notification Sent /
      // Processed Payment Sent / Checkout + Thank You Note are TIMESTAMP
      // columns. Each records the real column + a status-history row at
      // the current status so the timeline shows the step.
      case "confirm_service_type":
      case "confirm_payment_method":
      case "pickup_notification":
      case "payment_processed":
      case "thank_you": {
        const appointmentId = String(payload.appointment_id || "");
        if (!appointmentId) {
          return NextResponse.json({ ok: false, error: "appointment_id is required" }, { status: 400 });
        }
        const MILESTONE_SQL: Record<string, { set: string; label: string }> = {
          confirm_service_type: { set: "service_type_confirmed = true", label: "Service Type Confirmed" },
          confirm_payment_method: { set: "payment_method_confirmed = true", label: "Payment Method Confirmed" },
          pickup_notification: { set: "pickup_notification_sent_at = now()", label: "Pick Up Notification Sent" },
          payment_processed: { set: "processed_payment_sent_at = now()", label: "Processed Payment Sent" },
          thank_you: { set: "thank_you_sent_at = now()", label: "Checkout + Thank You Note" },
        };
        const m = MILESTONE_SQL[shortAction];
        const cur = await mustRead<{ status: string }>(
          `SELECT status FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        if (cur === null) return dbUnavailable();
        if (cur.length === 0) {
          return NextResponse.json({ ok: false, error: "Appointment not found" }, { status: 404 });
        }
        const updated = await pgExec(
          `UPDATE public.crm_appointments SET ${m.set}, updated_at = now() WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        if (!updated) {
          return NextResponse.json({ ok: false, error: "The milestone could not be recorded — nothing was saved" }, { status: 500 });
        }
        await pgExec(
          `INSERT INTO public.crm_appointment_status_history
             (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, $3, $4::uuid, now(), $5)`,
          [tenant, appointmentId, cur[0].status, historyActorId, m.label],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_appointments", recordId: appointmentId, afterData: { milestone: shortAction, label: m.label }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, appointmentId, milestone: shortAction, label: m.label });
      }

      // ── Real service lines (add-on / primary-service change) ─────────
      // Prices are snapshotted from crm_services.default_price — never
      // from the client. add_service appends a line and raises the
      // appointment total; set_service replaces all lines with the one
      // chosen service and resets subtotal/total to its price.
      case "add_service":
      case "set_service": {
        const appointmentId = String(payload.appointment_id || "");
        const serviceId = String(payload.service_id || "");
        if (!appointmentId || !serviceId) {
          return NextResponse.json({ ok: false, error: "appointment_id and service_id are required" }, { status: 400 });
        }
        const svcRows = await mustRead<{ name: string; price: string }>(
          `SELECT name, default_price::text AS price FROM public.crm_services WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenant, serviceId],
        );
        if (svcRows === null) return dbUnavailable();
        if (svcRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Service not found for this tenant" }, { status: 404 });
        }
        const price = Number(svcRows[0].price) || 0;
        const apptRows = await mustRead<{ total: string; amount_paid: string }>(
          `SELECT total::text, amount_paid::text FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        if (apptRows === null) return dbUnavailable();
        if (apptRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Appointment not found" }, { status: 404 });
        }
        if (shortAction === "set_service") {
          await pgExec(`DELETE FROM public.crm_appointment_services WHERE tenant_id = $1 AND appointment_id = $2::uuid`, [tenant, appointmentId]);
        }
        const inserted = await pgExec(
          `INSERT INTO public.crm_appointment_services
             (tenant_id, appointment_id, service_id, quantity, unit_price, total, status)
           VALUES ($1, $2::uuid, $3::uuid, 1, $4, $4, 'scheduled')`,
          [tenant, appointmentId, serviceId, price],
        );
        if (!inserted) {
          return NextResponse.json({ ok: false, error: "The service line could not be saved — nothing changed" }, { status: 500 });
        }
        const paid = Number(apptRows[0].amount_paid || 0);
        const newTotal = shortAction === "set_service" ? price : Math.round((Number(apptRows[0].total || 0) + price) * 100) / 100;
        await pgExec(
          `UPDATE public.crm_appointments
              SET subtotal = $1, total = $1, outstanding_amount = $2, updated_at = now()
            WHERE id = $3::uuid AND tenant_id = $4`,
          [newTotal, Math.max(0, newTotal - paid), appointmentId, tenant],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_appointment_services", recordId: appointmentId, afterData: { serviceId, serviceName: svcRows[0].name, price, newTotal, mode: shortAction }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, appointmentId, serviceId, serviceName: svcRows[0].name, price, total: newTotal });
      }

      // ── Assign a groomer (partner → employee) ──────────────────────
      // The booking itself never assigns a groomer: the booking lands in
      // the platform CRM, the groomer partner (shop owner) picks one of
      // their own staff, and only that assignment fills
      // assigned_groomer_id — which is what the employee portal reads
      // (/employee/schedule, /api/employee/appointments). The staff row
      // must belong to this tenant, be active, and be a groomer by the
      // is_groomer flag or by role (groomer/stylist/bather). Terminal
      // appointments (cancelled/completed/no_show) cannot be assigned.
      // The assignment also moves the appointment to the real 'assigned'
      // CHECK status with a history row, so the status flow shows it.
      case "assign_groomer": {
        const appointmentId = String(payload.appointment_id || "");
        const staffId = String(payload.staff_id || payload.groomer_id || "");
        if (!appointmentId || !staffId) {
          return NextResponse.json({ ok: false, error: "appointment_id and staff_id are required" }, { status: 400 });
        }
        const staffRows = await mustRead<{ id: string; display_name: string | null; role: string | null; is_groomer: boolean; is_active: boolean }>(
          `SELECT id::text AS id, display_name, role, is_groomer, is_active FROM public.crm_staff WHERE id = $1::uuid AND tenant_id = $2`,
          [staffId, tenant],
        );
        if (staffRows === null) return dbUnavailable();
        if (staffRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Staff member not found for this tenant" }, { status: 404 });
        }
        const staff = staffRows[0];
        if (!staff.is_active) {
          return NextResponse.json({ ok: false, error: "Staff member is not active" }, { status: 409 });
        }
        const groomerRoles = ["groomer", "stylist", "bather"];
        if (!staff.is_groomer && !groomerRoles.includes(String(staff.role || "").toLowerCase())) {
          return NextResponse.json({ ok: false, error: "Staff member is not a groomer" }, { status: 422 });
        }
        const apptRows = await mustRead<{ status: string; customer_id: string | null; assigned_groomer_id: string | null }>(
          `SELECT status, customer_id, assigned_groomer_id::text AS assigned_groomer_id FROM public.crm_appointments WHERE id = $1::uuid AND tenant_id = $2`,
          [appointmentId, tenant],
        );
        if (apptRows === null) return dbUnavailable();
        if (apptRows.length === 0) {
          return NextResponse.json({ ok: false, error: "Appointment not found" }, { status: 404 });
        }
        const appt = apptRows[0];
        if (["cancelled", "completed", "no_show"].includes(appt.status)) {
          return NextResponse.json({ ok: false, error: `Cannot assign a groomer to a ${appt.status} appointment` }, { status: 409 });
        }
        if (appt.assigned_groomer_id === staffId && appt.status === "assigned") {
          // Idempotent re-assign: the relation row must exist even when
          // the column did not change (pre-M4 assignments predate it).
          await pgExec(
            `INSERT INTO public.commitment_relations (tenant_id, commitment_id, relation, staff_id)
               VALUES ($1, $2::uuid, 'assigned_groomer', $3::uuid)
               ON CONFLICT (tenant_id, commitment_id)
                 WHERE relation = 'assigned_groomer' AND ended_at IS NULL
               DO NOTHING`,
            [tenant, appointmentId, staffId],
          ).catch(() => {});
          return NextResponse.json({ ok: true, appointmentId, staffId, staffName: staff.display_name, fromStatus: appt.status, toStatus: "assigned", unchanged: true });
        }
        const fromStatus = appt.status;
        const updated = await pgExec(
          `UPDATE public.crm_appointments SET assigned_groomer_id = $1::uuid, status = 'assigned', updated_at = now() WHERE id = $2::uuid AND tenant_id = $3`,
          [staffId, appointmentId, tenant],
        );
        if (!updated) {
          return NextResponse.json({ ok: false, error: "The assignment could not be saved — nothing changed" }, { status: 500 });
        }
        // M4: the assignment IS a commitment_relations row (the column
        // update fires the sync trigger, which writes it). Confirm it
        // reads back — the response carries the relation, not just the
        // column, so a missing relation is visible instead of silent.
        const relationRows = await pgQuery<{ id: string }>(
          `SELECT id::text AS id FROM public.commitment_relations
            WHERE tenant_id = $1 AND commitment_id = $2::uuid
              AND relation = 'assigned_groomer' AND staff_id = $3::uuid AND ended_at IS NULL
            LIMIT 1`,
          [tenant, appointmentId, staffId],
        );
        await pgExec(
          `INSERT INTO public.crm_appointment_status_history
             (id, tenant_id, appointment_id, from_status, to_status, changed_by, changed_at, reason)
           VALUES (gen_random_uuid(), $1, $2::uuid, $3, 'assigned', $4::uuid, now(), $5)`,
          [tenant, appointmentId, fromStatus, historyActorId, `Assigned to ${staff.display_name || "groomer"}`],
        );
        if (appt.customer_id) {
          await logCustomerNote({
            customerId: appt.customer_id,
            body: `Appointment ${appointmentId.slice(0, 8)} assigned to groomer ${staff.display_name || staffId.slice(0, 8)}`,
            noteType: "appointment",
          });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_appointments", recordId: appointmentId, afterData: { fromStatus, toStatus: "assigned", staffId, staffName: staff.display_name }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, appointmentId, staffId, staffName: staff.display_name, fromStatus, toStatus: "assigned", relationId: relationRows[0]?.id ?? null });
      }

      default:
        return NextResponse.json({ error: `Unknown action: ${action} (short: ${shortAction})` }, { status: 400 });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[appointments/actions] ${action} failed:`, msg);
    return NextResponse.json({ error: msg, action }, { status: 500 });
  }
}
