import Stripe from "stripe";
import { pgQueryStrict } from "@/lib/pg";
import { getAffiliateSettings } from "@/lib/affiliate-settings";
import { sendAffiliateEvent } from "@/lib/affiliate-hooks";
import { sendUserNotification } from "@/lib/notifications";
import {
  PayoutExecutionError,
  payoutModeGate,
} from "@/lib/payments/execution-gate";

export { PayoutExecutionError };

// ---------------------------------------------------------------------------
// AFFILIATE MONEY SPINE — the writers the portal's readers always assumed.
//
// Before BL-4 the affiliate estate could record an application, a link
// and a click — and nothing else. affiliate_conversions,
// affiliate_commissions, affiliate_payouts and affiliate_payout_methods
// had NO writer anywhere: checkout never attributed, no commission rate
// existed, approval needed manual SQL, payouts could not be requested
// or executed. This module is the missing half, end to end:
//
//   click (/r/[code] sets the aap_aff cookie)
//     → checkout stamps the code into Stripe metadata
//       → webhook (order paid) calls recordAffiliateConversionForOrder()
//         → affiliate_conversions row + affiliate_commissions row
//           (rate read from administered settings — never invented)
//           → admin approves the commission (desk)
//             → affiliate requests a payout against approved balance
//               → admin executes: Stripe transfer to the affiliate's
//                 Connect account on their default payout method (or an
//                 admin-confirmed manual settlement), commissions flip
//                 to 'paid', payout.paid fires.
//
// Every state change fires the matching affiliate webhook event and an
// in-app notification (user_notifications) — the four money events the
// hooks engine defined but nobody emitted now have emitters.
// ---------------------------------------------------------------------------

export const AFFILIATE_COOKIE = "aap_aff";

const APPROVED_STATUSES = ["active", "approved"];

/** Parse the attribution code out of a raw Cookie header (checkout routes). */
export function affiliateCodeFromCookieHeader(
  header: string | null | undefined,
): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === AFFILIATE_COOKIE) {
      const value = decodeURIComponent(rest.join("=") || "").trim();
      return value || null;
    }
  }
  return null;
}

export interface Attribution {
  linkId: string;
  affiliateId: string;
  tenantId: string;
  code: string;
  subId: string | null;
  profileStatus: string;
}

/** Resolve a tracking code to its link + affiliate, or null. */
export async function resolveAttribution(
  code: string,
): Promise<Attribution | null> {
  const rows = await pgQueryStrict<{
    link_id: string;
    affiliate_id: string;
    tenant_id: string;
    code: string;
    sub_id: string | null;
    profile_status: string;
  }>(
    `SELECT l.id AS link_id, l.affiliate_id, l.tenant_id, l.code, l.sub_id,
            p.status AS profile_status
       FROM public.affiliate_links l
       JOIN public.affiliate_profiles p ON p.id = l.affiliate_id
      WHERE l.code = $1 AND l.active = true
      LIMIT 1`,
    [code],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    linkId: row.link_id,
    affiliateId: row.affiliate_id,
    tenantId: row.tenant_id,
    code: row.code,
    subId: row.sub_id,
    profileStatus: row.profile_status,
  };
}

interface ProfileRow {
  id: string;
  tenant_id: string;
  user_id: string | null;
  email: string;
  display_name: string | null;
  status: string;
  tier: string;
}

async function loadProfile(affiliateId: string): Promise<ProfileRow | null> {
  const rows = await pgQueryStrict<ProfileRow>(
    `SELECT id, tenant_id, user_id, email, display_name, status, tier
       FROM public.affiliate_profiles WHERE id = $1 LIMIT 1`,
    [affiliateId],
  );
  return rows[0] ?? null;
}

/** In-app notification for the affiliate (no-op until the profile is claimed). */
async function notifyAffiliate(
  profile: ProfileRow,
  type: string,
  title: string,
  body: string,
): Promise<void> {
  if (!profile.user_id) return;
  await sendUserNotification({
    userId: profile.user_id,
    notificationType: type,
    title,
    body,
    actionUrl: "/affiliate/dashboard",
    metadata: { affiliate_id: profile.id },
  }).catch(() => undefined);
}

const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

// ---------------------------------------------------------------------------
// Conversion + commission writer (called by the Stripe webhook when a
// shop order carrying affiliate attribution is paid).
// ---------------------------------------------------------------------------

export interface ConversionResult {
  recorded: boolean;
  reason?: string;
  conversionId?: string;
  commissionId?: string;
  commissionCents?: number;
  rateBps?: number | null;
}

export async function recordAffiliateConversionForOrder(opts: {
  orderId: string;
  amountCents: number;
  affiliateCode: string | null | undefined;
}): Promise<ConversionResult> {
  const code = (opts.affiliateCode || "").trim();
  if (!code) return { recorded: false, reason: "no_code" };
  if (!opts.orderId) return { recorded: false, reason: "no_order" };

  const attribution = await resolveAttribution(code);
  if (!attribution) return { recorded: false, reason: "unresolved_code" };
  if (!APPROVED_STATUSES.includes(attribution.profileStatus)) {
    return { recorded: false, reason: "affiliate_not_active" };
  }

  // Idempotency: one conversion per order, enforced in code and by the
  // partial unique index on affiliate_conversions(order_id).
  const existing = await pgQueryStrict<{ id: string }>(
    `SELECT id FROM public.affiliate_conversions WHERE order_id = $1 LIMIT 1`,
    [opts.orderId],
  );
  if (existing.length) {
    return { recorded: false, reason: "duplicate", conversionId: existing[0].id };
  }

  const settings = await getAffiliateSettings();
  const rateBps = settings.commissionRateBps;
  const amountDollars = opts.amountCents / 100;
  // The rate is administered (app_settings). When the owner has not set
  // one, the conversion still records — at $0 commission, with the
  // ledger saying so. A percentage is never invented here.
  const commissionCents =
    rateBps === null ? 0 : Math.round((opts.amountCents * rateBps) / 10000);

  const convRows = await pgQueryStrict<{ id: string }>(
    `INSERT INTO public.affiliate_conversions
       (tenant_id, affiliate_id, link_id, order_id, amount, commission_amount, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending')
     RETURNING id`,
    [
      attribution.tenantId,
      attribution.affiliateId,
      attribution.linkId,
      opts.orderId,
      amountDollars,
      commissionCents / 100,
    ],
  ).catch((e: { code?: string }) => {
    // 23505 = the unique index fired under a webhook retry race.
    if (e?.code === "23505") return [] as { id: string }[];
    throw e;
  });
  const conversion = convRows[0];
  if (!conversion) return { recorded: false, reason: "duplicate" };

  const rateLabel =
    rateBps === null
      ? "no program rate configured at conversion time"
      : `${(rateBps / 100).toFixed(2)}% program rate`;
  const commRows = await pgQueryStrict<{ id: string }>(
    `INSERT INTO public.affiliate_commissions
       (tenant_id, affiliate_id, conversion_id, amount_cents, status, description)
     VALUES ($1, $2, $3, $4, 'pending', $5)
     RETURNING id`,
    [
      attribution.tenantId,
      attribution.affiliateId,
      conversion.id,
      commissionCents,
      `Commission on order ${opts.orderId} (${rateLabel})`,
    ],
  );

  void sendAffiliateEvent(attribution.affiliateId, "conversion.created", {
    conversion_id: conversion.id,
    order_id: opts.orderId,
    link_id: attribution.linkId,
    code: attribution.code,
    sub_id: attribution.subId,
    amount: amountDollars,
    commission_amount_cents: commissionCents,
    rate_bps: rateBps,
  });

  const profile = await loadProfile(attribution.affiliateId);
  if (profile) {
    await notifyAffiliate(
      profile,
      "affiliate_commission",
      "New commission earned",
      `A ${money(commissionCents)} commission from order ${opts.orderId} is pending approval in your Treasury.`,
    );
  }

  return {
    recorded: true,
    conversionId: conversion.id,
    commissionId: commRows[0]?.id,
    commissionCents,
    rateBps,
  };
}

// ---------------------------------------------------------------------------
// Commission lifecycle (admin desk).
// ---------------------------------------------------------------------------

export async function approveAffiliateCommission(
  commissionId: string,
): Promise<{ id: string; affiliate_id: string; amount_cents: number }> {
  const rows = await pgQueryStrict<{
    id: string;
    affiliate_id: string;
    amount_cents: number;
    status: string;
    conversion_id: string | null;
  }>(
    `SELECT id, affiliate_id, amount_cents, status, conversion_id
       FROM public.affiliate_commissions WHERE id = $1 LIMIT 1`,
    [commissionId],
  );
  const row = rows[0];
  if (!row) throw new PayoutExecutionError("NOT_FOUND", "Commission not found");
  if (row.status !== "pending") {
    throw new PayoutExecutionError(
      "BAD_STATE",
      `Commission is "${row.status}"; only a pending commission can be approved`,
    );
  }
  await pgQueryStrict(
    `UPDATE public.affiliate_commissions SET status = 'approved' WHERE id = $1`,
    [commissionId],
  );
  // The desk response must carry the new state: before this fix it
  // returned the pre-update row, so the UI showed "pending" for a
  // commission the DB had already approved (proven in the 2026-10-24
  // signed-in payout walk).
  row.status = "approved";
  // The conversion record tracks the same lifecycle as its commission —
  // before this, a good conversion sat at 'pending' forever.
  if (row.conversion_id) {
    await pgQueryStrict(
      `UPDATE public.affiliate_conversions SET status = 'approved' WHERE id = $1`,
      [row.conversion_id],
    );
  }
  void sendAffiliateEvent(row.affiliate_id, "commission.approved", {
    commission_id: row.id,
    amount_cents: row.amount_cents,
  });
  const profile = await loadProfile(row.affiliate_id);
  if (profile) {
    await notifyAffiliate(
      profile,
      "affiliate_commission",
      "Commission approved",
      `A ${money(row.amount_cents)} commission was approved and is now in your available balance.`,
    );
  }
  return row;
}

/** Detach a commission from a still-unpaid payout request, shrinking the
 * request by the commission's amount (or cancelling it when nothing
 * remains). Shared by reversal and the dispute freeze: a commission that
 * leaves payout eligibility must never ride inside an open payout. */
async function detachCommissionFromOpenPayout(row: {
  id: string;
  payout_id: string | null;
  amount_cents: number;
}): Promise<void> {
  if (!row.payout_id) return;
  const payoutRows = await pgQueryStrict<{ amount_cents: number; status: string }>(
    `SELECT amount_cents, status FROM public.affiliate_payouts WHERE id = $1`,
    [row.payout_id],
  );
  const payout = payoutRows[0];
  if (payout && payout.status !== "paid") {
    const remaining = payout.amount_cents - row.amount_cents;
    if (remaining <= 0) {
      await pgQueryStrict(
        `UPDATE public.affiliate_payouts SET status = 'cancelled', amount_cents = 0 WHERE id = $1`,
        [row.payout_id],
      );
    } else {
      await pgQueryStrict(
        `UPDATE public.affiliate_payouts SET amount_cents = $1 WHERE id = $2`,
        [remaining, row.payout_id],
      );
    }
  }
  await pgQueryStrict(
    `UPDATE public.affiliate_commissions SET payout_id = NULL WHERE id = $1`,
    [row.id],
  );
}

export async function reverseAffiliateCommission(
  commissionId: string,
): Promise<{ id: string; affiliate_id: string; amount_cents: number }> {
  const rows = await pgQueryStrict<{
    id: string;
    affiliate_id: string;
    amount_cents: number;
    status: string;
    payout_id: string | null;
  }>(
    `SELECT id, affiliate_id, amount_cents, status, payout_id
       FROM public.affiliate_commissions WHERE id = $1 LIMIT 1`,
    [commissionId],
  );
  const row = rows[0];
  if (!row) throw new PayoutExecutionError("NOT_FOUND", "Commission not found");
  if (row.status === "paid" || row.status === "reversed") {
    throw new PayoutExecutionError(
      "BAD_STATE",
      `Commission is "${row.status}" and cannot be reversed`,
    );
  }
  // If the commission is attached to a still-unpaid payout request,
  // detach it and shrink (or cancel) that request in the same move.
  await detachCommissionFromOpenPayout(row);
  await pgQueryStrict(
    `UPDATE public.affiliate_commissions
        SET status = 'reversed', payout_id = NULL WHERE id = $1`,
    [commissionId],
  );
  const profile = await loadProfile(row.affiliate_id);
  if (profile) {
    await notifyAffiliate(
      profile,
      "affiliate_commission",
      "Commission reversed",
      `A ${money(row.amount_cents)} commission was reversed. See your Treasury ledger for the entry.`,
    );
  }
  return row;
}

// ---------------------------------------------------------------------------
// Webhook-driven commission outcomes (refund / dispute).
//
// The admin desk reverses commissions by hand (above). These are the
// automatic legs the Stripe webhook calls: money that comes back to the
// platform — a full refund, or a dispute the platform lost — must take
// its commission with it, or the affiliate is paid on revenue the
// platform no longer has. A dispute that is still OPEN freezes the
// commission (status 'disputed' is outside payout eligibility, which
// requires 'approved'); a WON dispute returns it to the approval queue —
// never straight to approved, so no money moves without the desk.
// Resolution walks the chain the conversion writer built:
// payment intent -> commerce order -> conversion -> commission.
// ---------------------------------------------------------------------------

export type AffiliateMoneyEventResult =
  | {
      applied: true;
      action: "reversed" | "disputed" | "restored";
      commissionId: string;
    }
  | {
      applied: false;
      reason:
        | "no_commission"
        | "already_paid"
        | "already_reversed"
        | "already_disputed"
        | "not_disputed";
    };

interface CommissionForOrder {
  commissionId: string;
  conversionId: string;
  affiliateId: string;
  status: string;
  payoutId: string | null;
  amountCents: number;
}

async function commissionForPaymentIntent(
  paymentIntentId: string,
): Promise<CommissionForOrder | null> {
  const rows = await pgQueryStrict<{
    commission_id: string;
    conversion_id: string;
    affiliate_id: string;
    status: string;
    payout_id: string | null;
    amount_cents: number;
  }>(
    `SELECT cm.id AS commission_id, cm.conversion_id, cm.affiliate_id, cm.status,
            cm.payout_id, cm.amount_cents
       FROM public.commerce_orders o
       JOIN public.affiliate_conversions v ON v.order_id = o.id::text
       JOIN public.affiliate_commissions cm ON cm.conversion_id = v.id
      WHERE o.stripe_payment_intent_id = $1
      LIMIT 1`,
    [paymentIntentId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    commissionId: row.commission_id,
    conversionId: row.conversion_id,
    affiliateId: row.affiliate_id,
    status: row.status,
    payoutId: row.payout_id,
    amountCents: row.amount_cents,
  };
}

/**
 * AFFILIATE COMMISSION BACKFILL — the self-repair leg of the conversion
 * writer.
 *
 * If a conversion row ever exists without its commission row — a
 * commission insert that failed after the conversion committed, or a
 * conversion written by an older writer — recordAffiliateConversion
 * ForOrder treats the conversion as a duplicate and returns, so the
 * affiliate would never be paid and nothing would ever say why.
 *
 * This leg runs on every affiliate-attributed checkout completion,
 * AFTER the writer: for each conversion of the order that still has no
 * commission, it writes the commission at the CURRENT program rate —
 * the rate the conversion was always owed (its $0.00 snapshot is the
 * injury, not the price). One commission per conversion, enforced by
 * the NOT EXISTS guard + the unique index on
 * affiliate_commissions(conversion_id). When no rate is configured the
 * commission records at $0 with the reason in its description — the
 * same honesty rule as the writer.
 */
export async function backfillAffiliateCommissionsForOrder(opts: {
  orderId: string;
}): Promise<{ backfilled: number }> {
  if (!opts.orderId) return { backfilled: 0 };
  const orphans = await pgQueryStrict<{
    id: string;
    tenant_id: string;
    affiliate_id: string;
    amount: string;
  }>(
    `SELECT v.id, v.tenant_id, v.affiliate_id, v.amount
       FROM public.affiliate_conversions v
      WHERE v.order_id = $1
        AND v.status <> 'reversed'
        AND NOT EXISTS (
          SELECT 1 FROM public.affiliate_commissions cm
           WHERE cm.conversion_id = v.id
        )`,
    [opts.orderId],
  );
  if (!orphans.length) return { backfilled: 0 };

  const settings = await getAffiliateSettings();
  const rateBps = settings.commissionRateBps;
  const rateLabel =
    rateBps === null
      ? "no program rate configured"
      : `${(rateBps / 100).toFixed(2)}% program rate`;

  let backfilled = 0;
  for (const conv of orphans) {
    const amountCents = Math.round(Number(conv.amount || 0) * 100);
    const commissionCents =
      rateBps === null ? 0 : Math.round((amountCents * rateBps) / 10000);
    const inserted = await pgQueryStrict<{ id: string }>(
      `INSERT INTO public.affiliate_commissions
         (tenant_id, affiliate_id, conversion_id, amount_cents, status, description)
       VALUES ($1, $2, $3, $4, 'pending', $5)
       ON CONFLICT (conversion_id) DO NOTHING
       RETURNING id`,
      [
        conv.tenant_id,
        conv.affiliate_id,
        conv.id,
        commissionCents,
        `Commission on order ${opts.orderId} (${rateLabel}) — backfilled: the conversion predates the commission writer`,
      ],
    ).catch(() => [] as { id: string }[]);
    if (!inserted.length) continue;
    backfilled += 1;
    await pgQueryStrict(
      `UPDATE public.affiliate_conversions SET commission_amount = $1 WHERE id = $2`,
      [commissionCents / 100, conv.id],
    );
    void sendAffiliateEvent(conv.affiliate_id, "conversion.created", {
      conversion_id: conv.id,
      order_id: opts.orderId,
      amount: Number(conv.amount || 0),
      commission_amount_cents: commissionCents,
      rate_bps: rateBps,
      backfilled: true,
    });
    const profile = await loadProfile(conv.affiliate_id);
    if (profile) {
      await notifyAffiliate(
        profile,
        "affiliate_commission",
        "New commission earned",
        `A ${money(commissionCents)} commission from order ${opts.orderId} is pending approval in your Treasury.`,
      );
    }
  }
  return { backfilled };
}

/** Full refund, or a dispute the platform lost: reverse the commission. */
export async function reverseAffiliateCommissionForPaymentIntent(
  paymentIntentId: string,
): Promise<AffiliateMoneyEventResult> {
  if (!paymentIntentId) return { applied: false, reason: "no_commission" };
  const found = await commissionForPaymentIntent(paymentIntentId);
  if (!found) return { applied: false, reason: "no_commission" };
  if (found.status === "paid") return { applied: false, reason: "already_paid" };
  if (found.status === "reversed")
    return { applied: false, reason: "already_reversed" };
  await reverseAffiliateCommission(found.commissionId);
  await pgQueryStrict(
    `UPDATE public.affiliate_conversions SET status = 'reversed' WHERE id = $1`,
    [found.conversionId],
  );
  return { applied: true, action: "reversed", commissionId: found.commissionId };
}

/** Dispute opened: freeze the commission until the dispute resolves. */
export async function disputeAffiliateCommissionForPaymentIntent(
  paymentIntentId: string,
): Promise<AffiliateMoneyEventResult> {
  if (!paymentIntentId) return { applied: false, reason: "no_commission" };
  const found = await commissionForPaymentIntent(paymentIntentId);
  if (!found) return { applied: false, reason: "no_commission" };
  if (found.status === "paid") return { applied: false, reason: "already_paid" };
  if (found.status === "reversed")
    return { applied: false, reason: "already_reversed" };
  if (found.status === "disputed")
    return { applied: false, reason: "already_disputed" };
  // A frozen commission must not ride inside an already-requested
  // payout — detach it (shrinking or cancelling that request) first.
  await detachCommissionFromOpenPayout({
    id: found.commissionId,
    payout_id: found.payoutId,
    amount_cents: found.amountCents,
  });
  await pgQueryStrict(
    `UPDATE public.affiliate_commissions SET status = 'disputed' WHERE id = $1`,
    [found.commissionId],
  );
  const profile = await loadProfile(found.affiliateId);
  if (profile) {
    await notifyAffiliate(
      profile,
      "affiliate_commission",
      "Commission under dispute",
      "A payment dispute was opened on an order that earned you a commission. The commission is frozen while the dispute is reviewed and returns to the approval queue if the dispute resolves in the platform's favor.",
    );
  }
  return { applied: true, action: "disputed", commissionId: found.commissionId };
}

/** Dispute won: a frozen commission returns to the approval queue. */
export async function restoreAffiliateCommissionForPaymentIntent(
  paymentIntentId: string,
): Promise<AffiliateMoneyEventResult> {
  if (!paymentIntentId) return { applied: false, reason: "no_commission" };
  const found = await commissionForPaymentIntent(paymentIntentId);
  if (!found) return { applied: false, reason: "no_commission" };
  if (found.status !== "disputed")
    return { applied: false, reason: "not_disputed" };
  await pgQueryStrict(
    `UPDATE public.affiliate_commissions SET status = 'pending' WHERE id = $1`,
    [found.commissionId],
  );
  const profile = await loadProfile(found.affiliateId);
  if (profile) {
    await notifyAffiliate(
      profile,
      "affiliate_commission",
      "Dispute resolved — commission restored",
      "The payment dispute on your order was resolved in the platform's favor. Your commission is back in the approval queue.",
    );
  }
  return { applied: true, action: "restored", commissionId: found.commissionId };
}

// ---------------------------------------------------------------------------
// Payout request (affiliate) + execution (admin desk).
// ---------------------------------------------------------------------------

/** Approved, not-yet-paid-out commission balance available to request. */
export async function affiliateAvailableBalance(
  affiliateId: string,
): Promise<number> {
  const rows = await pgQueryStrict<{ total: number }>(
    `SELECT COALESCE(SUM(amount_cents), 0)::int AS total
       FROM public.affiliate_commissions
      WHERE affiliate_id = $1 AND status = 'approved' AND payout_id IS NULL`,
    [affiliateId],
  );
  return rows[0]?.total ?? 0;
}

export interface PayoutRow {
  id: string;
  affiliate_id: string;
  amount_cents: number;
  status: string;
  method: string | null;
  stripe_transfer_id: string | null;
  created_at: string;
  paid_at: string | null;
}

export async function requestAffiliatePayout(
  affiliateId: string,
): Promise<PayoutRow> {
  const profile = await loadProfile(affiliateId);
  if (!profile) throw new PayoutExecutionError("NOT_FOUND", "Affiliate not found");
  if (!APPROVED_STATUSES.includes(profile.status)) {
    throw new PayoutExecutionError(
      "NOT_ACTIVE",
      "Only an active affiliate can request a payout",
    );
  }
  const methods = await pgQueryStrict<{ method_type: string }>(
    `SELECT method_type FROM public.affiliate_payout_methods
      WHERE affiliate_id = $1 ORDER BY is_default DESC, created_at DESC LIMIT 1`,
    [affiliateId],
  );
  const method = methods[0];
  if (!method) {
    throw new PayoutExecutionError(
      "NO_PAYOUT_METHOD",
      "Add a payout method in Treasury before requesting a payout",
    );
  }
  const settings = await getAffiliateSettings();
  const available = await affiliateAvailableBalance(affiliateId);
  if (available <= 0) {
    throw new PayoutExecutionError(
      "NO_BALANCE",
      "No approved commissions are available to pay out",
    );
  }
  if (available < settings.payoutThresholdCents) {
    throw new PayoutExecutionError(
      "BELOW_THRESHOLD",
      `Available balance ${money(available)} is below the program payout threshold of ${money(settings.payoutThresholdCents)}`,
    );
  }
  const created = await pgQueryStrict<PayoutRow>(
    `INSERT INTO public.affiliate_payouts
       (tenant_id, affiliate_id, amount_cents, status, method)
     VALUES ($1, $2, $3, 'requested', $4)
     RETURNING id, affiliate_id, amount_cents, status, method, stripe_transfer_id, created_at, paid_at`,
    [profile.tenant_id, affiliateId, available, method.method_type],
  );
  const payout = created[0];
  // Attach exactly the approved, unattached commissions this request
  // covers; the payout amount is then the sum of what actually attached.
  const attached = await pgQueryStrict<{ amount_cents: number }>(
    `UPDATE public.affiliate_commissions SET payout_id = $1
      WHERE affiliate_id = $2 AND status = 'approved' AND payout_id IS NULL
      RETURNING amount_cents`,
    [payout.id, affiliateId],
  );
  const attachedTotal = attached.reduce((s, r) => s + r.amount_cents, 0);
  if (attachedTotal <= 0) {
    await pgQueryStrict(`DELETE FROM public.affiliate_payouts WHERE id = $1`, [
      payout.id,
    ]);
    throw new PayoutExecutionError(
      "NO_BALANCE",
      "No approved commissions are available to pay out",
    );
  }
  if (attachedTotal !== available) {
    await pgQueryStrict(
      `UPDATE public.affiliate_payouts SET amount_cents = $1 WHERE id = $2`,
      [attachedTotal, payout.id],
    );
    payout.amount_cents = attachedTotal;
  }
  return payout;
}

let _stripe: Stripe | null = null;
function defaultStripe(): Stripe {
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
  return _stripe;
}

export interface ExecutePayoutResult {
  payoutId: string;
  amountCents: number;
  via: "stripe" | "manual";
  transferId: string | null;
  mode: "test" | "live" | "manual";
}

/**
 * Execute a requested affiliate payout (admin desk action).
 * Stripe path: transfer to the Connect account id stored on the
 * affiliate's default payout method, under the same mode gate as the
 * seller rail (test keys run test; live keys refused outside the
 * production env flag). Manual path: the admin confirms settlement
 * made outside Stripe; the payout record carries method='manual'.
 * Either way the ledger flips atomically in effect: payout → paid,
 * attached commissions → paid, payout.paid fires, affiliate notified.
 * Repair: a payout that already carries a stripe_transfer_id never
 * creates a second transfer — execution completes the ledger leg only.
 */
export async function executeAffiliatePayout(
  payoutId: string,
  opts: { via: "stripe" | "manual"; stripe?: Stripe } = { via: "stripe" },
): Promise<ExecutePayoutResult> {
  const rows = await pgQueryStrict<PayoutRow>(
    `SELECT id, affiliate_id, amount_cents, status, method, stripe_transfer_id, created_at, paid_at
       FROM public.affiliate_payouts WHERE id = $1 LIMIT 1`,
    [payoutId],
  );
  const payout = rows[0];
  if (!payout) throw new PayoutExecutionError("NOT_FOUND", "Payout not found");
  if (payout.status === "paid") {
    throw new PayoutExecutionError(
      "ALREADY_PAID",
      "Payout is already paid — execution is idempotent by refusal",
    );
  }
  if (payout.status !== "requested") {
    throw new PayoutExecutionError(
      "BAD_STATE",
      `Payout is "${payout.status}"; only a requested payout can execute`,
    );
  }

  // Reconcile BEFORE money moves: only still-'approved' commissions may
  // be paid. A commission frozen by a dispute — or reversed — after the
  // request was made must not ride along: detach it and shrink the
  // payout to the payable remainder; refuse when nothing payable is
  // left. (The commission flip below is status-guarded as well.)
  const attached = await pgQueryStrict<{
    id: string;
    amount_cents: number;
    status: string;
  }>(
    `SELECT id, amount_cents, status FROM public.affiliate_commissions WHERE payout_id = $1`,
    [payoutId],
  );
  const payableTotal = attached
    .filter((c) => c.status === "approved")
    .reduce((s, c) => s + c.amount_cents, 0);
  if (attached.length > 0 && payableTotal <= 0) {
    throw new PayoutExecutionError(
      "NO_PAYABLE",
      "Every commission in this payout is frozen or reversed — nothing can be paid",
    );
  }
  const stale = attached.filter((c) => c.status !== "approved");
  if (stale.length > 0) {
    await pgQueryStrict(
      `UPDATE public.affiliate_commissions SET payout_id = NULL WHERE id = ANY($1)`,
      [stale.map((c) => c.id)],
    );
    await pgQueryStrict(
      `UPDATE public.affiliate_payouts SET amount_cents = $1 WHERE id = $2`,
      [payableTotal, payoutId],
    );
    payout.amount_cents = payableTotal;
  }

  let transferId = payout.stripe_transfer_id;
  let mode: ExecutePayoutResult["mode"] = "manual";

  if (opts.via === "stripe") {
    const gate = payoutModeGate();
    if (!gate.allowed) {
      throw new PayoutExecutionError("MODE_GATE", gate.reason || "Payout execution is not allowed in this environment");
    }
    mode = gate.mode === "unconfigured" ? "manual" : gate.mode;
    if (!transferId) {
      const methods = await pgQueryStrict<{ details: Record<string, unknown> }>(
        `SELECT details FROM public.affiliate_payout_methods
          WHERE affiliate_id = $1 AND method_type = 'stripe'
          ORDER BY is_default DESC, created_at DESC LIMIT 1`,
        [payout.affiliate_id],
      );
      const accountId = String(methods[0]?.details?.stripe_account_id ?? "").trim();
      if (!accountId) {
        throw new PayoutExecutionError(
          "NO_PAYOUT_DESTINATION",
          "The affiliate's payout method carries no Stripe Connect account id — the transfer has nowhere to go",
        );
      }
      const stripe = opts.stripe ?? defaultStripe();
      const transfer = await stripe.transfers.create({
        amount: payout.amount_cents,
        currency: "usd",
        destination: accountId,
        transfer_group: `affiliate_payout_${payout.id}`,
        metadata: {
          affiliate_payout_id: payout.id,
          affiliate_id: payout.affiliate_id,
        },
      });
      transferId = transfer.id;
      // Record the transfer BEFORE the ledger flip: a crash after this
      // point is repairable (re-execution sees the id and skips creating).
      await pgQueryStrict(
        `UPDATE public.affiliate_payouts SET stripe_transfer_id = $1 WHERE id = $2`,
        [transferId, payout.id],
      );
    }
  }

  await pgQueryStrict(
    `UPDATE public.affiliate_payouts SET status = 'paid', paid_at = now() WHERE id = $1`,
    [payout.id],
  );
  await pgQueryStrict(
    `UPDATE public.affiliate_commissions SET status = 'paid' WHERE payout_id = $1 AND status = 'approved'`,
    [payout.id],
  );
  // Conversions follow their commissions to 'paid'.
  await pgQueryStrict(
    `UPDATE public.affiliate_conversions SET status = 'paid'
      WHERE id IN (SELECT conversion_id FROM public.affiliate_commissions
                    WHERE payout_id = $1 AND status = 'paid' AND conversion_id IS NOT NULL)`,
    [payout.id],
  );

  void sendAffiliateEvent(payout.affiliate_id, "payout.paid", {
    payout_id: payout.id,
    amount_cents: payout.amount_cents,
    method: opts.via,
    stripe_transfer_id: transferId,
  });
  const profile = await loadProfile(payout.affiliate_id);
  if (profile) {
    await notifyAffiliate(
      profile,
      "affiliate_payout",
      "Payout processed",
      `Your ${money(payout.amount_cents)} affiliate payout has been processed.`,
    );
  }

  return {
    payoutId: payout.id,
    amountCents: payout.amount_cents,
    via: opts.via,
    transferId,
    mode,
  };
}

// ---------------------------------------------------------------------------
// Application decisions (admin desk write-back).
// ---------------------------------------------------------------------------

export async function setAffiliateApplicationStatus(
  affiliateId: string,
  status: "active" | "approved" | "rejected" | "suspended" | "pending",
): Promise<ProfileRow> {
  const before = await loadProfile(affiliateId);
  if (!before) throw new PayoutExecutionError("NOT_FOUND", "Affiliate not found");
  const rows = await pgQueryStrict<ProfileRow>(
    `UPDATE public.affiliate_profiles
        SET status = $1, updated_at = now()
      WHERE id = $2
      RETURNING id, tenant_id, user_id, email, display_name, status, tier`,
    [status, affiliateId],
  );
  const profile = rows[0];
  const becameActive =
    APPROVED_STATUSES.includes(status) && !APPROVED_STATUSES.includes(before.status);
  // M5 — the affiliate GRANT follows the profile decision, because the
  // door list is the grant list: approval issues the affiliate grant
  // (idempotent — a live one already present writes nothing), and a
  // suspension/rejection revokes it, which closes the affiliate door
  // on the next session refresh / switch attempt. A profile with no
  // user_id yet (application before sign-in binding) gets its grant
  // from the resolver's affiliate adjoin once the dashboard binds
  // user_id — nothing here can grant an identity that does not exist.
  // Grant failures never fail the decision itself (best-effort, like
  // every other write-back in this module); the resolver re-syncs.
  if (becameActive && profile.user_id) {
    await pgQueryStrict(
      `INSERT INTO public.identity_grants
         (user_id, scope, role, membership_role, tenant_id, display_name, status, source)
       SELECT $1::uuid, 'affiliate', 'affiliate', 'affiliate', $2::uuid, $3, 'active', 'affiliate_profiles'
       WHERE NOT EXISTS (
         SELECT 1 FROM public.identity_grants
          WHERE user_id = $1::uuid AND scope = 'affiliate' AND status = 'active'
       )`,
      [profile.user_id, profile.tenant_id, profile.display_name],
    ).catch(() => []);
  }
  if (
    APPROVED_STATUSES.includes(before.status) &&
    !APPROVED_STATUSES.includes(status) &&
    profile.user_id
  ) {
    await pgQueryStrict(
      `UPDATE public.identity_grants SET status = 'revoked'
        WHERE user_id = $1::uuid AND scope = 'affiliate' AND status = 'active'`,
      [profile.user_id],
    ).catch(() => []);
  }
  if (becameActive) {
    void sendAffiliateEvent(affiliateId, "application.approved", {
      email: profile.email,
      status,
      tier: profile.tier,
    });
    await notifyAffiliate(
      profile,
      "affiliate_application",
      "Application approved",
      "Your affiliate application was approved — tracking links, commissions and payouts are now live in your dashboard.",
    );
  }
  return profile;
}
