import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  appendToTelemedSupportTicket,
  fileTelemedSupportTicket,
  isTelemedSupportTopic,
  listTelemedSupportTickets,
  resolveTelemedSupportParty,
  TELEMED_SUPPORT_TOPICS,
} from "@/lib/telemedicine/support"
import type { SupportPriority } from "@/lib/support/tickets"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §13 TROUBLESHOOTING — the vet / partner-pharmacy
// support intake into the ONE platform desk (see
// src/lib/telemedicine/support.ts for the census: the desk's schema
// was designed for 'vet' | 'pharmacy' requesters; this face is the
// intake B6 named as missing). GET lists the caller's own tickets
// with their conversations; POST files a new ticket under a §13 leaf
// topic, or appends to one of the caller's own open tickets when
// ticketId is given. A caller who is neither a roster vet nor the
// partner pharmacy is refused — telemed actors only; customers and
// staff have their own doors into the same desk.

const PRIORITIES = ["low", "normal", "high", "urgent"]

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const result = await withPg(async (client) => {
    const party = await resolveTelemedSupportParty(client, user.authUserId, user.email)
    if (!party) return { kind: "not_party" as const }
    const tickets = await listTelemedSupportTickets(client, user.authUserId!, party.type)
    return { kind: "ok" as const, party, tickets }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_party") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian or the partner pharmacy." },
      { status: 403 },
    )
  }
  return NextResponse.json({
    party: { type: result.party.type, name: result.party.name },
    topics: TELEMED_SUPPORT_TOPICS,
    tickets: result.tickets,
  })
}

export async function POST(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const payload = await req.json().catch(() => null)
  const body = String(payload?.body || "").trim()
  if (!body) {
    return NextResponse.json({ ok: false, error: "Message is required" }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const party = await resolveTelemedSupportParty(client, user.authUserId, user.email)
    if (!party) return { kind: "not_party" as const }

    if (payload?.ticketId) {
      const appended = await appendToTelemedSupportTicket(
        client, party, user.authUserId!, String(payload.ticketId), body,
      )
      if (!appended) return { kind: "not_appendable" as const }
      return {
        kind: "appended" as const,
        ticketRef: appended.ticket.ticketRef,
        messageId: appended.messageId,
      }
    }

    if (!isTelemedSupportTopic(payload?.topic)) {
      return { kind: "bad_topic" as const }
    }
    const priority = (PRIORITIES.includes(payload?.priority)
      ? payload.priority
      : "normal") as SupportPriority
    const filed = await fileTelemedSupportTicket(client, party, user.authUserId!, {
      topic: payload.topic,
      subject: payload?.subject ? String(payload.subject) : null,
      body,
      priority,
    })
    return {
      kind: "created" as const,
      ticketRef: filed.ticket.ticketRef,
      messageId: filed.messageId,
    }
  })
  if (!result) {
    return NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
  }
  if (result.kind === "not_party") {
    return NextResponse.json(
      { ok: false, error: "This account is not a telemedicine veterinarian or the partner pharmacy." },
      { status: 403 },
    )
  }
  if (result.kind === "bad_topic") {
    return NextResponse.json(
      {
        ok: false,
        error: "Choose a troubleshooting topic.",
        topics: Object.keys(TELEMED_SUPPORT_TOPICS),
      },
      { status: 400 },
    )
  }
  if (result.kind === "not_appendable") {
    return NextResponse.json(
      { ok: false, error: "That ticket isn't open on this account." },
      { status: 404 },
    )
  }
  if (result.kind === "appended") {
    return NextResponse.json({
      ok: true, ticketRef: result.ticketRef, messageId: result.messageId, created: false,
    })
  }
  return NextResponse.json(
    { ok: true, ticketRef: result.ticketRef, messageId: result.messageId, created: true },
    { status: 201 },
  )
}
