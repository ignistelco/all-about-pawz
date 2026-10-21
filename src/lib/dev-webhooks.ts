import { createHmac } from "node:crypto";

/**
 * Developer webhook delivery — the sending half of the dashboard's
 * webhook subscriptions (public.webhook_subscriptions). Payloads are
 * JSON envelopes { event, data, timestamp } signed with the
 * subscription's secret (HMAC-SHA256 hex in `x-aap-signature`, the same
 * scheme as the affiliate hooks). Delivery is a single attempt with a
 * 5s timeout; the result is reported, never thrown.
 */
export async function deliverDevWebhook(args: {
  url: string;
  secret: string;
  event: string;
  data: Record<string, unknown>;
}): Promise<{ ok: boolean; status: number | null; error?: string }> {
  const payload = JSON.stringify({
    event: args.event,
    data: args.data,
    timestamp: new Date().toISOString(),
  });
  const signature = createHmac("sha256", args.secret)
    .update(payload)
    .digest("hex");
  try {
    const res = await fetch(args.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-aap-signature": signature,
        "x-aap-event": args.event,
      },
      body: payload,
      signal: AbortSignal.timeout(5000),
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return {
      ok: false,
      status: null,
      error: err instanceof Error ? err.message : "delivery_failed",
    };
  }
}
