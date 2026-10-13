// ---------------------------------------------------------------------------
// Past-due booking-deposit reconciliation — the PAID fork of the
// deposit lifecycle (Sunny ruling, 2026-10-13): every deposit resolves
// to applied, refunded, or held-as-customer-credit, per the tenant's
// rules — never limbo.
//
// The happy paths already resolve deposits: POS applies a held deposit
// when the visit is checked out; the admin cancel/no-show transition
// applies it against the tenant's fee (booking-fees.ts). What falls
// through is the appointment whose time passes with NO transition at
// all — nobody completed it, nobody marked the no-show — and the
// deposit sits 'held' forever with no deliberate state.
//
// This lazy sweep (called on portal + admin deposits reads, like
// abandonStaleBookings) closes that gap for HELD booking deposits
// whose appointment time has passed:
//
//   • visit completed (either record says so) → 'applied'
//   • no-show (marked, or past-due and never transitioned) with a
//     tenant no-show fee configured → booking-fees.ts mints the fee
//     invoice and applies the deposit against it, exactly as the
//     admin transition would have
//   • anything else still held (cancelled, abandoned, or no fee
//     configured) → the deposit stays 'held' as the customer's credit
//     toward their next booking — the promise the cancellation email
//     makes — and the row is annotated so the state is deliberate and
//     auditable, not limbo
//
// Deposits with no appointment/booking linkage at all are not judged
// here (customer-keyed held deposits are credit by construction and
// stay visible in /admin/deposits). Idempotent: terminal resolutions
// flip the status; the credit annotation is written once.
// ---------------------------------------------------------------------------

import { pgQuery, pgExec } from "@/lib/pg";
import { applyBookingFee, getBookingRules } from "@/lib/crm/booking-fees";

export interface DepositReconOutcome {
  appliedVisit: number;
  feeApplied: number;
  credited: number;
  skipped: number;
}

interface HeldDeposit {
  id: string;
  amount: string;
  appointment_id: string | null;
  customer_id: string;
  notes: string | null;
}

interface CrmAppt {
  id: string;
  status: string | null;
  starts_at: string | null;
  appointment_number: string | null;
  source_appointment_id: string | null;
}

interface WizardBooking {
  id: string;
  status: string | null;
  date: string | null;
}

const TERMINAL_CRM = ["completed", "cancelled", "no_show"];

function notesJson(notes: string | null): Record<string, any> | null {
  if (!notes || !notes.trim().startsWith("{")) return null;
  try {
    const v = JSON.parse(notes);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

function hasResolution(notes: string | null): boolean {
  return !!notes && (notes.includes("depositResolution") || notes.includes("deposit-resolution:"));
}

function withResolution(notes: string | null, resolution: string): string {
  const marker = { depositResolution: resolution, depositResolvedAt: new Date().toISOString() };
  const obj = notesJson(notes);
  if (obj) return JSON.stringify({ ...obj, ...marker });
  const text = (notes || "").trim();
  return text ? `${text} [deposit-resolution: ${resolution}]` : JSON.stringify(marker);
}

export async function reconcilePastDueBookingDeposits(tenantId: string): Promise<DepositReconOutcome> {
  const outcome: DepositReconOutcome = { appliedVisit: 0, feeApplied: 0, credited: 0, skipped: 0 };
  const deposits = await pgQuery<HeldDeposit>(
    `SELECT id::text AS id, amount::text AS amount, appointment_id::text AS appointment_id,
            customer_id::text AS customer_id, notes
       FROM public.commerce_deposits
      WHERE tenant_id = $1 AND status = 'held' AND deposit_type = 'booking'
      ORDER BY created_at ASC LIMIT 50`,
    [tenantId],
  );

  const todayStr = new Date().toISOString().slice(0, 10);
  const nowMs = Date.now();
  let rules: Awaited<ReturnType<typeof getBookingRules>> | null = null;

  for (const dep of deposits) {
    try {
      const obj = notesJson(dep.notes);
      const bookingId = obj?.bookingId ? String(obj.bookingId) : null;

      let appt: CrmAppt | null = null;
      if (dep.appointment_id) {
        const rows = await pgQuery<CrmAppt>(
          `SELECT id::text AS id, status, starts_at::text AS starts_at, appointment_number, source_appointment_id
             FROM public.crm_appointments WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
          [tenantId, dep.appointment_id],
        );
        appt = rows[0] ?? null;
      } else if (bookingId) {
        const rows = await pgQuery<CrmAppt>(
          `SELECT id::text AS id, status, starts_at::text AS starts_at, appointment_number, source_appointment_id
             FROM public.crm_appointments WHERE tenant_id = $1 AND source_appointment_id = $2 LIMIT 1`,
          [tenantId, bookingId],
        );
        appt = rows[0] ?? null;
      }

      let booking: WizardBooking | null = null;
      const wizardId = bookingId || appt?.source_appointment_id || null;
      if (wizardId) {
        const rows = await pgQuery<WizardBooking>(
          `SELECT id, status, date FROM public.bookings WHERE id = $1 LIMIT 1`,
          [wizardId],
        ).catch(() => [] as WizardBooking[]);
        booking = rows[0] ?? null;
      }

      // No linkage to judge by — leave the row exactly as it is.
      if (!appt && !booking) { outcome.skipped++; continue; }

      const apptPast = appt?.starts_at ? new Date(appt.starts_at).getTime() < nowMs : false;
      const bookingPast = booking?.date ? String(booking.date) < todayStr : false;
      if (!apptPast && !bookingPast) { outcome.skipped++; continue; }

      const crmStatus = String(appt?.status || "").toLowerCase();
      const bkStatus = String(booking?.status || "").toUpperCase();

      // The visit happened — the deposit was earned by it.
      if (crmStatus === "completed" || bkStatus === "COMPLETED") {
        const n = await pgExec(
          `UPDATE public.commerce_deposits SET status = 'applied', notes = $3, updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $2 AND status = 'held'`,
          [dep.id, tenantId, withResolution(dep.notes, "applied_visit_completed")],
        );
        if (n > 0) outcome.appliedVisit++; else outcome.skipped++;
        continue;
      }

      const deadBooking = ["CANCELLED", "CANCELED", "ABANDONED"].includes(bkStatus);
      const liveCrm = appt !== null && !TERMINAL_CRM.includes(crmStatus);

      // A no-show — marked, or past-due and never transitioned — is the
      // tenant's fee rule's event. Run it exactly as the admin
      // transition does (idempotent; applies this deposit if it fits).
      if (appt && (crmStatus === "no_show" || (liveCrm && !deadBooking))) {
        if (!rules) rules = await getBookingRules(tenantId).catch(() => null);
        if (rules && rules.noShowFee > 0) {
          await applyBookingFee({
            tenantId,
            appointmentId: appt.id,
            customerId: dep.customer_id,
            appointmentNumber: appt.appointment_number,
            startsAt: appt.starts_at,
            sourceAppointmentId: wizardId,
            kind: "no_show",
          }).catch(() => null);
          const after = await pgQuery<{ status: string }>(
            `SELECT status FROM public.commerce_deposits WHERE id = $1::uuid AND tenant_id = $2`,
            [dep.id, tenantId],
          );
          if (after[0] && after[0].status !== "held") { outcome.feeApplied++; continue; }
        }
      }

      // Still held → deliberate customer credit, annotated once.
      if (!hasResolution(dep.notes)) {
        const n = await pgExec(
          `UPDATE public.commerce_deposits SET notes = $3, updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $2 AND status = 'held'`,
          [dep.id, tenantId, withResolution(dep.notes, "held_as_customer_credit")],
        );
        if (n > 0) outcome.credited++; else outcome.skipped++;
      } else {
        outcome.skipped++;
      }
    } catch {
      outcome.skipped++;
    }
  }
  return outcome;
}
