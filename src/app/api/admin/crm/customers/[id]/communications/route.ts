import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { sendEmail } from "@/lib/email";
import { esc } from "@/lib/email/design";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /api/admin/crm/customers/[id]/communications
//   [id] = the shop customer id (customers.id — the id /api/customers returns
//   and the customer profile view carries).
//
//   GET → the customer's REAL communication history, merged from the two
//   stores that actually hold it:
//     - public.communications — every email sendEmail() delivered for this
//       customer (order/booking/shop notifications), keyed by customers.id.
//     - public.crm_messages — CRM-originated messages for the linked CRM
//       customer (crm_customers.source_customer_id = [id], or ?crm_id=).
//   Rows are normalized to one shape and sorted newest first. Statuses are
//   the stored values — crm_messages rows sit at 'queued' because no queue
//   processor delivers them; we show that honestly instead of "Delivered".
//
//   POST { channel, body, subject?, crm_id? } → send a direct message:
//     email → a real Resend send via sendEmail() (which also writes the
//             communications history row, so it appears in GET immediately).
//     sms   → 501. No SMS provider is wired anywhere in the codebase yet;
//             we refuse rather than fake-send.

const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");

async function ctxId(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return id;
}

type CommRow = {
  id: string;
  source: "communications" | "crm_messages";
  channel: string; // 'Email' | 'SMS' | raw title-cased
  type: string;
  direction: string; // 'Outgoing' | 'Incoming'
  subject: string;
  preview: string;
  status: string; // title-cased stored status
  timestamp: string; // ISO
};

function titleCase(s: string): string {
  const t = String(s || "").trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}

function mapChannel(raw: string): string {
  const c = String(raw || "").trim().toLowerCase();
  if (c === "email") return "Email";
  if (c === "sms") return "SMS";
  return titleCase(c) || "Email";
}

function mapDirection(raw: string): string {
  const d = String(raw || "").trim().toLowerCase();
  if (d === "inbound" || d === "incoming") return "Incoming";
  return "Outgoing";
}

function previewOf(body: string | null | undefined, max = 160): string {
  const text = String(body || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("customers", "read");
  if (gate) return gate;
  const id = await ctxId(ctx);
  if (!id) return NextResponse.json({ error: "customer id required" }, { status: 400 });
  const crmIdParam = req.nextUrl.searchParams.get("crm_id") || "";

  const result = await withPg(async (c) => {
    const tenant = resolveTenantId(req);
    const rows: CommRow[] = [];

    // 1) communications — keyed by the shop customer id.
    try {
      const comms = await c.query(
        `SELECT id::text AS id, channel, direction, subject, body, status,
                "relatedBookingId" AS related_booking_id,
                COALESCE("sentAt", "createdAt") AS ts
           FROM public.communications
          WHERE "customerId" = $1 AND tenant_id = $2
          ORDER BY COALESCE("sentAt", "createdAt") DESC
          LIMIT 200`,
        [id, tenant],
      );
      for (const r of comms.rows as any[]) {
        const preview = previewOf(r.body);
        rows.push({
          id: `comm-${r.id}`,
          source: "communications",
          channel: mapChannel(r.channel),
          type: r.related_booking_id ? "Booking Notification" : "Notification",
          direction: mapDirection(r.direction),
          subject: r.subject || preview || "(no subject)",
          preview: r.subject ? preview : "",
          status: titleCase(r.status) || "Sent",
          timestamp: r.ts ? new Date(r.ts).toISOString() : new Date(0).toISOString(),
        });
      }
    } catch {
      // History store unreadable — return whatever the other store has.
    }

    // 2) crm_messages — resolve the linked CRM customer, then read its rows.
    let crmCustomerId: string | null = isUuid(crmIdParam) ? crmIdParam : null;
    if (!crmCustomerId) {
      try {
        const link = await c.query(
          `SELECT id::text AS id FROM public.crm_customers
            WHERE tenant_id = $1 AND (source_customer_id = $2 OR id::text = $2)
            LIMIT 1`,
          [tenant, id],
        );
        crmCustomerId = (link.rows[0] as any)?.id || null;
      } catch {
        crmCustomerId = null;
      }
    }
    if (crmCustomerId) {
      try {
        const msgs = await c.query(
          `SELECT id::text AS id, channel, direction, subject, body, status, metadata,
                  COALESCE(sent_at, created_at) AS ts
             FROM public.crm_messages
            WHERE customer_id = $1::uuid AND tenant_id = $2
            ORDER BY COALESCE(sent_at, created_at) DESC
            LIMIT 200`,
          [crmCustomerId, tenant],
        );
        for (const r of msgs.rows as any[]) {
          const preview = previewOf(r.body);
          const meta = (r.metadata || {}) as Record<string, unknown>;
          rows.push({
            id: `crm-${r.id}`,
            source: "crm_messages",
            channel: mapChannel(r.channel),
            type: meta.source === "quick_action" ? "Direct Message" : "CRM Message",
            direction: mapDirection(r.direction),
            subject: r.subject || preview || "(no subject)",
            preview: r.subject ? preview : "",
            status: titleCase(r.status) || "Queued",
            timestamp: r.ts ? new Date(r.ts).toISOString() : new Date(0).toISOString(),
          });
        }
      } catch {
        // CRM store unreadable — communications rows above still returned.
      }
    }

    rows.sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0));
    return NextResponse.json({ data: rows, total: rows.length });
  });

  return result ?? NextResponse.json({ data: [], total: 0 });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("customers", "write");
  if (gate) return gate;
  const id = await ctxId(ctx);
  if (!id) return NextResponse.json({ ok: false, error: "customer id required" }, { status: 400 });

  const payload = await req.json().catch(() => null);
  const channel = String(payload?.channel || "email").trim().toLowerCase();
  const text = String(payload?.body || "").trim();
  if (!text) return NextResponse.json({ ok: false, error: "Message body is required" }, { status: 400 });

  if (channel === "sms") {
    return NextResponse.json(
      { ok: false, error: "SMS sending isn't available yet — no SMS provider is configured." },
      { status: 501 },
    );
  }
  if (channel !== "email") {
    return NextResponse.json({ ok: false, error: `Unsupported channel: ${channel}` }, { status: 400 });
  }

  // Resolve the customer's email — shop record first, CRM record as fallback.
  const cust = await withPg(async (c) => {
    const tenant = resolveTenantId(req);
    try {
      const shop = await c.query(
        `SELECT email FROM public.customers WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
        [id, tenant],
      );
      if ((shop.rows[0] as any)?.email) return { email: String((shop.rows[0] as any).email) };
    } catch { /* fall through to CRM lookup */ }
    try {
      const crmIdParam = String(payload?.crm_id || "");
      const crm = await c.query(
        `SELECT email FROM public.crm_customers
          WHERE tenant_id = $1 AND (source_customer_id = $2 OR id::text = $2 OR id::text = $3)
          LIMIT 1`,
        [tenant, id, crmIdParam],
      );
      if ((crm.rows[0] as any)?.email) return { email: String((crm.rows[0] as any).email) };
    } catch { /* no record found */ }
    return null;
  });
  if (!cust?.email) {
    return NextResponse.json(
      { ok: false, error: "This customer has no email address on file." },
      { status: 400 },
    );
  }

  const subject = String(payload?.subject || "Message from All About Pawz").trim() || "Message from All About Pawz";
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.65;color:#1a1a1a;max-width:560px;margin:auto;padding:24px;">${esc(text).replace(/\n/g, "<br/>")}</div>`;

  const sent = await sendEmail({
    customerId: id,
    to: cust.email,
    template: "direct_message",
    subject,
    html,
    tenantId: resolveTenantId(req),
  });
  if (!sent.ok) {
    return NextResponse.json(
      { ok: false, error: sent.error || "Email could not be sent." },
      { status: 503 },
    );
  }
  return NextResponse.json({ ok: true, messageId: sent.messageId || null });
}
