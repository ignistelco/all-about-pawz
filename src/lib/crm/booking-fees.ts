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
// single invoice record (public.acct_ar_invoices — the enterprise AR
// table the Invoices UI, send path, payments and statements all run
// on), owed by the customer and visible on their CRM profile. It is
// NEVER a silent card charge. The invoice links back to the
// appointment through appointment_id, and the customer through
// source_customer_id (the CRM id) + the tenant's AR customer.
//
// A deposit the shop already HOLDS for that appointment
// (commerce_deposits, status 'held') is applied against the fee first:
// the deposit row flips to 'applied', its applied_invoice_id stores
// this invoice's id (the composite FK to acct_ar_invoices — fillable
// since the 2026-10-13 consolidation), the amount lands in the
// invoice's deposit_paid counter, and the link is ALSO recorded in the
// invoice notes for human readers. A held deposit LARGER than the fee
// is left held (deposits are not split) and the invoice says so in its
// notes, for staff to apply manually.
//
// Idempotent per (appointment, kind): the fee invoice carries a
// machine tag in its notes and a re-fired transition finds it and
// charges nothing twice.
// ---------------------------------------------------------------------------

import { pgQuery, pgQueryStrict } from "@/lib/pg";
import {
  ensureAcctCustomer,
  resolveEntityId,
  resolveRevenueAccountId,
  type SqlFn,
} from "@/lib/accounting/invoice-store";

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
 *
 * The read is STRICT (pgQueryStrict): "the tenant has no rule" and
 * "the rule read FAILED" must never collapse into the same answer.
 * pgQuery swallows failures into [], which made a DB hiccup
 * indistinguishable from deposits-off — checkout then silently
 * charged a $0 deposit for a tenant whose rule says $25. A failed
 * read now THROWS, and callers must let it fail the request loudly
 * (5xx at the route boundary) instead of quoting a $0 deposit the
 * tenant never set. Only a successful read can say "no deposit".
 */
export async function getBookingDepositRule(tenantId: string): Promise<BookingDepositRule> {
  const rows = await pgQueryStrict<{ content_key: string; value_text: string | null }>(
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
    `SELECT id::text AS id, invoice_number AS number FROM public.acct_ar_invoices
      WHERE tenant_id = $1 AND appointment_id = $2::uuid AND notes LIKE $3
      ORDER BY created_at LIMIT 1`,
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
    `SELECT (COALESCE(MAX(NULLIF(regexp_replace(invoice_number, '\\D', '', 'g'), '')::bigint), 0) + 1)::text AS next
       FROM public.acct_ar_invoices WHERE tenant_id = $1 AND invoice_number LIKE 'INV-%'`,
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

  // Enterprise placement: entity + the tenant's AR customer for the CRM
  // customer (resolved/created by external id). Money counters are
  // DISJOINT on acct_ar_invoices — the applied deposit lands ONLY in
  // deposit_paid (amount_paid is tendered payments), so the canonical
  // balance (total − paid − credited − deposit) is the fee remainder.
  const q: SqlFn = async (text, params) => pgQuery(text, params as any);
  const entityId = await resolveEntityId(q, tenantId);
  if (!entityId) throw new Error("no accounting entity configured for this tenant");
  const acctCustomerId = await ensureAcctCustomer(q, tenantId, { sourceId: customerId });
  const revenueAccountId = await resolveRevenueAccountId(q, tenantId);
  if (!revenueAccountId) throw new Error("no revenue account configured for this tenant");

  const status = balance === 0 ? "paid" : depositApplied > 0 ? "partially_paid" : "posted";
  const inserted = await pgQuery<{ id: string }>(
    `INSERT INTO public.acct_ar_invoices
       (tenant_id, entity_id, customer_id, source_customer_id, appointment_id,
        invoice_number, status, invoice_date, due_date, currency,
        subtotal, tax_total, discount_total, total,
        amount_paid, amount_credited, deposit_paid, notes, paid_at)
     VALUES ($1, $2::uuid, $3::uuid, $4, $5::uuid, $6,
             $7::public.acct_document_status, CURRENT_DATE, $8::date, 'USD',
             $9, 0, 0, $9, 0, 0, $10, $11,
             CASE WHEN $12 THEN now() ELSE NULL END)
     RETURNING id::text AS id`,
    [
      tenantId,
      entityId,
      acctCustomerId,
      customerId,
      appointmentId,
      number,
      status,
      dueDate,
      fee,
      depositApplied,
      notesParts.join(" "),
      balance === 0,
    ],
  );
  const invoiceId = inserted[0]?.id;
  if (!invoiceId) throw new Error(`booking fee invoice ${number} could not be saved`);

  await pgQuery(
    `INSERT INTO public.acct_ar_invoice_lines
       (invoice_id, line_no, description, quantity, unit_price, discount_amount, line_subtotal, tax_amount, revenue_account_id)
     VALUES ($1::uuid, 1, $2, 1, $3, 0, $3, 0, $4::uuid)`,
    [invoiceId, label, fee, revenueAccountId],
  );

  if (depositApplies && deposit) {
    // The deposit↔invoice link is now stored for real:
    // commerce_deposits.applied_invoice_id carries a composite FK to
    // acct_ar_invoices, and this invoice IS an acct_ar_invoices row.
    // (Pre-consolidation this flip had to leave the column null and
    // carry the link in the invoice notes only.) The notes link stays
    // as the human-readable record alongside the FK.
    await pgQuery(
      `UPDATE public.commerce_deposits
          SET status = 'applied', applied_invoice_id = $3::uuid, updated_at = now()
        WHERE id = $1::uuid AND tenant_id = $2 AND status = 'held'`,
      [deposit.id, tenantId, invoiceId],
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
