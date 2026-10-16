import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { withPg } from "@/lib/crm/enterprise";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { requireApiAccess, isMissingTable, missingStore, webhookUrlError } from "@/lib/sellers/integrations";

export const dynamic = "force-dynamic";

// §16.4 Webhooks — send a REAL signed test delivery to one of the
// seller's OWN webhook endpoints and record the outcome in
// seller_webhook_deliveries (the same store real event senders use).
// The payload is a `webhook.test` event; the signature is
// HMAC-SHA256 over the raw body with the webhook's own secret, sent
// as `x-aap-signature: sha256=<hex>` — exactly what the webhooks page
// tells the seller to verify. The HTTP answer is always 200 once the
// attempt has been made and recorded: the delivery outcome (delivered
// vs failed, with the endpoint's real response status / error) rides
// in the body, because a failed delivery is a recorded fact about the
// seller's endpoint, not a failure of this route.
const MIGRATION = "20261105";
const TEST_EVENT = "webhook.test";

export async function POST(req: NextRequest) {
  try {
    const gate = await requireApiAccess();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

    const loaded = await withPg(async (c) => {
      const res = await c.query(
        `SELECT id, url, secret FROM public.seller_webhooks
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid LIMIT 1`,
        [id, tenant, sellerId],
      );
      return { hook: (res.rows[0] as Record<string, unknown>) || null };
    });
    if (!loaded) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    const hook = loaded.hook;
    if (!hook) {
      // Not this seller's webhook (or it doesn't exist) — the same 404
      // the sibling webhook routes give, so existence never leaks.
      return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
    }
    const url = String(hook.url);
    const secret = String(hook.secret);
    // Re-validate the stored target at send time: the SSRF guard that
    // ran at creation must also hold for the row as it stands today.
    const urlErr = webhookUrlError(url);
    if (urlErr) {
      return NextResponse.json(
        { error: `This webhook's stored URL can no longer be used: ${urlErr}. Edit or recreate the webhook.` },
        { status: 400 },
      );
    }

    const payload = JSON.stringify({
      id: crypto.randomUUID(),
      type: TEST_EVENT,
      created_at: new Date().toISOString(),
      data: {
        webhook_id: id,
        message: "Test event from All About Pawz Seller Center — if you can verify the x-aap-signature header against your signing secret, your endpoint is wired correctly.",
      },
    });
    const signature = `sha256=${crypto.createHmac("sha256", secret).update(payload).digest("hex")}`;

    let responseStatus: number | null = null;
    let errorText: string | null = null;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-aap-signature": signature,
          "x-aap-event": TEST_EVENT,
        },
        body: payload,
        signal: AbortSignal.timeout(10_000),
        redirect: "manual",
      });
      responseStatus = res.status;
      if (!res.ok) errorText = `Endpoint answered HTTP ${res.status}`;
    } catch (e) {
      errorText = (e instanceof Error ? e.message : "Delivery failed").slice(0, 300);
    }
    const delivered = responseStatus !== null && responseStatus >= 200 && responseStatus < 300;

    const out = await withPg(async (c) => {
      const ins = await c.query(
        `INSERT INTO public.seller_webhook_deliveries (tenant_id, seller_id, webhook_id, event_type, status, response_status, error)
         VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7)
         RETURNING id, webhook_id, event_type, status, response_status, error, created_at`,
        [tenant, sellerId, id, TEST_EVENT, delivered ? "delivered" : "failed", responseStatus, errorText],
      );
      const delivery = ins.rows[0] as Record<string, unknown>;
      await writeSellerAudit(c, {
        tenantId: tenant, sellerId, actorType: "seller",
        action: "integration.webhook_tested", entityType: "seller_webhook", entityId: id,
        afterState: { event_type: TEST_EVENT, status: delivered ? "delivered" : "failed", response_status: responseStatus },
        ipAddress: requestIp(req),
      });
      return { delivery };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ ok: delivered, delivery: out.delivery });
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to send test delivery" }, { status: 500 });
  }
}
