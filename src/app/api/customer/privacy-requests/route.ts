import { NextRequest, NextResponse } from "next/server"
import { sessionForPortal } from "@/lib/portal-session-scope"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { createTicket, type SupportCategory } from "@/lib/support/tickets"
import { upsertPrivacyDetails, type RegulatedActor } from "@/lib/support/regulated"
import { dsarStateOf } from "@/lib/support/compliance"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/privacy-requests — the CUSTOMER face of the §18 DSAR
// workflow (the desk side is /api/admin/support/tickets/[id]/compliance;
// both consume the one regulated store, privacy_request_details, via
// B2's writers — no parallel store, no generic-ticket detour).
//   GET  → the signed-in customer's own privacy requests: type, the
//          workflow state in plain terms, the outcome, and — when a
//          request closed partly fulfilled — the refs of their cases
//          whose records are retained under legal hold.
//   POST → { requestType: 'access' | 'deletion' } files a request:
//          a privacy_request ticket through the intake spine (the
//          requester is the SESSION customer — never a client-sent
//          id — with identity snapshots stamped) plus its §6 privacy
//          record in the workflow's initial state ('received').
//          One OPEN request per type per customer: a duplicate filing
//          returns the existing request's ref instead of a second case.
//
// The legal-hold reconciliation is stated to the customer BEFORE
// they file (the intake card carries the copy): a copy covers their
// support data; deletion erases what the law allows erased, and
// records under a legal retention hold are kept — with the hold as
// the stated reason on the request — rather than promised away.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}

async function sessionCustomer() {
  const { user } = await sessionForPortal("customer")
  if (!user) return { error: noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401) }
  const crm = await getCustomerByEmail(String(user.email || ""))
  if (!crm) return { error: noStore({ error: "no customer record" }, 404) }
  return { user, crm }
}

const REQUEST_TYPES = ["access", "deletion"] as const

export async function GET(req: NextRequest) {
  try {
    const s = await sessionCustomer()
    if (s.error) return s.error
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req)
      const { rows } = await c.query(
        `SELECT t.ticket_ref, t.created_at::text AS created_at,
                p.request_type, p.identity_verified_at, p.outcome
           FROM public.support_tickets t
           JOIN public.privacy_request_details p
             ON p.tenant_id = t.tenant_id AND p.ticket_id = t.id
          WHERE t.tenant_id = $1::uuid AND t.requester_customer_id = $2::uuid
            AND t.category = 'privacy_request'
          ORDER BY t.created_at DESC LIMIT 50`,
        [tenant, s.crm.id],
      )
      // Cases of this customer whose records stand under legal hold —
      // named on the request when a deletion closed partly fulfilled.
      const held = await c.query(
        `SELECT t.ticket_ref FROM public.support_case_details cd
           JOIN public.support_tickets t ON t.id = cd.ticket_id AND t.tenant_id = cd.tenant_id
          WHERE cd.tenant_id = $1::uuid AND cd.legal_hold
            AND t.requester_customer_id = $2::uuid`,
        [tenant, s.crm.id],
      )
      return noStore({
        requests: rows.map((r: any) => ({
          ticketRef: r.ticket_ref,
          requestType: r.request_type,
          state: dsarStateOf(r),
          outcome: r.outcome ?? null,
          createdAt: r.created_at,
        })),
        retainedUnderLegalHold: held.rows.map((r: any) => String(r.ticket_ref)),
      })
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e) {
    console.error("[customer/privacy-requests] GET failed:", e instanceof Error ? e.message : String(e))
    return noStore({ ok: false, error: "Privacy requests failed to load" }, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const s = await sessionCustomer()
    if (s.error) return s.error
    const payload = await req.json().catch(() => null)
    const requestType = String(payload?.requestType || "")
    if (!(REQUEST_TYPES as readonly string[]).includes(requestType)) {
      return noStore({ ok: false, error: "requestType must be 'access' or 'deletion'" }, 400)
    }
    const actor: RegulatedActor = {
      userId: null,
      staffId: null,
      ip: (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null,
      userAgent: req.headers.get("user-agent"),
    }
    const out = await withPg(async (c) => {
      const tenant = resolveTenantId(req)
      const existing = await c.query(
        `SELECT t.ticket_ref FROM public.support_tickets t
           JOIN public.privacy_request_details p
             ON p.tenant_id = t.tenant_id AND p.ticket_id = t.id
          WHERE t.tenant_id = $1::uuid AND t.requester_customer_id = $2::uuid
            AND t.category = 'privacy_request' AND p.request_type = $3
            AND p.outcome IS NULL AND t.deleted_at IS NULL
          LIMIT 1`,
        [tenant, s.crm.id, requestType],
      )
      if (existing.rows[0]) {
        return noStore(
          { ok: false, error: `You already have an open ${requestType} request (${existing.rows[0].ticket_ref}). We'll finish that one first.`, ticketRef: existing.rows[0].ticket_ref },
          409,
        )
      }
      const name = [s.crm.firstName, s.crm.lastName].filter(Boolean).join(" ") || null
      const ticket = await createTicket(c, tenant, {
        requesterType: "customer",
        requesterCustomerId: s.crm.id,
        requesterName: name,
        requesterEmail: s.crm.email ?? null,
        subject: requestType === "access" ? "Data copy request" : "Data deletion request",
        // The live category vocabulary is the support_categories table
        // (privacy_request is a regulated master category there); the
        // SupportCategory TS union in tickets.ts predates it and has
        // no member for it yet — cast, don't widen a shared union
        // from this route.
        category: "privacy_request" as SupportCategory,
      })
      await upsertPrivacyDetails(c, tenant, ticket.id, {
        requestType,
        fulfillmentNote: "Filed by the customer from their portal",
      }, actor)
      return noStore({ ok: true, ticketRef: ticket.ticketRef, requestType, state: "received" }, 201)
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e) {
    console.error("[customer/privacy-requests] POST failed:", e instanceof Error ? e.message : String(e))
    return noStore({ ok: false, error: "Privacy request failed" }, 500)
  }
}
