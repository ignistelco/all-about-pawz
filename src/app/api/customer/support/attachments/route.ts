import { NextRequest, NextResponse } from "next/server"
import { sessionForPortal } from "@/lib/portal-session-scope"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { findOpenTicketForCustomer, getOrCreateCustomerTicket } from "@/lib/support/tickets"
import {
  AttachmentError, createAttachment, listAttachmentsForRequester,
} from "@/lib/support/attachments"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/support/attachments — §7 attachments, requester side.
//
// The customer's files on their own support conversation:
//   GET  → attachments on the customer's open ticket — PUBLIC ones
//          only, enforced in the read query itself (§16): an internal
//          attachment is never in this shape, by construction.
//   POST → multipart { file } — attach a file to the conversation
//          (the open ticket, opened on first contact exactly like the
//          first message opens it). Requester files are always
//          'public' — visibility is a staff-side concept.
//
// Ownership: the customer is resolved from the SESSION email — never
// from a client-sent id. Scan discipline is shared with the desk:
// uploads land 'pending' and nothing downloads until the scan is
// clean; the thread shows the state as it is.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}

function fail(e: unknown) {
  if (e instanceof AttachmentError) return noStore({ ok: false, error: e.message }, e.status)
  const msg = e instanceof Error ? e.message : String(e)
  console.error("[customer/support/attachments] failed:", msg)
  return noStore({ ok: false, error: "Attachment request failed" }, 500)
}

async function sessionCustomer(req: NextRequest) {
  const { user } = await sessionForPortal("customer")
  if (!user) return { error: noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401) }
  const crm = await getCustomerByEmail(String(user.email || ""))
  if (!crm) return { error: noStore({ error: "no customer record" }, 404) }
  return { user, crm }
}

export async function GET(req: NextRequest) {
  try {
    const s = await sessionCustomer(req)
    if (s.error) return s.error
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const ticket = await findOpenTicketForCustomer(client, tenant, s.crm.id)
      if (!ticket) return noStore({ attachments: [], ticketRef: null })
      const attachments = await listAttachmentsForRequester(client, tenant, s.crm.id, ticket.id)
      return noStore({ attachments, ticketRef: ticket.ticketRef })
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e) {
    return fail(e)
  }
}

export async function POST(req: NextRequest) {
  try {
    const s = await sessionCustomer(req)
    if (s.error) return s.error
    const form = await req.formData().catch(() => null)
    if (!form) return noStore({ ok: false, error: "Multipart form required" }, 400)
    const file = form.get("file")
    if (!(file instanceof File)) return noStore({ ok: false, error: "A file is required" }, 400)

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const name = [s.crm.firstName, s.crm.lastName].filter(Boolean).join(" ") || null
      const { ticket } = await getOrCreateCustomerTicket(
        client, tenant,
        { id: s.crm.id, name, email: s.crm.email || String(s.user.email || "") || null },
        "Attachment",
      )
      const bytes = new Uint8Array(await file.arrayBuffer())
      const attachment = await createAttachment(client, tenant, {
        ticket,
        filename: file.name || "attachment",
        declaredMime: file.type || null,
        bytes,
        visibility: "public",
        actorLabel: name ?? s.crm.email ?? null,
        actorKind: "requester",
        via: "customer_portal",
      })
      return noStore({ ok: true, attachment, ticketRef: ticket.ticketRef }, 201)
    })
    return out ?? noStore({ ok: false, error: "Database unavailable" }, 500)
  } catch (e) {
    return fail(e)
  }
}
