import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { withPg } from "@/lib/crm/enterprise";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { requireApiAccess, isMissingTable, missingStore, WEBHOOK_EVENTS, webhookUrlError } from "@/lib/sellers/integrations";

export const dynamic = "force-dynamic";

// §16.4 Webhooks — the seller's own webhook endpoints. The secret is
// generated server-side at creation and returned to the seller (it is
// THEIR secret — they need it to verify the x-aap-signature HMAC).
// Deliveries are recorded by the test route (and future event senders)
// in seller_webhook_deliveries; GET surfaces the last 20.
const MIGRATION = "20261105";

function validEvents(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out = v.filter((e): e is string => typeof e === "string" && (WEBHOOK_EVENTS as readonly string[]).includes(e));
  return out.length === v.length ? [...new Set(out)] : null;
}

export async function GET() {
  try {
    const gate = await requireApiAccess();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const out = await withPg(async (c) => {
      const [hooks, deliveries] = await Promise.all([
        c.query(
          `SELECT id, url, events, secret, active, created_at, updated_at FROM public.seller_webhooks
            WHERE tenant_id = $1 AND seller_id = $2::uuid ORDER BY created_at DESC`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT id, webhook_id, event_type, status, response_status, error, created_at
             FROM public.seller_webhook_deliveries
            WHERE tenant_id = $1 AND seller_id = $2::uuid ORDER BY created_at DESC LIMIT 20`,
          [tenant, sellerId],
        ),
      ]);
      return { webhooks: hooks.rows, deliveries: deliveries.rows, events: WEBHOOK_EVENTS };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to load webhooks" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const gate = await requireApiAccess();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const url = typeof body.url === "string" ? body.url.trim() : "";
    const urlErr = webhookUrlError(url);
    if (urlErr) return NextResponse.json({ error: urlErr }, { status: 400 });
    const events = validEvents(body.events);
    if (!events) return NextResponse.json({ error: `events must be a non-empty subset of: ${WEBHOOK_EVENTS.join(", ")}` }, { status: 400 });
    const secret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
    const out = await withPg(async (c) => {
      const res = await c.query(
        `INSERT INTO public.seller_webhooks (tenant_id, seller_id, url, events, secret)
         VALUES ($1, $2::uuid, $3, $4, $5)
         RETURNING id, url, events, secret, active, created_at, updated_at`,
        [tenant, sellerId, url, events, secret],
      );
      const webhook = res.rows[0] as Record<string, unknown>;
      await writeSellerAudit(c, {
        tenantId: tenant, sellerId, actorType: "seller",
        action: "integration.webhook_created", entityType: "seller_webhook",
        entityId: typeof webhook.id === "string" ? webhook.id : null,
        afterState: { url, events }, ipAddress: requestIp(req),
      });
      return { webhook };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ ok: true, webhook: out.webhook }, { status: 201 });
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to create webhook" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const gate = await requireApiAccess();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
    const sets: string[] = []; const params: unknown[] = [];
    if (typeof body.url === "string") {
      const urlErr = webhookUrlError(body.url.trim());
      if (urlErr) return NextResponse.json({ error: urlErr }, { status: 400 });
      params.push(body.url.trim()); sets.push(`url = $${params.length}`);
    }
    if (body.events !== undefined) {
      const events = validEvents(body.events);
      if (!events) return NextResponse.json({ error: `events must be a non-empty subset of: ${WEBHOOK_EVENTS.join(", ")}` }, { status: 400 });
      params.push(events); sets.push(`events = $${params.length}`);
    }
    if (typeof body.active === "boolean") { params.push(body.active); sets.push(`active = $${params.length}`); }
    if (sets.length === 0) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
    params.push(id, tenant, sellerId);
    const out = await withPg(async (c) => {
      const res = await c.query(
        `UPDATE public.seller_webhooks SET ${sets.join(", ")}, updated_at = now()
          WHERE id = $${params.length - 2}::uuid AND tenant_id = $${params.length - 1} AND seller_id = $${params.length}::uuid
          RETURNING id, url, events, secret, active, created_at, updated_at`,
        params,
      );
      const webhook = res.rows[0] as Record<string, unknown> | undefined;
      if (!webhook) return { notFound: true as const };
      await writeSellerAudit(c, {
        tenantId: tenant, sellerId, actorType: "seller",
        action: "integration.webhook_updated", entityType: "seller_webhook", entityId: id,
        afterState: { fields: sets.map((s) => s.split(" ")[0]) }, ipAddress: requestIp(req),
      });
      return { webhook };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("notFound" in out) return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
    return NextResponse.json({ ok: true, webhook: out.webhook });
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to update webhook" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const gate = await requireApiAccess();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
    const out = await withPg(async (c) => {
      const res = await c.query(
        `DELETE FROM public.seller_webhooks WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid RETURNING id, url`,
        [id, tenant, sellerId],
      );
      const webhook = res.rows[0] as Record<string, unknown> | undefined;
      if (!webhook) return { notFound: true as const };
      await writeSellerAudit(c, {
        tenantId: tenant, sellerId, actorType: "seller",
        action: "integration.webhook_deleted", entityType: "seller_webhook", entityId: id,
        beforeState: { url: webhook.url }, ipAddress: requestIp(req),
      });
      return { webhook };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("notFound" in out) return NextResponse.json({ error: "Webhook not found" }, { status: 404 });
    return NextResponse.json({ ok: true, deleted: id });
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to delete webhook" }, { status: 500 });
  }
}
