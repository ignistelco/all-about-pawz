import { NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"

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
