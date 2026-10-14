import { NextRequest, NextResponse } from "next/server"
import { sessionForPortal } from "@/lib/portal-session-scope"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { CsatError, getCsatState, submitCsat } from "@/lib/support/csat"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/support/csat — §16 requester CSAT.
//
//   GET  → the rating state for the customer's most recent finished
//          ticket: 'prompt' (resolved/closed, unrated — the capture
//          renders), 'rated' (the recorded score, read-only), or
//          'none'. Serving the prompt is the request's delivery:
//          the first eligible read stamps csat_requested_at (§16
//          names no separate invitation; the desk's resolved/closed
//          email CTA already lands the customer on this view).
//   POST → { ticketId, score, comment? } records the rating on the
//          ticket row itself (csat_* columns, tree §2) — one rating
//          per ticket; a second submit is refused with the recorded
//          state. A csat_received event lands on the ticket's trail.
//
// Ownership: the customer is resolved from the SESSION email — never
// from a client-sent id — and every statement is predicated on the
// ticket's requester_customer_id, so no other customer's ticket can
// be read or rated through this surface (§16 exposure rules).
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}

function fail(e: unknown) {
  if (e instanceof CsatError) return noStore({ ok: false, error: e.message }, e.status)
  const msg = e instanceof Error ? e.message : String(e)
  console.error("[customer/support/csat] failed:", msg)
  return noStore({ ok: false, error: "CSAT request failed" }, 500)
}

async function sessionCustomer() {
  const { user } = await sessionForPortal("customer")
  if (!user) return { error: noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401) }
  const crm = await getCustomerByEmail(String(user.email || ""))
  if (!crm) return { error: noStore({ error: "no customer record" }, 404) }
  return { user, crm }
}

export async function GET(req: NextRequest) {
  try {
    const s = await sessionCustomer()
    if (s.error) return s.error
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const csat = await getCsatState(client, tenant, s.crm.id)
      return noStore({ csat })
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e) {
    return fail(e)
  }
}

export async function POST(req: NextRequest) {
  try {
    const s = await sessionCustomer()
    if (s.error) return s.error
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== "object") return noStore({ ok: false, error: "Invalid body" }, 400)
    const ticketId = String((body as any).ticketId || "")
    if (!ticketId) return noStore({ ok: false, error: "ticketId is required" }, 400)

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const name = [s.crm.firstName, s.crm.lastName].filter(Boolean).join(" ") || null
      const csat = await submitCsat(client, tenant, s.crm.id, {
        ticketId,
        score: (body as any).score,
        comment: (body as any).comment,
        actorLabel: name ?? s.crm.email ?? null,
      })
      return noStore({ ok: true, csat })
    })
    return out ?? noStore({ ok: false, error: "Database unavailable" }, 500)
  } catch (e) {
    return fail(e)
  }
}
