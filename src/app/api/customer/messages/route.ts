import { NextRequest, NextResponse } from "next/server"
import { sessionForPortal } from "@/lib/portal-session-scope"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/messages — SA-154 View Messages: the customer's two-way
// thread with the salon, backed by crm_messages — the same store the
// admin customer profile's Communications tab reads, so a message sent
// here is the message staff see.
//
//   GET  → the thread for the session's CRM customer (both directions,
//          oldest first), mapped to { id, from: 'salon'|'customer', text,
//          at, channel }.
//   POST → { message } inserts an inbound row (direction 'inbound',
//          channel 'chat', status 'received').
//
// Ownership: the customer is resolved from the SESSION email — never from
// a client-sent id.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)
    const crm = await getCustomerByEmail(String(user.email || ""))
    if (!crm) return noStore({ messages: [] })

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const r = await client.query(
        `SELECT id::text AS id, direction, channel, body, subject,
                COALESCE(sent_at, created_at)::text AS at
           FROM public.crm_messages
          WHERE tenant_id = $1 AND customer_id = $2::uuid
          ORDER BY COALESCE(sent_at, created_at) ASC
          LIMIT 200`,
        [tenant, crm.id],
      )
      return noStore({
        messages: r.rows.map((m: any) => ({
          id: m.id,
          from: m.direction === "inbound" ? "customer" : "salon",
          text: m.body || m.subject || "",
          at: m.at,
          channel: m.channel,
        })),
      })
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e: any) {
    console.error("[GET /api/customer/messages]", e)
    return noStore({ error: e.message || "Failed to load messages" }, 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)
    const crm = await getCustomerByEmail(String(user.email || ""))
    if (!crm) return noStore({ error: "no customer record" }, 404)

    const body = await req.json().catch(() => ({}))
    const text = String(body.message || "").trim()
    if (!text) return noStore({ error: "Message is empty" }, 400)
    if (text.length > 4000) return noStore({ error: "Message is too long (4000 characters max)" }, 400)

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const ins = await client.query(
        `INSERT INTO public.crm_messages
           (id, tenant_id, customer_id, channel, direction, status, from_address, body, sent_at, created_at)
         VALUES (gen_random_uuid(), $1, $2::uuid, 'chat', 'inbound', 'received', $3, $4, now(), now())
         RETURNING id::text AS id, created_at::text AS at`,
        [tenant, crm.id, String(user.email || ""), text],
      )
      return noStore({ ok: true, message: { id: ins.rows[0].id, from: "customer", text, at: ins.rows[0].at, channel: "chat" } }, 201)
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e: any) {
    console.error("[POST /api/customer/messages]", e)
    return noStore({ error: e.message || "Failed to send message" }, 500)
  }
}
