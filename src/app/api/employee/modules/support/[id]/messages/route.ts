import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";
import {
  appendTicketMessage, getTicketById, logTicketEvent,
} from "@/lib/support/tickets";
import { notifyTicketReply } from "@/lib/support/notify";
import { maybeSendSmsReply } from "@/lib/support/twilio";
import {
  SUPPORT_MODULE_CODE,
  staffIdentity,
  visibilitySql,
} from "@/lib/employee/support";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// POST /api/employee/modules/support/[id]/messages — work a ticket from
// the employee Support surface. { body, kind: 'reply' | 'note' }.
//
//   reply — an outbound conversation row through the shared spine
//           (appendTicketMessage), the first-reply stamp, open →
//           pending, and the desk's notification legs: the customer's
//           bell row for shop-linked customers + the reply email + the
//           SMS leg for SMS-origin tickets — all best-effort, exactly
//           as the desk fires them; the reply itself has landed first.
//   note  — an INTERNAL note, and §20 §3 is the law here: internal
//           notes are EVENTS. The note lands as one append-only
//           support_ticket_events row (type 'internal_note', the body
//           in the event detail, §4's payload design) and NEVER as a
//           crm_messages row — so no requester read path (the customer
//           thread, the requester's own surface) can ever surface it.
//
// GATE: 'support' at write, plus the ticket inside the caller's tenant
// and §18 visibility reach.
// ============================================================================

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Support area is not assigned to you at a level that can work tickets. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

async function ctxId(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return id;
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const id = await ctxId(ctx);
  const payload = await req.json().catch(() => null);
  const text = String(payload?.body || "").trim();
  const kind = payload?.kind === "note" ? "note" : "reply";
  if (!text) return NextResponse.json({ ok: false, error: "Message body is required" }, { status: 400 });

  try {
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(c, tenant, userId, SUPPORT_MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "write")) return notAssigned();

      const params: unknown[] = [tenant];
      const vis = visibilitySql("t", params, gate);
      params.push(id);
      const seen = await c.query(
        `SELECT t.id::text AS id FROM public.support_tickets t
          WHERE t.tenant_id = $1 AND ${vis} AND t.id = $${params.length}::uuid LIMIT 1`,
        params,
      );
      if (!seen.rows[0]) return NextResponse.json({ ok: false, error: "Ticket not found" }, { status: 404 });
      const ticket = await getTicketById(c, tenant, id);
      if (!ticket) return NextResponse.json({ ok: false, error: "Ticket not found" }, { status: 404 });
      const me = await staffIdentity(c, tenant, gate.staffId);

      if (kind === "note") {
        await logTicketEvent(c, tenant, ticket.id, {
          type: "internal_note",
          actorStaffId: gate.staffId,
          actorLabel: me.name,
          detail: { body: text, source: "employee_support" },
        });
        return NextResponse.json({ ok: true, kind });
      }

      // Reply — the conversation row the requester's portal thread renders.
      const msg = await appendTicketMessage(c, tenant, ticket, {
        customerId: ticket.requesterCustomerId,
        channel: "chat",
        direction: "outbound",
        status: "sent",
        fromAddress: me.email,
        toAddress: ticket.requesterEmail,
        body: text,
        createdBy: gate.staffId,
        metadata: { source: "employee_support" },
      });

      // First public reply stamp + the open → pending transition (we've
      // answered; the ball is with the requester now).
      await c.query(
        `UPDATE public.support_tickets
            SET first_public_reply_at = COALESCE(first_public_reply_at, now()),
                status = CASE WHEN status = 'open' THEN 'pending' ELSE status END,
                updated_at = now()
          WHERE id = $1::uuid`,
        [ticket.id],
      );
      await logTicketEvent(c, tenant, ticket.id, {
        type: "reply", actorStaffId: gate.staffId, actorLabel: me.name,
        detail: { messageId: msg.id },
      }).catch(() => {});

      // Notify: bell for shop-linked customers + the reply email for
      // everyone with an address + the SMS leg for SMS-origin tickets.
      // All best-effort — the reply itself has already landed.
      let bell = false;
      if (ticket.requesterType === "customer" && ticket.requesterCustomerId) {
        const link = await c.query(
          `SELECT source_customer_id::text AS scid FROM public.crm_customers WHERE id = $1::uuid AND tenant_id = $2`,
          [ticket.requesterCustomerId, tenant],
        );
        const shopCustomerId = link.rows[0]?.scid ?? null;
        if (shopCustomerId) {
          await c.query(
            `INSERT INTO public.customer_notifications
               (id, tenant_id, "customerId", type, title, body, link, "relatedId", "createdAt")
             VALUES (gen_random_uuid()::text, $1, $2, 'message', $3,
                     'Support replied to your ticket — read it in Support.',
                     '/customer/support', $4, now())`,
            [tenant, shopCustomerId, ticket.subject, msg.id],
          ).then(() => { bell = true; }).catch(() => {});
        }
      }
      const emailed = await notifyTicketReply(ticket, text);
      const sms = await maybeSendSmsReply(c, ticket, text);

      return NextResponse.json({ ok: true, kind, messageId: msg.id, bell, emailed, sms });
    });
    return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/support/[id]/messages POST]", e.message);
    return NextResponse.json({ ok: false, error: e.message || "Failed to send" }, { status: 500 });
  }
}
