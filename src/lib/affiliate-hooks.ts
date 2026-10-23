import { createHmac } from "node:crypto";
import { pgQueryStrict } from "@/lib/pg";

/**
 * Affiliate webhooks ("hooks") — the sender.
 *
 * Affiliates register subscription URLs in their dashboard
 * (public.affiliate_webhook_subscriptions). Platform events call
 * sendAffiliateEvent(), which POSTs a signed JSON envelope to every
 * active subscription listening for that event and logs each attempt in
 * public.affiliate_webhook_deliveries.
 *
 * Signature: hex HMAC-SHA256 of the raw request body with the
 * subscription's secret, sent as `x-aap-signature`; the event name rides
 * in `x-aap-event`. Everything here is best-effort by contract: hooks
 * never throw and never block the user action that emitted the event —
 * callers fire-and-forget.
 */

export const AFFILIATE_EVENTS = [
  "application.submitted",
  "application.approved",
  "link.created",
  "conversion.created",
  "commission.approved",
  "payout.paid",
  "ping",
] as const;

export type AffiliateEvent = (typeof AFFILIATE_EVENTS)[number];

type Subscription = {
  id: string;
  url: string;
  secret: string;
};

export type HookDeliveryResult = {
  subscriptionId: string;
  url: string;
  ok: boolean;
  responseCode: number | null;
  error: string | null;
};

function timeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal) {
    return AbortSignal.timeout(ms);
  }
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), ms).unref?.();
  return ctl.signal;
}

async function deliver(
  sub: Subscription,
  event: AffiliateEvent,
  envelope: Record<string, unknown>,
): Promise<HookDeliveryResult> {
  const body = JSON.stringify(envelope);
  let deliveryId: string | null = null;
  try {
    const rows = await pgQueryStrict<{ id: string }>(
      `INSERT INTO public.affiliate_webhook_deliveries
         (subscription_id, event, payload, status)
       VALUES ($1, $2, $3::jsonb, 'sending') RETURNING id`,
      [sub.id, event, body],
    );
    deliveryId = rows[0]?.id ?? null;
  } catch {
    // Even the log write is best-effort; still attempt the POST below.
  }

  let responseCode: number | null = null;
  let error: string | null = null;
  try {
    const signature = createHmac("sha256", sub.secret).update(body).digest("hex");
    const res = await fetch(sub.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-aap-event": event,
        "x-aap-signature": signature,
      },
      body,
      signal: timeoutSignal(5000),
    });
    responseCode = res.status;
    if (!res.ok) error = `endpoint returned ${res.status}`;
  } catch (e) {
    error = e instanceof Error ? e.message : "delivery failed";
  }

  const ok = error === null && responseCode !== null && responseCode >= 200 && responseCode < 300;
  if (deliveryId) {
    await pgQueryStrict(
      `UPDATE public.affiliate_webhook_deliveries
          SET status = $1, response_code = $2, error = $3
        WHERE id = $4`,
      [ok ? "delivered" : "failed", responseCode, error, deliveryId],
    ).catch(() => undefined);
  }
  return { subscriptionId: sub.id, url: sub.url, ok, responseCode, error };
}

async function loadSubscriptions(
  affiliateId: string,
  event: AffiliateEvent | null,
): Promise<Subscription[]> {
  if (event === null) {
    return pgQueryStrict<Subscription>(
      `SELECT id, url, secret FROM public.affiliate_webhook_subscriptions
        WHERE affiliate_id = $1 AND active = true ORDER BY created_at ASC`,
      [affiliateId],
    );
  }
  return pgQueryStrict<Subscription>(
    `SELECT id, url, secret FROM public.affiliate_webhook_subscriptions
      WHERE affiliate_id = $1 AND active = true AND $2 = ANY(events)
      ORDER BY created_at ASC`,
    [affiliateId, event],
  );
}

/**
 * Fire an affiliate event at every active subscription listening for it.
 * Never throws. Envelope: { event, affiliate_id, data, timestamp }.
 */
export async function sendAffiliateEvent(
  affiliateId: string,
  event: AffiliateEvent,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    const subs = await loadSubscriptions(affiliateId, event);
    if (!subs.length) return;
    const envelope = {
      event,
      affiliate_id: affiliateId,
      data: payload,
      timestamp: new Date().toISOString(),
    };
    for (const sub of subs) {
      await deliver(sub, event, envelope).catch(() => undefined);
    }
  } catch {
    // Hooks are best-effort — a hook failure must never surface upstream.
  }
}

/**
 * Test path: send a 'ping' event to ALL of the affiliate's active
 * subscriptions (regardless of their event filters) and report per-sub
 * results for the dashboard.
 */
export async function sendAffiliateTest(
  affiliateId: string,
): Promise<HookDeliveryResult[]> {
  // Unlike the fire-and-forget event path, the test path REPORTS results to
  // the dashboard — a failed subscription read throws (the route answers
  // 503) instead of reporting a fabricated "no subscriptions" empty list.
  const subs = await loadSubscriptions(affiliateId, null);
  const envelope = {
    event: "ping" as const,
    affiliate_id: affiliateId,
    data: { message: "Test ping from your All About Pawz affiliate dashboard." },
    timestamp: new Date().toISOString(),
  };
  const results: HookDeliveryResult[] = [];
  for (const sub of subs) {
    results.push(await deliver(sub, "ping", envelope));
  }
  return results;
}
