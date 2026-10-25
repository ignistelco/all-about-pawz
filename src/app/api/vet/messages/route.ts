import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { resolveTelemedContext } from "@/lib/telemed/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/vet/messages — the VET's face of customer <-> vet messaging
// (decision sweep 2026-10-25, item 6). Same store the customer writes
// from /api/customer/vet-messages: public.vet_message_threads /
// public.vet_messages (schema 20261191). What the customer sends there
// is what this inbox shows; replies written here land in the customer's
// Messages page.
//
//   GET            → my threads (with the customer's name);
//                    ?thread=<id> adds that thread's messages.
//   POST { threadId, body } → reply on one of MY threads.
//
// Identity: session -> auth user -> clinical.veterinarians row
// (user_id). A vet sees only threads where they are the vet — the
// predicate is in every query, never filtered in memory.
// ============================================================================

async function sessionVet() {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  const user = payload ? sessionFromPayload(payload) : null
  if (!user?.authUserId) return null
  // ONE shared definition of "who is the signed-in vet" — the telemed
  // context resolver every vet surface uses (workspace AGENTS.md: one
  // definition per gate). This route adds only the eligibility rule the
  // customer side also applies: the roster row must be active.
  const ctx = await resolveTelemedContext(user).catch(() => null)
  const vet: any = ctx?.veterinarian ?? null
  if (!vet || vet.status !== "active") return null
  return { vetId: String(vet.id), displayName: (vet.display_name as string | null) ?? null }
}

export async function GET(req: NextRequest) {
  const who = await sessionVet()
  if (!who) return NextResponse.json({ error: "Sign in as a veterinarian required." }, { status: 401 })
  const threadId = req.nextUrl.searchParams.get("thread") || ""
  const out = await withPg(async (c) => {
    const threads = await c.query(
      `SELECT t.id, t.customer_id, t.subject, t.status, t.last_message_at, t.created_at,
              TRIM(COALESCE(cust.preferred_name, cust.first_name, '') || ' ' || COALESCE(cust.last_name, '')) AS customer_name,
              cust.email AS customer_email
         FROM public.vet_message_threads t
         JOIN public.crm_customers cust ON cust.id = t.customer_id
        WHERE t.tenant_id = $1 AND t.vet_id = $2::uuid
        ORDER BY t.last_message_at DESC NULLS LAST, t.created_at DESC
        LIMIT 100`,
      [TENANT_ID(), who.vetId],
    )
    let messages: any[] = []
    if (threadId) {
      const own = await c.query(
        `SELECT id FROM public.vet_message_threads
          WHERE id = $1::uuid AND tenant_id = $2 AND vet_id = $3::uuid LIMIT 1`,
        [threadId, TENANT_ID(), who.vetId],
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
    return { threads: threads.rows, messages }
  })
  if (!out) return NextResponse.json({ error: "Messages are unavailable right now." }, { status: 500 })
  return NextResponse.json(out)
}

export async function POST(req: NextRequest) {
  const who = await sessionVet()
  if (!who) return NextResponse.json({ error: "Sign in as a veterinarian required." }, { status: 401 })
  const body = await req.json().catch(() => ({}))
  const text = typeof body?.body === "string" ? body.body.trim().slice(0, 4000) : ""
  if (!text) return NextResponse.json({ error: "Write a message first." }, { status: 400 })
  const threadId = typeof body?.threadId === "string" ? body.threadId : ""
  if (!threadId) return NextResponse.json({ error: "Pick a conversation to reply to." }, { status: 400 })
  const tenant = TENANT_ID()

  const out = await withPg(async (c) => {
    const own = await c.query(
      `SELECT id FROM public.vet_message_threads
        WHERE id = $1::uuid AND tenant_id = $2 AND vet_id = $3::uuid LIMIT 1`,
      [threadId, tenant, who.vetId],
    )
    if (!own.rows[0]) return { notFound: true as const }
    const msg = await c.query(
      `INSERT INTO public.vet_messages (tenant_id, thread_id, sender_type, sender_id, body)
       VALUES ($1, $2::uuid, 'vet', $3::uuid, $4)
       RETURNING id, sender_type, body, created_at`,
      [tenant, threadId, who.vetId, text],
    )
    await c.query(
      `UPDATE public.vet_message_threads SET last_message_at = now(), updated_at = now() WHERE id = $1::uuid`,
      [threadId],
    )
    return { threadId, message: msg.rows[0] }
  })

  if (!out) return NextResponse.json({ error: "Messages are unavailable right now." }, { status: 500 })
  if ((out as any)?.notFound) return NextResponse.json({ error: "That conversation isn't in your inbox." }, { status: 404 })
  return NextResponse.json({ ok: true, ...(out as object) }, { status: 201 })
}
