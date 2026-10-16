// Webhook delivery: when a post reaches a terminal state, POST a signed
// event to each active endpoint and record the delivery. Signature:
// X-Pawz-Signature = hex HMAC-SHA256(secret, raw body).
import { createHmac } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptFromText } from "../crypto/vault";

export async function deliverPostWebhooks(admin: SupabaseClient, post: any, status: string) {
  const eventType = status === "published" ? "post.published" : status === "partially_published" ? "post.partially_published" : "post.failed";
  const { data: endpoints } = await admin.from("social_webhook_endpoints")
    .select("id, url, secret_ciphertext").eq("tenant_id", post.tenant_id).eq("status", "active");
  for (const ep of endpoints ?? []) {
    const payload = JSON.stringify({ id: crypto.randomUUID(), type: eventType, created_at: new Date().toISOString(), data: { post_id: post.id, status } });
    const { data: delivery } = await admin.from("social_webhook_deliveries").insert({
      endpoint_id: ep.id, tenant_id: post.tenant_id, event_type: eventType, payload: JSON.parse(payload),
    }).select("id").single();
    try {
      const secret = decryptFromText(ep.secret_ciphertext);
      const sig = createHmac("sha256", secret).update(payload).digest("hex");
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(ep.url, { method: "POST", headers: { "content-type": "application/json", "x-pawz-signature": sig, "x-pawz-event": eventType }, body: payload, signal: ctrl.signal });
      clearTimeout(t);
      if (delivery) await admin.from("social_webhook_deliveries").update({ status: res.ok ? "delivered" : "failed", response_status: res.status, delivered_at: res.ok ? new Date().toISOString() : null }).eq("id", delivery.id);
    } catch {
      if (delivery) await admin.from("social_webhook_deliveries").update({ status: "failed" }).eq("id", delivery.id);
    }
  }
}
