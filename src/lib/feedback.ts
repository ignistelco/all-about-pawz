import "server-only"
import { pgQueryStrict } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { withPg } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket } from "@/lib/support/tickets"

// ============================================================================
// THE FEEDBACK PATTERN — store + desk filing.
//
// The platform had NO feedback path at all: no store, no endpoint, no
// surface. The pattern established here:
//
//   1. public.feedback_submissions (migration 20261079) is the store
//      of record — tenant-scoped, one row per submission.
//   2. Every submission ALSO files into the Support Desk as a ticket
//      under its own category ('feedback'), with the note as the
//      thread's first message — so operators work feedback in the
//      queue they already run, not a new silo. The store row carries
//      the ticket id; the ticket's metadata carries the store row id.
//   3. The submitter's receipt rides the alerts pattern
//      (src/lib/notify.ts) from the route — this module never sends.
//
// The desk leg is fail-soft BY CONTRACT (the desk's own intake rule):
// if ticket filing fails, the store row still stands and
// support_ticket_id stays null — a lost filing, never a lost note.
// ============================================================================

export interface FeedbackInput {
  name?: string | null
  /** Optional since the Leave Feedback page (2026-10-21): a note with
   *  no reply address is still stored and filed; it just gets no
   *  receipt and its desk ticket carries no requester email. */
  email?: string | null
  topic: string
  rating?: number | null
  message: string
  source?: string
  pagePath?: string | null
}

export interface FeedbackResult {
  id: string
  ticketId: string | null
  ticketRef: string | null
}

const TOPIC_LABEL: Record<string, string> = {
  general: "General feedback",
  website: "Website",
  booking: "Booking",
  shop: "Shop",
  grooming: "Grooming visit",
  learning: "Learning Center",
  suggestion: "Suggestion",
  problem: "Something's wrong",
}

export function feedbackTopicLabel(topic: string): string {
  return TOPIC_LABEL[topic] || "General feedback"
}

/** A pg-client-shaped runner for the desk leg. Defaults to the app's
 *  withPg pool; injectable so the pattern can be exercised end-to-end
 *  in a proof harness without a live pooler. */
export type DeskRunner = <T>(fn: (client: any) => Promise<T>) => Promise<T | null>

export async function submitFeedback(
  input: FeedbackInput,
  runDesk: DeskRunner = withPg as DeskRunner,
): Promise<FeedbackResult> {
  const tenantId = ADMIN_TENANT_ID()
  const topic = TOPIC_LABEL[input.topic] ? input.topic : "general"

  const rows = await pgQueryStrict<{ id: string }>(
    `insert into public.feedback_submissions
       (tenant_id, name, email, topic, rating, message, source, page_path)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning id`,
    [
      tenantId,
      input.name?.trim() || null,
      input.email?.trim().toLowerCase() || null,
      topic,
      input.rating ?? null,
      input.message.trim(),
      (input.source || "site").slice(0, 80),
      input.pagePath || null,
    ],
  )
  const id = rows[0].id

  let ticketId: string | null = null
  let ticketRef: string | null = null
  try {
    const filed = await runDesk(async (client) => {
      const ticket = await createTicket(client, tenantId, {
        requesterType: "external",
        requesterName: input.name?.trim() || null,
        requesterEmail: input.email?.trim().toLowerCase() || null,
        subject: `Feedback — ${feedbackTopicLabel(topic)}`,
        category: "feedback",
        priority: "low",
        // crm_conversations.channel vocabulary has no 'web' — the
        // desk's web intakes ride 'chat' (its default).
        channel: "chat",
        metadata: { feedbackId: id, topic, rating: input.rating ?? null, source: input.source || "site" },
      })
      await appendTicketMessage(client, tenantId, ticket, {
        // crm_messages.channel carries the precise 'web_form' value.
        channel: "web_form",
        direction: "inbound",
        status: "received",
        body: input.message.trim(),
        fromAddress: input.email?.trim().toLowerCase() || null,
      })
      return ticket
    })
    if (filed) {
      ticketId = filed.id
      ticketRef = filed.ticketRef
      await pgQueryStrict(
        `update public.feedback_submissions set support_ticket_id = $2 where id = $1`,
        [id, ticketId],
      ).catch(() => {})
    }
  } catch (e) {
    console.error("[feedback] desk filing failed (store row stands):", (e as Error).message)
  }

  return { id, ticketId, ticketRef }
}
