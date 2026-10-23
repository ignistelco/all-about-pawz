import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import { sendEmail } from "@/lib/email";
import { esc } from "@/lib/email/design";
import {
  recordSmsMessage,
  sendSmsStrict,
  SmsNotConfiguredError,
} from "@/lib/messaging/sms";
import {
  appendTicketMessage,
  getOrCreateCustomerTicket,
  logTicketEvent,
} from "@/lib/support/tickets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/modules/communications/[id] — one customer's
// communication record, employee scoped surface (§7.11; the M1 ↔ M9
// contract: same record, two views). [id] = the CRM customer id
// (crm_customers.id — the id the Communications inbox returns).
//
//   GET  → the customer's record, merged from the two stores that hold
//          it — the same merge the admin profile's Communications tab
//          performs, with the employee field set:
//            · thread — crm_messages for this customer, both
//              directions, oldest first. Internal notes never appear:
//              they are rows with customer_id NULL by the desk's
//              convention, and this read is keyed on the customer.
//            · emailHistory — public.communications rows (every email
//              sendEmail delivered for the linked shop customer),
//              newest first, statuses shown as stored.
//   POST → send a message to this customer (write level and above),
//          mirroring the admin Communications send statement for
//          statement so every door agrees:
//            email → a real Resend send via sendEmail() — which also
//                    writes the communications history row — then the
//                    SAME message lands on the customer's conversation
//                    via the support spine (getOrCreateCustomerTicket
//                    + appendTicketMessage), with the desk's lifecycle
//                    stamps and a portal bell for shop-linked
//                    customers. Thread + bell are best-effort after
//                    the send, exactly as on the admin door.
//            sms   → a real Twilio send through the platform's one
//                    SMS provider module (lib/messaging/sms, BL-10):
//                    sendSmsStrict + the same conversation threading
//                    as email (channel 'sms', provider fields on the
//                    row, delivery status kept current by the Twilio
//                    status webhook). No phone on file → 400; opted
//                    out → 403; provider unconfigured → 503 and the
//                    failed attempt is still recorded (status
//                    'failed'), never fake-sent (BL-12 §7 act-leg).
//
// GATE: 'communications' at read (GET) / write (POST); 'owner' staff =
// full. TENANT: the resolved tenant predicates every statement,
// including the customer resolution itself — an id from another tenant
// is a 404, never a leak.
// ============================================================================

const MODULE_CODE = "communications";

const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || "");

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Communications area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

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

interface CrmCustomerRow {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  smsOptIn: boolean | null;
  sourceCustomerId: string | null;
}

async function resolveCustomer(
  client: any,
  tenant: string,
  id: string,
): Promise<CrmCustomerRow | null> {
  const r = await client.query(
    `SELECT id::text AS id,
            NULLIF(trim(COALESCE(first_name,'') || ' ' || COALESCE(last_name,'')), '') AS name,
            email, phone, mobile_phone, transactional_sms_opt_in,
            source_customer_id::text AS source_customer_id
       FROM public.crm_customers
      WHERE tenant_id = $1 AND id = $2::uuid
      LIMIT 1`,
    [tenant, id],
  );
  const row = r.rows[0] as any;
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name ?? null,
    email: row.email ? String(row.email) : null,
    // The admin door's phone order: mobile first, then the main phone.
    phone: (row.mobile_phone ? String(row.mobile_phone) : null) || (row.phone ? String(row.phone) : null),
    smsOptIn: typeof row.transactional_sms_opt_in === "boolean" ? row.transactional_sms_opt_in : null,
    sourceCustomerId: row.source_customer_id ?? null,
  };
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const { id } = await ctx.params;
  if (!isUuid(id || "")) {
    return NextResponse.json({ error: "customer id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const customer = await resolveCustomer(client, tenant, id);
      if (!customer) {
        return NextResponse.json({ error: "Customer not found" }, { status: 404 });
      }

      const t = await client.query(
        `SELECT id::text AS id, direction, channel, status, subject, body,
                COALESCE(sent_at, created_at)::text AS at
           FROM public.crm_messages
          WHERE tenant_id = $1 AND customer_id = $2::uuid
          ORDER BY COALESCE(sent_at, created_at) ASC, created_at ASC
          LIMIT 300`,
        [tenant, customer.id],
      );
      const thread = t.rows.map((m: any) => ({
        id: m.id,
        from: m.direction === "inbound" ? "customer" : "salon",
        direction: m.direction,
        channel: m.channel,
        status: m.status,
        subject: m.subject ?? null,
        text: m.body || m.subject || "",
        at: m.at,
      }));

      let emailHistory: any[] = [];
      if (customer.sourceCustomerId) {
        const comms = await client.query(
          `SELECT id, channel, direction, subject, body, status,
                  COALESCE("sentAt", "createdAt") AS ts
             FROM public.communications
            WHERE tenant_id = $1 AND "customerId" = $2
            ORDER BY COALESCE("sentAt", "createdAt") DESC
            LIMIT 200`,
          [tenant, customer.sourceCustomerId],
        ).catch(() => ({ rows: [] as any[] }));
        emailHistory = comms.rows.map((r: any) => {
          const preview = previewOf(r.body);
          return {
            id: `comm-${r.id}`,
            channel: mapChannel(r.channel),
            direction: mapDirection(r.direction),
            subject: r.subject || preview || "(no subject)",
            preview: r.subject ? preview : "",
            status: titleCase(r.status) || "Sent",
            at: r.ts ? new Date(r.ts).toISOString() : null,
          };
        });
      }

      return NextResponse.json({
        customer: { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone },
        thread,
        emailHistory,
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/communications/[id] GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load the conversation" }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const { id } = await ctx.params;
  if (!isUuid(id || "")) {
    return NextResponse.json({ error: "customer id required" }, { status: 400 });
  }
  const payload = await req.json().catch(() => null);
  const channel = String(payload?.channel || "email").trim().toLowerCase();
  const text = String(payload?.body || "").trim();
  if (!text) {
    return NextResponse.json({ ok: false, error: "Message body is required" }, { status: 400 });
  }
  if (text.length > 4000) {
    return NextResponse.json({ ok: false, error: "Message is too long (4000 characters max)" }, { status: 400 });
  }
  if (channel !== "email" && channel !== "sms") {
    return NextResponse.json({ ok: false, error: `Unsupported channel: ${channel}` }, { status: 400 });
  }

  try {
    // Gate + resolve first (tenant-predicated), so an unassigned caller
    // can never trigger a send.
    const resolved = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return { denied: true as const };

      const customer = await resolveCustomer(client, tenant, id);
      if (!customer) return { missing: true as const };

      // Recipient email: the shop record's first, the CRM record as
      // fallback — the admin door's long-standing order.
      let email: string | null = null;
      let shopPhone: string | null = null;
      if (customer.sourceCustomerId) {
        const shop = await client.query(
          `SELECT email, phone FROM public.customers WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
          [customer.sourceCustomerId, tenant],
        ).catch(() => ({ rows: [] as any[] }));
        if ((shop.rows[0] as any)?.email) email = String((shop.rows[0] as any).email);
        if ((shop.rows[0] as any)?.phone) shopPhone = String((shop.rows[0] as any).phone);
      }
      email = email || customer.email;
      // Phone + opt-in, the admin door's order: the CRM record (mobile
      // first) wins; the shop record's phone is the fallback. The
      // opt-in flag lives on the CRM record (transactional_sms_opt_in);
      // only an explicit false blocks a send.
      const phone = customer.phone || shopPhone;
      const smsOptIn = customer.smsOptIn;

      const staff = await client.query(
        `SELECT NULLIF(trim(COALESCE(first_name,'') || ' ' || COALESCE(last_name,'')), '') AS name, email
           FROM public.crm_staff WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
        [tenant, gate.staffId],
      ).catch(() => ({ rows: [] as any[] }));
      const staffRow = staff.rows[0] as any;

      return {
        tenant,
        gate,
        customer,
        email,
        phone,
        smsOptIn,
        staffName: staffRow?.name ?? null,
        staffEmail: staffRow?.email ?? null,
      };
    });
    if (!resolved) return NextResponse.json({ error: "Database unavailable" }, { status: 500 });
    if ((resolved as any).denied) return notAssigned();
    if ((resolved as any).missing) {
      return NextResponse.json({ ok: false, error: "Customer not found" }, { status: 404 });
    }
    const { tenant, gate, customer, email, phone, smsOptIn, staffName, staffEmail } = resolved as Exclude<
      typeof resolved,
      { denied: true } | { missing: true }
    >;

    // ── SMS leg (BL-10 provider, BL-12 §7 act-leg): a real Twilio
    // send through lib/messaging/sms, threaded onto the customer's
    // conversation exactly as the admin door threads it (channel
    // 'sms', provider fields on the row), so the send reads back in
    // this surface's own thread (GET crm_messages) with its live
    // delivery status. A failed attempt is recorded as 'failed' —
    // the history never silently drops a message.
    if (channel === "sms") {
      if (!phone) {
        return NextResponse.json(
          { ok: false, error: "This customer has no phone number on file." },
          { status: 400 },
        );
      }
      if (smsOptIn === false) {
        return NextResponse.json(
          { ok: false, error: "This customer has opted out of text messages." },
          { status: 403 },
        );
      }
      const smsSend = await withPg(async (c) => {
        try {
          const sent = await sendSmsStrict(c, tenant, phone, text);
          return { ok: true as const, sent };
        } catch (e) {
          return { ok: false as const, error: e as Error };
        }
      });
      if (!smsSend) {
        return NextResponse.json(
          { ok: false, error: "Database unavailable — the text was not sent." },
          { status: 503 },
        );
      }
      if (!smsSend.ok) {
        await withPg(async (c) => {
          await recordSmsMessage(c, {
            tenantId: tenant,
            customerId: customer.id,
            toAddress: phone,
            body: text,
            status: "failed",
            failureReason: smsSend.error.message,
            createdBy: gate.staffId,
            metadata: { source: "employee_communications" },
          });
        }).catch(() => null);
        const status = smsSend.error instanceof SmsNotConfiguredError ? 503 : 502;
        return NextResponse.json({ ok: false, error: smsSend.error.message }, { status });
      }
      const sent = smsSend.sent;
      const smsSubject = "Text message from All About Pawz";
      const thread = await withPg(async (client) => {
        const { ticket } = await getOrCreateCustomerTicket(
          client, tenant,
          { id: customer.id, name: customer.name, email: customer.email || email },
          smsSubject,
        );
        const msg = await appendTicketMessage(client, tenant, ticket, {
          customerId: customer.id,
          channel: "sms",
          direction: "outbound",
          status: "sent",
          fromAddress: sent.from,
          toAddress: phone,
          subject: null,
          body: text,
          createdBy: gate.staffId,
          provider: "twilio",
          providerMessageId: sent.sid,
          deliveryStatus: sent.status,
          metadata: { source: "employee_communications" },
        });
        await client.query(
          `UPDATE public.support_tickets
              SET first_public_reply_at = COALESCE(first_public_reply_at, now()),
                  status = CASE WHEN status = 'open' THEN 'pending' ELSE status END,
                  updated_at = now()
            WHERE id = $1::uuid`,
          [ticket.id],
        ).catch(() => {});
        await logTicketEvent(client, tenant, ticket.id, {
          type: "reply",
          actorStaffId: gate.staffId,
          actorLabel: staffName,
          detail: { messageId: msg.id, source: "employee_communications", channel: "sms" },
        }).catch(() => {});
        let bell = false;
        if (customer.sourceCustomerId) {
          await client.query(
            `INSERT INTO public.customer_notifications
               (id, tenant_id, "customerId", type, title, body, link, "relatedId", "createdAt")
             VALUES (gen_random_uuid()::text, $1, $2, 'message', $3,
                     'You have a new message from the salon — read it in Support.',
                     '/customer/support', $4, now())`,
            [tenant, customer.sourceCustomerId, smsSubject, msg.id],
          ).then(() => { bell = true; }).catch(() => {});
        }
        return { ticketRef: ticket.ticketRef, messageId: msg.id, bell };
      }).catch(() => null);
      let messageId: string | null = thread?.messageId ?? null;
      if (!messageId) {
        messageId = await withPg(async (c) =>
          recordSmsMessage(c, {
            tenantId: tenant,
            customerId: customer.id,
            toAddress: phone,
            fromAddress: sent.from,
            body: text,
            status: "sent",
            providerMessageId: sent.sid,
            deliveryStatus: sent.status,
            createdBy: gate.staffId,
            metadata: { source: "employee_communications" },
          }),
        ).catch(() => null);
      }
      if (!messageId) {
        return NextResponse.json(
          {
            ok: false,
            error: "The text was sent but could not be recorded — check the customer's history before resending.",
            providerMessageId: sent.sid,
          },
          { status: 500 },
        );
      }
      return NextResponse.json({
        ok: true,
        channel: "sms",
        status: "sent",
        messageId,
        providerMessageId: sent.sid,
        thread,
      });
    }

    if (!email) {
      return NextResponse.json(
        { ok: false, error: "This customer has no email address on file." },
        { status: 400 },
      );
    }

    const subject =
      String(payload?.subject || "Message from All About Pawz").trim() ||
      "Message from All About Pawz";
    const html = `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.65;color:#1a1a1a;max-width:560px;margin:auto;padding:24px;">${esc(text).replace(/\n/g, "<br/>")}</div>`;

    const sent = await sendEmail({
      customerId: customer.sourceCustomerId ?? customer.id,
      to: email,
      template: "direct_message",
      subject,
      html,
      tenantId: tenant,
    });
    if (!sent.ok) {
      return NextResponse.json(
        { ok: false, error: sent.error || "Email could not be sent." },
        { status: 503 },
      );
    }

    // The SAME message lands on the customer's conversation — the
    // support spine the customer portal reads (M1 ↔ M9: same record,
    // two views) — with the desk's lifecycle stamps and the portal
    // bell for shop-linked customers. Best-effort throughout: the
    // email has been delivered, and a thread/bell failure must never
    // fail (or duplicate) the send.
    const thread = await withPg(async (client) => {
      const { ticket } = await getOrCreateCustomerTicket(
        client, tenant,
        { id: customer.id, name: customer.name, email: customer.email || email },
        subject,
      );
      const msg = await appendTicketMessage(client, tenant, ticket, {
        customerId: customer.id,
        channel: "chat",
        direction: "outbound",
        status: "sent",
        fromAddress: staffEmail,
        toAddress: customer.email || email,
        subject,
        body: text,
        createdBy: gate.staffId,
        metadata: { source: "employee_communications" },
      });
      await client.query(
        `UPDATE public.support_tickets
            SET first_public_reply_at = COALESCE(first_public_reply_at, now()),
                status = CASE WHEN status = 'open' THEN 'pending' ELSE status END,
                updated_at = now()
          WHERE id = $1::uuid`,
        [ticket.id],
      ).catch(() => {});
      await logTicketEvent(client, tenant, ticket.id, {
        type: "reply",
        actorStaffId: gate.staffId,
        actorLabel: staffName,
        detail: { messageId: msg.id, source: "employee_communications" },
      }).catch(() => {});
      let bell = false;
      if (customer.sourceCustomerId) {
        await client.query(
          `INSERT INTO public.customer_notifications
             (id, tenant_id, "customerId", type, title, body, link, "relatedId", "createdAt")
           VALUES (gen_random_uuid()::text, $1, $2, 'message', $3,
                   'You have a new message from the salon — read it in Support.',
                   '/customer/support', $4, now())`,
          [tenant, customer.sourceCustomerId, subject, msg.id],
        ).then(() => { bell = true; }).catch(() => {});
      }
      return { ticketRef: ticket.ticketRef, messageId: msg.id, bell };
    }).catch(() => null);

    return NextResponse.json({ ok: true, messageId: sent.messageId || null, thread });
  } catch (e: any) {
    console.error("[employee/modules/communications/[id] POST]", e.message);
    return NextResponse.json({ ok: false, error: e.message || "Failed to send the message" }, { status: 500 });
  }
}
