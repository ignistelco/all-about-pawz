import { NextRequest, NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { isPawzslyContext } from "@/lib/pawzsly/context"
import {
  insertPawzslyTranscript,
  pawzslyTranscriptContext,
  sanitizePawzslyTranscript,
} from "@/lib/pawzsly/conversation-write"

// GET / POST / DELETE /api/pawzly/conversations/[id] — one saved conversation,
// owner-only. The ownership predicate (tenant + auth_user_id) sits in
// every statement: another user's conversation id answers 404, exactly
// as if it didn't exist. Delete cascades to the messages (FK
// ON DELETE CASCADE) — the user's data, the user's control.
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f-]{36}$/i

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null as any }))
  if (!user?.authUserId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id || "")) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }

  const data = await withPg(async (c) => {
    const s = await c.query(
      `SELECT id, title, context, created_at, updated_at
         FROM pawzly_chat_sessions
        WHERE id = $1 AND tenant_id = $2 AND auth_user_id = $3`,
      [id, TENANT_ID(), user.authUserId],
    )
    if (!s.rowCount) return null
    const m = await c.query(
      `SELECT role, content, urgency, products, payload
         FROM pawzly_chat_messages
        WHERE session_id = $1
        ORDER BY seq ASC`,
      [id],
    )
    return { session: s.rows[0], rows: m.rows }
  }).catch((e) => {
    console.error("[pawzly/conversations] read failed", e)
    return undefined as any
  })

  if (data === undefined) {
    return NextResponse.json({ error: "read_failed" }, { status: 500 })
  }
  if (!data) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }

  const session = data.session
  let triageSessionId: string | null = null
  const messages = (data.rows as any[]).map((row) => {
    const payload = row.payload && typeof row.payload === "object" ? row.payload : {}
    if (typeof payload.triage_session_id === "string") triageSessionId = payload.triage_session_id
    const products = Array.isArray(row.products) && row.products.length ? row.products : undefined
    return {
      role: row.role === "user" ? "user" : "pawzsly",
      content: String(row.content || ""),
      urgency: row.urgency ? String(row.urgency) : undefined,
      products,
      links: Array.isArray(payload.links) && payload.links.length ? payload.links : undefined,
      actions: Array.isArray(payload.actions) && payload.actions.length ? payload.actions : undefined,
      escalate_to_vet: payload.escalate_to_vet === true ? true : undefined,
      disposition: typeof payload.disposition === "number" ? payload.disposition : undefined,
      disposition_pathway: typeof payload.disposition_pathway === "string" ? payload.disposition_pathway : undefined,
    }
  })

  return NextResponse.json({
    signed_in: true,
    conversation: {
      id: String(session.id),
      title: session.title ? String(session.title) : null,
      context: isPawzslyContext(session.context) ? session.context : "shop",
      triage_session_id: triageSessionId,
      created_at: session.created_at ? new Date(session.created_at).toISOString() : null,
      updated_at: session.updated_at ? new Date(session.updated_at).toISOString() : null,
      messages,
    },
  })
}

// POST /api/pawzly/conversations/[id] — append messages to one saved
// conversation, owner-only (same tenant + auth_user_id predicate as
// GET/DELETE: another user's id answers 404). This is the guest→sign-in
// merge's append leg: a guest transcript held in the panel's
// sessionStorage cache is appended to the signed-in user's active
// conversation instead of being lost or forked into a second thread.
// Body: { messages: [{ role: "user" | "pawzsly" | "assistant", content,
// urgency?, products?, links?, actions?, escalate_to_vet? }], context? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null as any }))
  if (!user?.authUserId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id || "")) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 })
  }
  const messages = sanitizePawzslyTranscript(body?.messages)
  if (!messages.length) {
    return NextResponse.json({ error: "messages_required" }, { status: 400 })
  }
  const context = pawzslyTranscriptContext(body?.context)

  const result = await withPg(async (c) => {
    const s = await c.query(
      `SELECT id FROM pawzly_chat_sessions WHERE id = $1 AND tenant_id = $2 AND auth_user_id = $3`,
      [id, TENANT_ID(), user.authUserId],
    )
    if (!s.rowCount) return null
    const appended = await insertPawzslyTranscript(c, id, messages, context)
    await c.query(
      `UPDATE pawzly_chat_sessions SET context = $1, updated_at = now() WHERE id = $2`,
      [context, id],
    )
    return { appended }
  }).catch((e) => {
    console.error("[pawzly/conversations] append failed", e)
    return undefined as any
  })

  if (result === undefined) {
    return NextResponse.json({ error: "append_failed" }, { status: 500 })
  }
  if (!result) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  return NextResponse.json({ ok: true, id, appended: result.appended })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null as any }))
  if (!user?.authUserId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id || "")) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }

  const deleted = await withPg(async (c) => {
    const r = await c.query(
      `DELETE FROM pawzly_chat_sessions WHERE id = $1 AND tenant_id = $2 AND auth_user_id = $3`,
      [id, TENANT_ID(), user.authUserId],
    )
    return (r.rowCount || 0) > 0
  }).catch((e) => {
    console.error("[pawzly/conversations] delete failed", e)
    return null
  })

  if (deleted === null) {
    return NextResponse.json({ error: "delete_failed" }, { status: 500 })
  }
  if (!deleted) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}
