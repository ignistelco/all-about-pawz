// ---------------------------------------------------------------------------
// Shared write helpers for the Pawzsly Memory store — used by the
// guest→sign-in merge endpoints (POST /api/pawzly/conversations and
// POST /api/pawzly/conversations/[id]).
//
// A transcript the panel held only in its sessionStorage cache (a guest
// conversation) is written into pawzly_chat_sessions /
// pawzly_chat_messages in EXACTLY the shape /api/pawzly/chat's persist
// step writes: user rows carry (session_id, role, content, context);
// assistant rows additionally carry urgency, products, and the payload
// of re-render extras (links, context actions, vet escalation) — so a
// merged conversation reads back through the conversations GET routes
// indistinguishably from one the chat route saved live.
// ---------------------------------------------------------------------------

import { isPawzslyContext, type PawzslyContext } from "@/lib/pawzsly/context"

export interface PawzslyTranscriptMessage {
  role: "user" | "assistant"
  content: string
  urgency?: string
  products?: unknown[]
  links?: unknown[]
  actions?: unknown[]
  escalate_to_vet?: boolean
}

const MAX_MESSAGES = 60
const MAX_CONTENT = 4000

/** Validate + normalize an untrusted transcript payload. Unknown roles,
 *  empty bodies and oversized content are dropped/sliced, never trusted. */
export function sanitizePawzslyTranscript(raw: unknown): PawzslyTranscriptMessage[] {
  if (!Array.isArray(raw)) return []
  const out: PawzslyTranscriptMessage[] = []
  for (const item of raw.slice(0, MAX_MESSAGES)) {
    if (!item || typeof item !== "object") continue
    const m = item as Record<string, unknown>
    const content = typeof m.content === "string" ? m.content.trim().slice(0, MAX_CONTENT) : ""
    if (!content) continue
    const msg: PawzslyTranscriptMessage = {
      role: m.role === "user" ? "user" : "assistant",
      content,
    }
    if (typeof m.urgency === "string" && m.urgency) msg.urgency = m.urgency.slice(0, 32)
    if (Array.isArray(m.products) && m.products.length) msg.products = m.products
    if (Array.isArray(m.links) && m.links.length) msg.links = m.links
    if (Array.isArray(m.actions) && m.actions.length) msg.actions = m.actions
    if (m.escalate_to_vet === true) msg.escalate_to_vet = true
    out.push(msg)
  }
  return out
}

export function pawzslyTranscriptContext(raw: unknown): PawzslyContext {
  return isPawzslyContext(raw) ? raw : "shop"
}

type PgQueryable = {
  query: (sql: string, params?: any[]) => Promise<any>
}

/** Insert a sanitized transcript into an existing session, in order.
 *  Returns how many rows were written. */
export async function insertPawzslyTranscript(
  client: PgQueryable,
  sessionId: string,
  messages: PawzslyTranscriptMessage[],
  context: PawzslyContext,
): Promise<number> {
  let written = 0
  for (const m of messages) {
    if (m.role === "user") {
      await client.query(
        `INSERT INTO pawzly_chat_messages (session_id, role, content, context) VALUES ($1,'user',$2,$3)`,
        [sessionId, m.content, context],
      )
    } else {
      const payload: Record<string, unknown> = {}
      if (m.links) payload.links = m.links
      if (m.actions) payload.actions = m.actions
      if (m.escalate_to_vet) payload.escalate_to_vet = true
      await client.query(
        `INSERT INTO pawzly_chat_messages (session_id, role, content, urgency, products, context, payload) VALUES ($1,'assistant',$2,$3,$4,$5,$6)`,
        [
          sessionId,
          m.content,
          m.urgency || "INFO",
          m.products ? JSON.stringify(m.products) : null,
          context,
          Object.keys(payload).length ? JSON.stringify(payload) : null,
        ],
      )
    }
    written++
  }
  return written
}
