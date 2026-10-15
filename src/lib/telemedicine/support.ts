import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolvePharmacyActor,
  resolveTelemedVet,
} from "@/lib/telemedicine/prescriptions"
import {
  appendTicketMessage,
  createTicket,
  getTicketById,
  listTicketMessages,
  type SupportCategory,
  type SupportPriority,
  type SupportTicket,
} from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"

// ============================================================================
// Telemedicine §13 TROUBLESHOOTING — the telemed actors' intake into the
// ONE platform support desk.
//
// Census (firsthand, 2026-10-14, foreground catalog reads + code reads):
//
// The tree's §13 leaves (verbatim):
//   13.1 Connection issues · 13.2 Video quality · 13.3 Prescription
//   errors (M11,M3) · 13.4 Client disputes (M11,M13) · 13.5
//   Credentialing issues · 13.6 Order and delivery issues (M13,M14) ·
//   13.7 Payout issues (M3,M13)
//
// The desk was DESIGNED for these requesters: the support-desk tree's
// ticket anatomy names requester_type "customer | employee | seller |
// vet | pharmacy | franchise | external", and the live
// support_tickets_requester_type_check + requester_identity_check
// carry 'vet' and 'pharmacy' branches (both require requester_user_id
// NOT NULL, the other requester FKs NULL). But NO intake face existed:
// the customer (api/customer/messages), employee, seller, DMCA, SMS,
// and webhook intakes are the only doors — support B6's named gap
// ("vet/pharmacy/franchise requester types have NO intake anywhere").
// This module is §13's telemed face of that gap: a vet or the partner
// pharmacy files into the same desk, through the same spine
// (createTicket / appendTicketMessage in src/lib/support/tickets.ts),
// and reads their own tickets back.
//
// SPINE VERDICT (the B14 lesson applied): this lineage's copy of
// createTicket does NOT carry the B14 binding defect — counted
// firsthand (17 columns / 17 expressions / 13 params, subject uncast,
// conversation on $12::uuid, metadata on $13::jsonb) and PROVEN
// behaviorally against the live enterprise schema: the verbatim
// conversation + ticket + event + message statements landed a 'vet'
// ticket (SUP-0107, ref stamped by support_tickets_assign_ref), read
// back through TICKET_COLS / listTicketMessages shapes, and the
// identity CHECK refused a vet row without requester_user_id (23514).
// Probes removed (events via the app.allow_event_mutation='on'
// retention path the immutability trigger names); baselines restored.
//
// CATEGORIES: the desk's vocabulary is the support_categories TABLE
// (support_tickets.category is an FK to it) — 11 active codes live.
// Every §13 leaf maps onto a code that exists there AND in this
// lineage's SupportCategory union; the leaf itself rides
// metadata.topic, the desk's own per-intake convention (cf. the seller
// intake's metadata.source). No category is invented:
//   13.1 connection_issues      → technical
//   13.2 video_quality          → technical
//   13.3 prescription_errors    → technical
//   13.4 client_disputes        → general
//   13.5 credentialing_issues   → general
//   13.6 order_delivery_issues  → general
//   13.7 payout_issues          → payments
//
// Per-leaf notes:
// - 13.3 is the SUPPORT face of a prescription error (a transmission
//   failure, a pharmacy-side error report). Clinical incident
//   reporting — harm, near-miss, quality — is §11.3's store
//   (telemed_incidents, built in §11) and is not replaced by this.
// - 13.4's client side already has its window (/customer/support via
//   api/customer/messages, same spine). This face is the vet's side:
//   a dispute about their consult files here under their own name.
// - 13.7 is a support category only. The money model is decided
//   (agency + Connect Express destination charges); payout EXECUTION
//   lives with §8/§17's build, never in an intake.
// - 13.1 / 13.2 / 13.5's HELP CONTENT (how-to articles) is
//   Document-Center authoring: doc_articles holds exactly 2 published
//   rows, both audience 'buyer' — zero telemed troubleshooting
//   content exists. The intake below is the working mechanism today;
//   the articles surface through the §12 reader the day they are
//   authored. Content is Sunny/client-authored, never written here.
//
// Audit: a filing's trail is the desk's own — createTicket stamps a
// 'created' support_ticket_events row; no parallel telemed audit row
// is written (the seller intake's precedent).
//
// Known desk-side observation (named, not absorbed): notify.ts's
// supportViewUrl has no vet/pharmacy case — the receipt email's view
// link falls to the default. The receipt + SUP reference are the
// material content; the view-link case belongs to the desk lineage.
// ============================================================================

export const TELEMED_SUPPORT_TOPICS = {
  connection_issues: { leaf: "13.1", label: "Connection issues", category: "technical" },
  video_quality: { leaf: "13.2", label: "Video quality", category: "technical" },
  prescription_errors: { leaf: "13.3", label: "Prescription errors", category: "technical" },
  client_disputes: { leaf: "13.4", label: "Client disputes", category: "general" },
  credentialing_issues: { leaf: "13.5", label: "Credentialing issues", category: "general" },
  order_delivery_issues: { leaf: "13.6", label: "Order and delivery issues", category: "general" },
  payout_issues: { leaf: "13.7", label: "Payout issues", category: "payments" },
} as const satisfies Record<
  string,
  { leaf: string; label: string; category: SupportCategory }
>

export type TelemedSupportTopic = keyof typeof TELEMED_SUPPORT_TOPICS

export function isTelemedSupportTopic(v: unknown): v is TelemedSupportTopic {
  return typeof v === "string" && v in TELEMED_SUPPORT_TOPICS
}

export interface TelemedSupportParty {
  type: "vet" | "pharmacy"
  name: string
  email: string | null
}

/** The caller's desk identity: roster vet first, then partner pharmacy
 *  (the §12 commercial route's resolution order). */
export async function resolveTelemedSupportParty(
  client: pg.Client,
  authUserId: string | null | undefined,
  email: string | null | undefined,
): Promise<TelemedSupportParty | null> {
  const vet = await resolveTelemedVet(client, authUserId)
  if (vet) return { type: "vet", name: vet.displayName, email: email ?? null }
  const partner = await resolvePharmacyActor(client, authUserId)
  if (partner) return { type: "pharmacy", name: partner.pharmacyName, email: email ?? null }
  return null
}

/** The party's own tickets (identity-keyed: requester_user_id + type),
 *  newest activity first, each with its public conversation. */
export async function listTelemedSupportTickets(
  client: pg.Client,
  authUserId: string,
  partyType: "vet" | "pharmacy",
): Promise<{ ticket: SupportTicket; messages: unknown[] }[]> {
  const tenant = MASTER_TENANT()
  const rows = await client.query(
    `SELECT id::text AS id FROM public.support_tickets
      WHERE tenant_id = $1 AND requester_user_id = $2::uuid AND requester_type = $3
      ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 50`,
    [tenant, authUserId, partyType],
  )
  const out: { ticket: SupportTicket; messages: unknown[] }[] = []
  for (const r of rows.rows as any[]) {
    const t = await getTicketById(client, tenant, r.id)
    if (!t) continue
    const messages = await listTicketMessages(client, t)
    out.push({ ticket: t, messages })
  }
  return out
}

/** File a new §13 ticket for the party under a leaf topic. */
export async function fileTelemedSupportTicket(
  client: pg.Client,
  party: TelemedSupportParty,
  authUserId: string,
  input: { topic: TelemedSupportTopic; subject?: string | null; body: string; priority?: SupportPriority },
): Promise<{ ticket: SupportTicket; messageId: string }> {
  const tenant = MASTER_TENANT()
  const spec = TELEMED_SUPPORT_TOPICS[input.topic]
  const subject =
    String(input.subject || "").trim() ||
    `${spec.label} — ${String(input.body).split("\n")[0].slice(0, 60)}`
  const ticket = await createTicket(client, tenant, {
    requesterType: party.type,
    requesterUserId: authUserId,
    requesterName: party.name,
    requesterEmail: party.email,
    subject,
    category: spec.category,
    priority: input.priority ?? "normal",
    metadata: { source: "telemed_support", topic: input.topic, leaf: spec.leaf },
  })
  const msg = await appendTicketMessage(client, tenant, ticket, {
    customerId: null,
    channel: "chat",
    direction: "inbound",
    status: "received",
    fromAddress: party.email,
    body: input.body,
    metadata: { source: "telemed_support", topic: input.topic },
  })
  void notifyTicketReceived(ticket).catch(() => {})
  return { ticket, messageId: msg.id }
}

/** Append to one of the party's own open tickets (the seller intake's
 *  rule: own + open/pending only). Null when the ticket isn't theirs
 *  or isn't open. */
export async function appendToTelemedSupportTicket(
  client: pg.Client,
  party: TelemedSupportParty,
  authUserId: string,
  ticketId: string,
  body: string,
): Promise<{ ticket: SupportTicket; messageId: string } | null> {
  const tenant = MASTER_TENANT()
  const t = await getTicketById(client, tenant, ticketId)
  if (!t) return null
  if (t.requesterUserId !== authUserId || t.requesterType !== party.type) return null
  if (t.status !== "open" && t.status !== "pending") return null
  const msg = await appendTicketMessage(client, tenant, t, {
    customerId: null,
    channel: "chat",
    direction: "inbound",
    status: "received",
    fromAddress: party.email,
    body,
    metadata: { source: "telemed_support" },
  })
  return { ticket: t, messageId: msg.id }
}
