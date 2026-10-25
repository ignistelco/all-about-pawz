import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/vet-messages — the customer's side of vet messaging
// (decision sweep 2026-10-25, item 6: Messages stops being sellers-only;
// a customer gets a working thread with THEIR vet).
//
// The store is public.vet_message_threads / public.vet_messages (schema
// 20261191), the same shape as the seller pair; /api/vet/messages is the
// vet's face of the same rows, so what is sent here is what the vet's
// inbox shows, and the vet's replies land here.
//
//   GET            → { vets, threads } — vets = the vets this customer
//                    has a care relationship with (a consult that was
//                    not cancelled, or an active VCPR — the clinical
//                    layer keys both on crm_customers.id, which is
//                    what consultation_sessions.client_id is);
//                    threads = my threads with vet display names.
//                    ?thread=<id> adds that thread's messages.
//   POST { vetId | threadId, subject?, body }
//                  → starts a thread with one of MY vets or replies on
//                    one of MY threads. A vet outside the care
//                    relationship cannot be cold-messaged from here.
//
// The sender is the SESSION's CRM customer — never a client-sent id.
// ============================================================================

async function sessionCustomer() {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  const email = payload?.email?.toLowerCase()
  if (!email) return null
  const crm = await getCustomerByEmail(email).catch(() => null)
  return crm ? { email, customerId: String(crm.id) } : null
}

const MY_VETS_SQL = `
  SELECT v.id::text AS id, v.display_name AS name, v.photo_url AS photo_url
    FROM clinical.veterinarians v
   WHERE v.status = 'active'
     AND v.id IN (
           SELECT vet_id FROM clinical.consultation_sessions
            WHERE client_id = $1::uuid AND status <> 'cancelled'
           UNION
           SELECT vet_id FROM clinical.virtual_vcprs
            WHERE client_id = $1::uuid AND is_active = true
         )
   ORDER BY v.display_name`

export async function GET(req: NextRequest) {
  const who = await sessionCustomer()
  if (!who) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const threadId = req.nextUrl.searchParams.get("thread") || ""
  const out = await withPg(async (c) => {
    const vets = await c.query(MY_VETS_SQL, [who.customerId])
    const threads = await c.query(
      `SELECT t.id, t.vet_id, t.subject, t.status, t.last_message_at, t.created_at,
              v.display_name AS vet_name
         FROM public.vet_message_threads t
         JOIN clinical.veterinarians v ON v.id = t.vet_id
        WHERE t.tenant_id = $1 AND t.customer_id = $2::uuid
        ORDER BY t.last_message_at DESC NULLS LAST, t.created_at DESC
        LIMIT 100`,
      [TENANT_ID(), who.customerId],
    )
    let messages: any[] = []
    if (threadId) {
      const own = await c.query(
        `SELECT id FROM public.vet_message_threads
          WHERE id = $1::uuid AND tenant_id = $2 AND customer_id = $3::uuid LIMIT 1`,
        [threadId, TENANT_ID(), who.customerId],
      )
      if (own.rows[0]) {
        const res = await c.query(
          `SELECT id, sender_type, body, created_at FROM public.vet_messages
            WHERE tenant_id = $1 AND thread_id = $2::uuid
            ORDER BY created_at ASC LIMIT 200`,
          [TENANT_ID(), threadId],
        )
        messages = res.rows
      }
    }
    return { vets: vets.rows, threads: threads.rows, messages }
  })
  if (!out) return NextResponse.json({ error: "Messages are unavailable right now." }, { status: 500 })
  return NextResponse.json(out)
}

export async function POST(req: NextRequest) {
  const who = await sessionCustomer()
  if (!who) {
    return NextResponse.json(
      { error: "Sign in to message your vet — your note will be waiting here when you do." },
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
        `SELECT id FROM public.vet_message_threads
          WHERE id = $1::uuid AND tenant_id = $2 AND customer_id = $3::uuid LIMIT 1`,
        [threadId, tenant, who.customerId],
      )
      if (!own.rows[0]) return { notFound: true as const }
    } else {
      const vetId = typeof body?.vetId === "string" ? body.vetId : ""
      if (!vetId) return { badVet: true as const }
      // The vet must be one of MY vets (consult / VCPR relationship).
      const mine = await c.query(MY_VETS_SQL, [who.customerId])
      const vet = (mine.rows as any[]).find((v) => String(v.id) === vetId)
      if (!vet) return { badVet: true as const }
      const existing = await c.query(
        `SELECT id FROM public.vet_message_threads
          WHERE tenant_id = $1 AND vet_id = $2::uuid AND customer_id = $3::uuid
            AND status = 'open'
          ORDER BY created_at DESC LIMIT 1`,
        [tenant, vetId, who.customerId],
      )
      if (existing.rows[0]) {
        threadId = String(existing.rows[0].id)
      } else {
        const subject =
          typeof body?.subject === "string" && body.subject.trim()
            ? body.subject.trim().slice(0, 200)
            : `Message for ${vet.name || "your vet"}`
        const ins = await c.query(
          `INSERT INTO public.vet_message_threads
             (tenant_id, vet_id, customer_id, subject, status, last_message_at)
           VALUES ($1, $2::uuid, $3::uuid, $4, 'open', now())
           RETURNING id`,
          [tenant, vetId, who.customerId, subject],
        )
        threadId = String(ins.rows[0].id)
      }
    }
    const msg = await c.query(
      `INSERT INTO public.vet_messages (tenant_id, thread_id, sender_type, sender_id, body)
       VALUES ($1, $2::uuid, 'customer', $3::uuid, $4)
       RETURNING id, sender_type, body, created_at`,
      [tenant, threadId, who.customerId, text],
    )
    await c.query(
      `UPDATE public.vet_message_threads SET last_message_at = now(), updated_at = now() WHERE id = $1::uuid`,
      [threadId],
    )
    return { threadId, message: msg.rows[0] }
  })

  if (!out) return NextResponse.json({ error: "Messages are unavailable right now." }, { status: 500 })
  if ((out as any)?.notFound) return NextResponse.json({ error: "That conversation isn't on your account." }, { status: 404 })
  if ((out as any)?.badVet) return NextResponse.json({ error: "You can message a vet who has cared for your pets — book a consult first and they will appear here." }, { status: 400 })
  return NextResponse.json({ ok: true, ...(out as object) }, { status: 201 })
}
