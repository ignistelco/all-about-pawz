import { NextRequest, NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import {
  insertPawzslyTranscript,
  pawzslyTranscriptContext,
  sanitizePawzslyTranscript,
} from "@/lib/pawzsly/conversation-write"

// GET /api/pawzly/conversations — the signed-in user's saved Pawzsly
// conversations (the Memory page's list). Owner-scoped at the query
// level: tenant + auth_user_id predicates on every statement — a user
// only ever sees their own memory. Guests get 401, never data.
export const dynamic = "force-dynamic"

export async function GET() {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null as any }))
  if (!user?.authUserId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const conversations = await withPg(async (c) => {
    const r = await c.query(
      `SELECT s.id, s.title, s.context, s.created_at, s.updated_at,
              (SELECT count(*)::int FROM pawzly_chat_messages m WHERE m.session_id = s.id) AS message_count,
              (SELECT array_agg(ctx ORDER BY first_seq)
                 FROM (SELECT m2.context AS ctx, min(m2.seq) AS first_seq
                         FROM pawzly_chat_messages m2
                        WHERE m2.session_id = s.id AND m2.context IS NOT NULL
                        GROUP BY m2.context) d) AS contexts
         FROM pawzly_chat_sessions s
        WHERE s.tenant_id = $1 AND s.auth_user_id = $2
        ORDER BY s.updated_at DESC
        LIMIT 100`,
      [TENANT_ID(), user.authUserId],
    )
    return r.rows.map((row: any) => ({
      id: String(row.id),
      title: row.title ? String(row.title) : null,
      context: row.context ? String(row.context) : null,
      contexts: Array.isArray(row.contexts) ? row.contexts.map(String) : [],
      message_count: Number(row.message_count || 0),
      created_at: row.created_at ? new Date(row.created_at).toISOString() : null,
      updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    }))
  }).catch((e) => {
    console.error("[pawzly/conversations] list failed", e)
    return null
  })

  if (!conversations) {
    return NextResponse.json({ error: "list_failed" }, { status: 500 })
  }
  return NextResponse.json({ signed_in: true, conversations })
}

// POST /api/pawzly/conversations — create a saved conversation from a
// client-held transcript. This is the guest→sign-in merge's create leg:
// a guest's panel conversation lives only in that tab's sessionStorage
// (guests are never persisted by the chat route), so the moment the
// visitor signs in, the panel posts the transcript here and it becomes
// a real server conversation owned by the signed-in user. Signed-in
// only (guests get 401 — there is no account to own the record), and
// the row is stamped with the caller's own tenant + auth_user_id,
// exactly like the chat route's persist step.
export async function POST(req: NextRequest) {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null as any }))
  if (!user?.authUserId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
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
  const firstUser = messages.find((m) => m.role === "user")
  const title =
    typeof body?.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, 80)
      : firstUser
        ? firstUser.content.slice(0, 80)
        : "Pawzsly conversation"

  const created = await withPg(async (c) => {
    const s = await c.query(
      `INSERT INTO pawzly_chat_sessions (tenant_id, auth_user_id, email, title, context) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [TENANT_ID(), user.authUserId, user.email || null, title, context],
    )
    const sid = String(s.rows[0].id)
    const appended = await insertPawzslyTranscript(c, sid, messages, context)
    return { id: sid, appended }
  }).catch((e) => {
    console.error("[pawzly/conversations] create failed", e)
    return null
  })

  if (!created) {
    return NextResponse.json({ error: "create_failed" }, { status: 500 })
  }
  return NextResponse.json({ signed_in: true, id: created.id, appended: created.appended })
}
