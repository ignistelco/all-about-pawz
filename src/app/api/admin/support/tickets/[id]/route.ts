import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import {
  appendTicketMessage, getTicketById, listTicketEvents, listTicketMessages, logTicketEvent,
  SUPPORT_CATEGORIES, type SupportCategory, type SupportPriority, type SupportTicketStatus,
} from "@/lib/support/tickets"
import { notifyTicketReply, notifyTicketResolved } from "@/lib/support/notify"
import { resolveActingStaff } from "@/lib/support/actor"
import { maybeSendSmsReply } from "@/lib/support/twilio"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/support/tickets/[id]
//   GET   → ticket + full conversation (internal notes included — staff)
//           + the append-only event history (every event, dated).
//   POST  → { body, kind: 'reply' | 'note' }
//           reply: outbound conversation row, first-reply stamp, open →
//           pending, requester notified (bell for shop-linked customers +
//           the support_agent_reply email; SMS leg for SMS-origin
//           tickets when Twilio is configured).
//           note: INTERNAL note — staff-only forever: customer_id NULL +
//           metadata.internal_note = true, so no requester read path can
//           surface it.
//   PATCH → { status?, priority?, category?, assignedStaffId?,
//             mergedIntoId? } — every change lands a ticket_events row;
//           resolved/closed transitions fire the thank-you email.
// ============================================================================

async function ctxId(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  return id
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("support", "read")
  if (gate) return gate
  const id = await ctxId(ctx)

  const out = await withPg(async (c) => {
    const tenant = resolveTenantId(req)
    const ticket = await getTicketById(c, tenant, id)
    if (!ticket) return NextResponse.json({ error: "Ticket not found" }, { status: 404 })
    const messages = await listTicketMessages(c, ticket, { includeInternal: true })
    const events = await listTicketEvents(c, ticket.id)
    let dmca: any = null
    if (ticket.category === "dmca") {
      const d = await c.query(
        `SELECT * FROM public.dmca_details WHERE ticket_id = $1::uuid`,
        [ticket.id],
      ).catch(() => ({ rows: [] as any[] }))
      dmca = d.rows[0] ?? null
    }
    return NextResponse.json({ ticket, messages, events, dmca })
  })
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("support", "write")
  if (gate) return gate
  const id = await ctxId(ctx)
  const payload = await req.json().catch(() => null)
  const text = String(payload?.body || "").trim()
  const kind = payload?.kind === "note" ? "note" : "reply"
  if (!text) return NextResponse.json({ ok: false, error: "Message body is required" }, { status: 400 })

  const staff = await resolveActingStaff()

  const out = await withPg(async (c) => {
    const tenant = resolveTenantId(req)
    const ticket = await getTicketById(c, tenant, id)
    if (!ticket) return NextResponse.json({ ok: false, error: "Ticket not found" }, { status: 404 })

    if (kind === "note") {
      const msg = await appendTicketMessage(c, tenant, ticket, {
        customerId: null, // internal notes never attach to a customer read path
        channel: "chat",
        direction: "outbound",
        status: "sent",
        fromAddress: staff?.email ?? null,
        body: text,
        createdBy: staff?.staffId ?? null,
        metadata: { source: "support_desk", internal_note: true },
      })
      await logTicketEvent(c, tenant, ticket.id, {
        type: "internal_note", actorStaffId: staff?.staffId ?? null, actorLabel: staff?.name ?? null,
        detail: { messageId: msg.id },
      }).catch(() => {})
      return NextResponse.json({ ok: true, kind, messageId: msg.id })
    }

    // Reply — the conversation row the requester's portal thread renders.
    const msg = await appendTicketMessage(c, tenant, ticket, {
      customerId: ticket.requesterCustomerId,
      channel: "chat",
      direction: "outbound",
      status: "sent",
      fromAddress: staff?.email ?? null,
      toAddress: ticket.requesterEmail,
      body: text,
      createdBy: staff?.staffId ?? null,
      metadata: { source: "support_desk" },
    })

    // First public reply stamp + the open → pending transition (we've
    // answered; the ball is with the requester now).
    await c.query(
      `UPDATE public.support_tickets
          SET first_public_reply_at = COALESCE(first_public_reply_at, now()),
              status = CASE WHEN status = 'open' THEN 'pending' ELSE status END,
              updated_at = now()
        WHERE id = $1::uuid`,
      [ticket.id],
    )
    await logTicketEvent(c, tenant, ticket.id, {
      type: "reply", actorStaffId: staff?.staffId ?? null, actorLabel: staff?.name ?? null,
      detail: { messageId: msg.id },
    }).catch(() => {})

    // Notify: bell for shop-linked customers + the reply email for
    // everyone with an address + the SMS leg for SMS-origin tickets.
    // All best-effort — the reply itself has already landed.
    let bell = false
    let shopCustomerId: string | null = null
    if (ticket.requesterType === "customer" && ticket.requesterCustomerId) {
      const link = await c.query(
        `SELECT source_customer_id::text AS scid FROM public.crm_customers WHERE id = $1::uuid AND tenant_id = $2`,
        [ticket.requesterCustomerId, tenant],
      )
      shopCustomerId = link.rows[0]?.scid ?? null
      if (shopCustomerId) {
        await c.query(
          `INSERT INTO public.customer_notifications
             (id, tenant_id, "customerId", type, title, body, link, "relatedId", "createdAt")
           VALUES (gen_random_uuid()::text, $1, $2, 'message', $3,
                   'Support replied to your ticket — read it in Support.',
                   '/customer/support', $4, now())`,
          [tenant, shopCustomerId, ticket.subject, msg.id],
        ).then(() => { bell = true }).catch(() => {})
      }
    }
    const emailed = await notifyTicketReply(ticket, text)
    const sms = await maybeSendSmsReply(c, ticket, text)

    return NextResponse.json({ ok: true, kind, messageId: msg.id, bell, emailed, sms })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}

const STATUSES: SupportTicketStatus[] = ["open", "pending", "resolved", "closed"]
const PRIORITIES: SupportPriority[] = ["low", "normal", "high", "urgent"]

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("support", "write")
  if (gate) return gate
  const id = await ctxId(ctx)
  const payload = await req.json().catch(() => null)
  if (!payload) return NextResponse.json({ ok: false, error: "Invalid body" }, { status: 400 })
  const staff = await resolveActingStaff()

  const out = await withPg(async (c) => {
    const tenant = resolveTenantId(req)
    const ticket = await getTicketById(c, tenant, id)
    if (!ticket) return NextResponse.json({ ok: false, error: "Ticket not found" }, { status: 404 })

    const sets: string[] = ["updated_at = now()"]
    const args: any[] = [ticket.id]
    const events: { type: string; detail: Record<string, unknown> }[] = []
    let resolvedOutcome: "resolved" | "closed" | null = null

    // Merge (v1): link to the surviving ticket + close as duplicate.
    // Content is never moved or deleted; later replies re-attach to the
    // survivor through the requester's own thread.
    if (payload.mergedIntoId) {
      const target = await getTicketById(c, tenant, String(payload.mergedIntoId))
      if (!target || target.id === ticket.id) {
        return NextResponse.json({ ok: false, error: "Merge target must be another ticket in this tenant" }, { status: 400 })
      }
      args.push(target.id); sets.push(`merged_into_id = $${args.length}::uuid`)
      sets.push("status = 'closed'", "closed_at = now()", "resolved_at = COALESCE(resolved_at, now())")
      events.push({ type: "merged", detail: { intoTicketId: target.id, intoRef: target.ticketRef } })
      events.push({ type: "status_changed", detail: { from: ticket.status, to: "closed", reason: "merged" } })
    } else if (payload.status !== undefined) {
      if (!STATUSES.includes(payload.status)) {
        return NextResponse.json({ ok: false, error: `Unknown status "${payload.status}"` }, { status: 400 })
      }
      args.push(payload.status); sets.push(`status = $${args.length}`)
      if (payload.status === "resolved") sets.push("resolved_at = now()", "closed_at = NULL")
      else if (payload.status === "closed") sets.push("closed_at = now()", "resolved_at = COALESCE(resolved_at, now())")
      else sets.push("resolved_at = NULL", "closed_at = NULL")
      if (payload.status !== ticket.status) {
        events.push({ type: "status_changed", detail: { from: ticket.status, to: payload.status } })
        if (payload.status === "resolved" || payload.status === "closed") resolvedOutcome = payload.status
      }
    }
    if (payload.priority !== undefined && payload.priority !== ticket.priority) {
      if (!PRIORITIES.includes(payload.priority)) {
        return NextResponse.json({ ok: false, error: `Unknown priority "${payload.priority}"` }, { status: 400 })
      }
      args.push(payload.priority); sets.push(`priority = $${args.length}`)
      events.push({ type: "priority_changed", detail: { from: ticket.priority, to: payload.priority } })
    }
    if (payload.category !== undefined && payload.category !== ticket.category) {
      if (!SUPPORT_CATEGORIES.includes(payload.category as SupportCategory)) {
        return NextResponse.json({ ok: false, error: `Unknown category "${payload.category}"` }, { status: 400 })
      }
      args.push(payload.category); sets.push(`category = $${args.length}`)
      events.push({ type: "category_changed", detail: { from: ticket.category, to: payload.category } })
    }
    if (payload.assignedStaffId !== undefined && payload.assignedStaffId !== ticket.assignedStaffId) {
      if (payload.assignedStaffId === null) {
        sets.push("assigned_staff_id = NULL")
        events.push({ type: "assigned", detail: { from: ticket.assignedStaffId, to: null } })
      } else {
        const chk = await c.query(
          `SELECT id, display_name FROM public.crm_staff WHERE id = $1::uuid AND tenant_id = $2 AND is_active`,
          [payload.assignedStaffId, tenant],
        )
        if (chk.rows.length === 0) {
          return NextResponse.json({ ok: false, error: "Assignee is not an active staff member of this tenant" }, { status: 400 })
        }
        args.push(payload.assignedStaffId); sets.push(`assigned_staff_id = $${args.length}::uuid`)
        events.push({ type: "assigned", detail: { from: ticket.assignedStaffId, to: payload.assignedStaffId, toName: chk.rows[0].display_name } })
      }
    }

    await c.query(`UPDATE public.support_tickets SET ${sets.join(", ")} WHERE id = $1::uuid`, args)
    for (const e of events) {
      await logTicketEvent(c, tenant, ticket.id, {
        type: e.type, actorStaffId: staff?.staffId ?? null, actorLabel: staff?.name ?? null, detail: e.detail,
      }).catch(() => {})
    }

    const updated = await getTicketById(c, tenant, id)
    // The thank-you leg fires on the resolved/closed transition only.
    const emailed = resolvedOutcome && updated ? await notifyTicketResolved(updated, resolvedOutcome) : false
    return NextResponse.json({ ok: true, ticket: updated, emailed })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}
