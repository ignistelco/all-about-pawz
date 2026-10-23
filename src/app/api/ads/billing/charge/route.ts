import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { getStripe } from "@/lib/stripe";
import { ensureDeveloperContext } from "@/lib/devportal-server";
import {
  ensureAdAccount,
  ensureAdAccountStripeCustomer,
  unbilledByCampaign,
} from "@/lib/ads-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/ads/billing/charge — THE BILLING RUN (BL-5 / B11.2 item 3).
 *
 * Until now advertising spend accrued as numbers in the legacy
 * campaigns' `spent` column and no payment was ever collected:
 * ad_transactions had no writer. This run closes the loop for the
 * signed-in advertiser's organization. Ads v2 note (finish step):
 * the run settles LEGACY campaigns — unbilledByCampaign reads
 * ad_legacy_campaigns explicitly; v2 campaign spend
 * (ad_campaigns.lifetime_spend_cents) has no billing writer yet
 * (named remainder of the v2 rebuild).
 *
 *   for each campaign with unbilled accrued spend >= $0.50:
 *     1. write the ad_transactions row first ('charge', 'pending'),
 *     2. create + confirm a Stripe PaymentIntent off-session against
 *        the ad account's default saved card, idempotency-keyed on the
 *        transaction row so a retried run can never double-charge,
 *     3. settle the row: 'succeeded' with provider_ref = the
 *        PaymentIntent id, or 'failed' with the Stripe outcome kept in
 *        metadata (e.g. a card that needs authentication — the honest
 *        state the advertiser must fix on the payment-methods page).
 *
 * Billed-through accounting (succeeded + pending sums) is what makes a
 * re-run collect only what is still owed. Amounts under Stripe's $0.50
 * minimum stay accrued and ride the next run.
 *
 * No default payment method → 400 no_payment_method (nothing written).
 * Stripe unconfigured → 503 stripe_not_configured.
 */

const MIN_CHARGE = 0.5;

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json(
      { error: "Billing is unavailable right now.", state: "stripe_not_configured" },
      { status: 503 },
    );
  }
  try {
    const ctx = await ensureDeveloperContext(user);
    const account = await ensureAdAccount(
      ctx.organizationId,
      ctx.tenantId ?? MASTER_TENANT_ID,
      ctx.organizationName,
    );

    const methods = await pgQueryStrict<{
      id: string; provider_ref: string | null;
    }>(
      `SELECT id, provider_ref FROM public.ad_payment_methods
        WHERE account_id = $1 AND status = 'active' AND provider_ref IS NOT NULL
        ORDER BY is_default DESC, created_at ASC LIMIT 1`,
      [account.id],
    );
    const method = methods[0];
    if (!method?.provider_ref) {
      return NextResponse.json(
        { error: "Add a payment method before running billing.", state: "no_payment_method" },
        { status: 400 },
      );
    }

    const due = (await unbilledByCampaign(ctx.organizationId)).filter(
      (c) => c.unbilled >= MIN_CHARGE,
    );
    if (!due.length) {
      return NextResponse.json({ charged: 0, failed: 0, total: 0, results: [] });
    }

    const customerId = await ensureAdAccountStripeCustomer(account, user.email ?? null);
    if (!customerId) {
      return NextResponse.json({ error: "stripe_not_configured" }, { status: 503 });
    }

    const results: Array<{
      campaign_id: string; transaction_id: string; amount: number;
      status: string; provider_ref: string | null;
    }> = [];
    let total = 0;

    for (const campaign of due) {
      const inserted = await pgQueryStrict<{ id: string }>(
        `INSERT INTO public.ad_transactions
           (account_id, campaign_id, type, amount, currency, status, metadata)
         VALUES ($1, $2, 'charge', $3, 'USD', 'pending', $4::jsonb)
         RETURNING id`,
        [
          account.id,
          campaign.campaign_id,
          campaign.unbilled,
          JSON.stringify({ source: "billing_run", accrued_spend: campaign.spent }),
        ],
      );
      const txnId = inserted[0].id;
      try {
        const pi = await stripe.paymentIntents.create(
          {
            amount: Math.round(campaign.unbilled * 100),
            currency: "usd",
            customer: customerId,
            payment_method: method.provider_ref,
            off_session: true,
            confirm: true,
            description: `All About Pawz advertising — ${campaign.name}`,
            metadata: {
              ad_account_id: account.id,
              ad_campaign_id: campaign.campaign_id,
              ad_transaction_id: txnId,
            },
          },
          { idempotencyKey: `ad-billing-${txnId}` },
        );
        const succeeded = pi.status === "succeeded";
        await pgQueryStrict(
          `UPDATE public.ad_transactions
              SET status = $2, provider_ref = $3,
                  metadata = metadata || $4::jsonb, updated_at = now()
            WHERE id = $1`,
          [
            txnId,
            succeeded ? "succeeded" : "failed",
            pi.id,
            JSON.stringify({
              stripe_status: pi.status,
              ...(succeeded ? {} : { failure_reason: "payment_not_completed" }),
            }),
          ],
        );
        if (succeeded) total += campaign.unbilled;
        results.push({
          campaign_id: campaign.campaign_id,
          transaction_id: txnId,
          amount: campaign.unbilled,
          status: succeeded ? "succeeded" : "failed",
          provider_ref: pi.id,
        });
      } catch (err) {
        const code =
          err && typeof err === "object" && "code" in err
            ? String((err as { code?: unknown }).code ?? "stripe_error")
            : "stripe_error";
        await pgQueryStrict(
          `UPDATE public.ad_transactions
              SET status = 'failed',
                  metadata = metadata || $2::jsonb, updated_at = now()
            WHERE id = $1`,
          [txnId, JSON.stringify({ stripe_error: code })],
        ).catch(() => undefined);
        results.push({
          campaign_id: campaign.campaign_id,
          transaction_id: txnId,
          amount: campaign.unbilled,
          status: "failed",
          provider_ref: null,
        });
      }
    }

    return NextResponse.json({
      charged: results.filter((r) => r.status === "succeeded").length,
      failed: results.filter((r) => r.status === "failed").length,
      total: Math.round(total * 100) / 100,
      results,
    });
  } catch {
    return NextResponse.json({ error: "billing_run_unavailable" }, { status: 503 });
  }
}
