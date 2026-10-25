import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { resolveShopSeller } from "@/lib/sellers/shop-grid"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/seller-messages — the customer's side of seller
// messaging (§6.8.1 / §6.14). The store is the seller inbox's own:
// public.seller_message_threads / public.seller_messages, which
// /api/seller/messages reads and replies on — so a message sent here
// is the message the seller's inbox shows.
//   GET            → my threads (with the seller's shop identity);
//                    ?thread=<id> adds that thread's messages
//   POST { sellerSlug | threadId, subject?, body }
//                  → starts a thread with the shop's seller (resolved
//                    from the public slug, approved sellers only) or
//                    replies on one of MY threads.
// The sender is the SESSION's CRM customer — never a client-sent id.
// Signed-in only: a thread belongs to an account, like the order it
// usually concerns.
// ============================================================================

async function sessionCustomer() {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  const email = payload?.email?.toLowerCase()
  if (!email) return null
  const crm = await getCustomerByEmail(email).catch(() => null)
  return crm ? { email, customerId: String(crm.id) } : null
}

export async function GET(req: NextRequest) {
  const who = await sessionCustomer()
  if (!who) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const threadId = req.nextUrl.searchParams.get("thread") || ""
  const out = await withPg(async (c) => {
    const threads = await c.query(
      `SELECT t.id, t.seller_id, t.subject, t.status, t.last_message_at, t.created_at,
              s.display_name AS seller_name, s.slug AS seller_slug
         FROM public.seller_message_threads t
         JOIN public.sellers s ON s.id = t.seller_id
        WHERE t.tenant_id = $1 AND t.customer_id = $2::uuid
        ORDER BY t.last_message_at DESC NULLS LAST, t.created_at DESC
        LIMIT 100`,
      [TENANT_ID(), who.customerId],
    )
    let messages: any[] = []
    if (threadId) {
      const own = await c.query(
        `SELECT id FROM public.seller_message_threads
          WHERE id = $1::uuid AND tenant_id = $2 AND customer_id = $3::uuid LIMIT 1`,
        [threadId, TENANT_ID(), who.customerId],
      )
      if (own.rows[0]) {
        const res = await c.query(
          `SELECT id, sender_type, body, created_at FROM public.seller_messages
            WHERE tenant_id = $1 AND thread_id = $2::uuid
            ORDER BY created_at ASC LIMIT 200`,
          [TENANT_ID(), threadId],
        )
        messages = res.rows
      }
    }
    return { threads: threads.rows, messages }
  })
  // withPg null = the read itself failed; never serve that as an
  // empty inbox (same rule as the orders/tracking fix).
  if (!out) return NextResponse.json({ error: "Messages are unavailable right now." }, { status: 500 })
  return NextResponse.json(out)
}

export async function POST(req: NextRequest) {
  const who = await sessionCustomer()
  if (!who) {
    return NextResponse.json(
      { error: "Sign in to message a seller — your note will be waiting here when you do." },
      { status: 401 },
    )
  }
  const body = await req.json().catch(() => ({}))
  const text = typeof body?.body === "string" ? body.body.trim().slice(0, 4000) : ""
  if (!text) return NextResponse.json({ error: "Write a message first." }, { status: 400 })
  const tenant = TENANT_ID()

  const out = await withPg(async (c) => {
    let threadId = typeof body?.threadId === "string" ? body.threadId : ""
    if (threadId) {
      const own = await c.query(
        `SELECT id FROM public.seller_message_threads
          WHERE id = $1::uuid AND tenant_id = $2 AND customer_id = $3::uuid LIMIT 1`,
        [threadId, tenant, who.customerId],
      )
      if (!own.rows[0]) return { notFound: true as const }
    } else {
      const slug = typeof body?.sellerSlug === "string" ? body.sellerSlug : ""
      if (!slug) return { badSeller: true as const }
      const { isPublic, seller } = await resolveShopSeller(slug)
      if (!isPublic || !seller) return { badSeller: true as const }
      const existing = await c.query(
        `SELECT id FROM public.seller_message_threads
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND customer_id = $3::uuid
            AND status = 'open'
          ORDER BY created_at DESC LIMIT 1`,
        [tenant, seller.id, who.customerId],
      )
      if (existing.rows[0]) {
        threadId = String(existing.rows[0].id)
      } else {
        const subject =
          typeof body?.subject === "string" && body.subject.trim()
            ? body.subject.trim().slice(0, 200)
            : `Message for ${seller.displayName}`
        const ins = await c.query(
          `INSERT INTO public.seller_message_threads
             (tenant_id, seller_id, customer_id, subject, status, last_message_at)
           VALUES ($1, $2::uuid, $3::uuid, $4, 'open', now())
           RETURNING id`,
          [tenant, seller.id, who.customerId, subject],
        )
        threadId = String(ins.rows[0].id)
      }
    }
    const msg = await c.query(
      `INSERT INTO public.seller_messages (tenant_id, thread_id, sender_type, sender_id, body)
       VALUES ($1, $2::uuid, 'customer', $3::uuid, $4)
       RETURNING id, sender_type, body, created_at`,
      [tenant, threadId, who.customerId, text],
    )
    await c.query(
      `UPDATE public.seller_message_threads SET last_message_at = now(), updated_at = now() WHERE id = $1::uuid`,
      [threadId],
    )
    return { threadId, message: msg.rows[0] }
  })

  if (!out) return NextResponse.json({ error: "Messages are unavailable right now." }, { status: 500 })
  if ((out as any)?.notFound) return NextResponse.json({ error: "That conversation isn't on your account." }, { status: 404 })
  if ((out as any)?.badSeller) return NextResponse.json({ error: "That shop can't take messages right now." }, { status: 400 })
  return NextResponse.json({ ok: true, ...(out as object) }, { status: 201 })
}
