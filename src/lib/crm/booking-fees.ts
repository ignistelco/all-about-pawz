// ---------------------------------------------------------------------------
// Booking Rules enforcement — per-tenant cancellation / no-show fees.
//
// The rules themselves are tenant configuration, written by the Booking
// Rules settings screen (Settings → Booking Rules) and the SA-103/104
// quick actions into cms_global_content at locale 'en-US' — the same
// store /api/admin/settings reads. Every tenant (owner, franchisee,
// seller) carries their OWN rows; this module always reads by tenant_id
// and never falls back to a global or default fee: a rule that is unset
// or 0 means NO fee. (The settings UI merges display defaults for the
// form; enforcement reads only what the tenant actually saved.)
//
// When an appointment is marked no_show, or cancelled inside the
// tenant's cutoff window, the fee becomes a real open invoice on the
// canonical store (public.invoices — the table the Invoices UI, send
// path, payments and statements all run on), owed by the customer and
// visible on their CRM profile. It is NEVER a silent card charge.
//
// A deposit the shop already HOLDS for that appointment
// (commerce_deposits, status 'held') is applied against the fee first:
// the deposit row flips to 'applied' and the invoice's balance drops
// by the applied amount (the deposit↔invoice link is recorded in the
// invoice notes — commerce_deposits.applied_invoice_id has an FK to
// acct_ar_invoices and cannot hold a public.invoices id; same pattern
// as B.3's apply_deposit_to_invoice). A held deposit LARGER than the
// fee is left held (deposits are not split) and the invoice says so in
// its notes, for staff to apply manually.
//
// Idempotent per (appointment, kind): the fee invoice carries a
// machine tag in its notes and a re-fired transition finds it and
// charges nothing twice.
// ---------------------------------------------------------------------------

import { pgQuery } from "@/lib/pg";

export interface BookingRules {
  cancellationFee: number;
  cancellationCutoffHours: number | null;
  noShowFee: number;
}

export interface BookingDepositRule {
  /** booking_require_deposit — the tenant turned the deposit ON. */
  required: boolean;
  /** booking_deposit_flat_amount (dollars) — overrides percent when > 0. */
  flatAmount: number;
  /** booking_deposit_percent — percent of the booking total. */
  percent: number;
}

/**
 * The tenant's stored booking-DEPOSIT rule (Sunny ruling 2026-10-13:
 * the deposit is the tenant's booking-rule setting, never a global
 * constant). Same store and discipline as the fee rules above: stored
 * rows only, read by tenant_id, locale 'en-US'. No stored rule, the
 * toggle off, or no amount set means NO deposit is charged — honest
 * absence, never a baked-in default.
 */
export async function getBookingDepositRule(tenantId: string): Promise<BookingDepositRule> {
  const rows = await pgQuery<{ content_key: string; value_text: string | null }>(
    `SELECT content_key, value_text FROM public.cms_global_content
      WHERE tenant_id = $1 AND locale = 'en-US'
        AND content_key IN ('booking_require_deposit', 'booking_deposit_flat_amount', 'booking_deposit_percent')`,
    [tenantId],
  );
  const map = new Map(rows.map((r) => [r.content_key, r.value_text]));
  const raw = map.get("booking_require_deposit");
  const required = raw !== undefined && raw !== null && ["true", "1", "yes"].includes(String(raw).trim().toLowerCase());
  const num = (k: string): number => {
    const v = Number(map.get(k));
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  return {
    required,
    flatAmount: num("booking_deposit_flat_amount"),
    percent: num("booking_deposit_percent"),
  };
}

/**
 * The deposit, in cents, for a booking total under a rule. Flat wins
 * over percent (the settings screen's own semantics); percent is of
 * the total; the result never exceeds the total. 0 = no deposit due.
 * A percent rule with an unknown total (0) yields 0 — a percentage of
 * nothing is nothing, never a guessed flat amount.
 */
export function depositCentsForRule(rule: BookingDepositRule, totalCents: number): number {
  if (!rule.required) return 0;
  let cents = 0;
  if (rule.flatAmount > 0) cents = Math.round(rule.flatAmount * 100);
  else if (rule.percent > 0 && totalCents > 0) cents = Math.round((totalCents * rule.percent) / 100);
  if (cents <= 0) return 0;
  return totalCents > 0 ? Math.min(cents, totalCents) : cents;
}

/** Rule + total in one call — the booking flow / pay action path. */
export async function bookingDepositCents(tenantId: string, totalCents: number): Promise<number> {
  return depositCentsForRule(await getBookingDepositRule(tenantId), totalCents);
}

export interface BookingFeeResult {
  applied: boolean;
  kind: "no_show" | "late_cancellation";
  fee: number;
  invoiceId?: string;
  invoiceNumber?: string;
  depositApplied?: number;
  reason?: string;
}

const money = (n: number) => Math.round(n * 100) / 100;

/** The tenant's stored booking rules. Unset keys → fee 0 / no cutoff. */
export async function getBookingRules(tenantId: string): Promise<BookingRules> {
  const rows = await pgQuery<{ content_key: string; value_text: string | null }>(
    `SELECT content_key, value_text FROM public.cms_global_content
      WHERE tenant_id = $1 AND locale = 'en-US'
        AND content_key IN ('booking_cancellation_fee', 'booking_cancellation_cutoff_hours', 'booking_no_show_fee')`,
    [tenantId],
  );
  const map = new Map(rows.map((r) => [r.content_key, r.value_text]));
  const num = (k: string): number | null => {
    const raw = map.get(k);
    if (raw === undefined || raw === null || String(raw).trim() === "") return null;
    const v = Number(raw);
    return Number.isFinite(v) ? v : null;
  };
  return {
    cancellationFee: num("booking_cancellation_fee") ?? 0,
    cancellationCutoffHours: num("booking_cancellation_cutoff_hours"),
    noShowFee: num("booking_no_show_fee") ?? 0,
  };
}

/**
 * Charge the configured fee for a no_show / cancel transition that has
 * ALREADY committed. Returns what happened; callers surface it in their
 * response/audit. Never throws for a missing rule — only for DB failure,
 * and callers treat that as best-effort (the transition stands).
 */
export async function applyBookingFee(args: {
  tenantId: string;
  appointmentId: string;
  customerId: string | null;
  appointmentNumber: string | null;
  startsAt: string | null;
  /** The originating wizard booking id (crm_appointments.source_appointment_id), when any. */
  sourceAppointmentId?: string | null;
  kind: "no_show" | "late_cancellation";
}): Promise<BookingFeeResult> {
  const { tenantId, appointmentId, customerId, kind } = args;
  const base: BookingFeeResult = { applied: false, kind, fee: 0 };
  if (!customerId) return { ...base, reason: "appointment has no customer" };

  const rules = await getBookingRules(tenantId);
  const fee = money(kind === "no_show" ? rules.noShowFee : rules.cancellationFee);
  if (!(fee > 0)) return { ...base, fee: 0, reason: "no fee configured for this tenant" };

  if (kind === "late_cancellation") {
    // The fee is for cancelling INSIDE the cutoff window before the
    // appointment starts. No stored cutoff → the tenant configured a
    // fee with no window, so it applies to any pre-start cancellation.
    // A cancellation after the start time is not a late cancel (it is
    // effectively a no-show, which has its own transition + fee).
    if (!args.startsAt) return { ...base, fee, reason: "appointment has no start time" };
    const hoursUntilStart = (new Date(args.startsAt).getTime() - Date.now()) / 3_600_000;
    if (hoursUntilStart < 0) return { ...base, fee, reason: "cancelled after start — not a late cancellation" };
    if (rules.cancellationCutoffHours !== null && hoursUntilStart > rules.cancellationCutoffHours) {
      return { ...base, fee, reason: "cancelled outside the cutoff window" };
    }
  }

  // Idempotency: a fee invoice for this appointment + kind already exists?
  const tag = `booking-fee:${kind}:${appointmentId}`;
  const existing = await pgQuery<{ id: string; number: string }>(
    `SELECT id, number FROM public.invoices
      WHERE tenant_id = $1 AND "bookingId" = $2 AND notes LIKE $3
      ORDER BY "createdAt" LIMIT 1`,
    [tenantId, appointmentId, `%${tag}%`],
  );
  if (existing.length > 0) {
    return { ...base, fee, reason: "fee already charged", invoiceId: existing[0].id, invoiceNumber: existing[0].number };
  }

  // A deposit the shop already holds for THIS appointment applies
  // first (never split). Two real linkages exist in the data: deposits
  // collected against the appointment carry appointment_id; deposits
  // collected by the booking webhook carry the wizard booking id in
  // their notes, and the appointment points back at it via
  // source_appointment_id. Follow stored keys only — a customer-level
  // deposit with no link to this appointment is not this appointment's
  // deposit and is never grabbed.
  const deposits = await pgQuery<{ id: string; amount: string; deposit_number: string }>(
    `SELECT id, amount::text AS amount, deposit_number FROM public.commerce_deposits
      WHERE tenant_id = $1 AND status = 'held'
        AND (appointment_id = $2::uuid
             OR ($4::text IS NOT NULL AND customer_id = $3::uuid AND deposit_type = 'booking'
                 AND CASE WHEN notes LIKE '{%' THEN notes::jsonb ->> 'bookingId' END = $4))
      ORDER BY (appointment_id = $2::uuid) DESC, created_at
      LIMIT 1`,
    [tenantId, appointmentId, customerId, args.sourceAppointmentId ?? null],
  );
  const deposit = deposits[0]
    ? { id: deposits[0].id, number: deposits[0].deposit_number, amount: money(Number(deposits[0].amount) || 0) }
    : null;
  const depositApplies = deposit !== null && deposit.amount > 0 && deposit.amount <= fee;
  const depositApplied = depositApplies ? deposit!.amount : 0;

  // Canonical invoice number: next INV-#### for the tenant (the same
  // sequence the recurring generator and UI create path share).
  const seq = await pgQuery<{ next: string }>(
    `SELECT (COALESCE(MAX(NULLIF(regexp_replace(number, '\\D', '', 'g'), '')::bigint), 0) + 1)::text AS next
       FROM public.invoices WHERE tenant_id = $1 AND number LIKE 'INV-%'`,
    [tenantId],
  );
  const number = `INV-${String(seq[0]?.next ?? "1").padStart(4, "0")}`;

  const balance = money(fee - depositApplied);
  const label = kind === "no_show" ? "No-show fee" : "Late cancellation fee";
  const apptLabel = args.appointmentNumber ? `appointment ${args.appointmentNumber}` : "appointment";
  const notesParts = [`${label} — ${apptLabel}.`];
  if (depositApplies && deposit) notesParts.push(`Held deposit ${deposit.number} of $${depositApplied.toFixed(2)} applied.`);
  if (deposit && !depositApplies && deposit.amount > fee) {
    notesParts.push(`A held deposit of $${deposit.amount.toFixed(2)} exceeds this fee and was left held for staff to apply.`);
  }
  notesParts.push(`[${tag}]`);
  const dueDate = new Date().toISOString().slice(0, 10);

  const inserted = await pgQuery<{ id: string }>(
    `INSERT INTO public.invoices
       (id, tenant_id, "customerId", "bookingId", number, status, subtotal, total,
        "depositPaid", "balanceDue", amount_paid, currency, "dueDate", notes, "paidAt",
        "createdAt", "updatedAt")
     VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6::text, $6::text, $7::text, $8::text,
             $7::numeric, 'USD', $9::date, $10,
             CASE WHEN $11 THEN now() ELSE NULL END, now(), now())
     RETURNING id`,
    [
      tenantId,
      customerId,
      appointmentId,
      number,
      balance === 0 ? "PAID" : "UNPAID",
      fee,
      depositApplied,
      balance,
      dueDate,
      notesParts.join(" "),
      balance === 0,
    ],
  );
  const invoiceId = inserted[0]?.id;
  if (!invoiceId) throw new Error(`booking fee invoice ${number} could not be saved`);

  await pgQuery(
    `INSERT INTO public.invoice_items
       (id, tenant_id, "invoiceId", description, quantity, "unitPrice", "totalPrice", "createdAt")
     VALUES (gen_random_uuid()::text, $1, $2, $3, 1, $4, $4, now())`,
    [tenantId, invoiceId, label, fee],
  );

  if (depositApplies && deposit) {
    // commerce_deposits.applied_invoice_id carries a composite FK to
    // acct_ar_invoices — a public.invoices id cannot be stored there
    // (the same constraint B.3's apply_deposit_to_invoice works
    // around). Follow that established pattern: flip the status and
    // leave the column null; the link lives in this invoice's notes
    // (deposit number + amount), the customer note the caller writes,
    // and the fee result returned to the UI.
    await pgQuery(
      `UPDATE public.commerce_deposits
          SET status = 'applied', applied_invoice_id = NULL, updated_at = now()
        WHERE id = $1::uuid AND tenant_id = $2 AND status = 'held'`,
      [deposit.id, tenantId],
    );
  }

  return {
    applied: true,
    kind,
    fee,
    invoiceId,
    invoiceNumber: number,
    depositApplied,
  };
}
