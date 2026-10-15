// ============================================================================
// CSAT — §16 requester completion (support audit B8, requester half).
//
// The tree's design (§2 of the enterprise tree): satisfaction lives ON
// the ticket row — csat_score · csat_comment · csat_requested_at ·
// csat_answered_at. There is no separate survey store, so one rating
// per ticket is structural: the row can hold exactly one score, and
// the submit below only lands while csat_score IS NULL.
//
// Eligibility: the customer's most recent resolved/closed ticket —
// the case that just finished is the one they can judge. The capture
// renders on the customer's support view (the thread) for that ticket;
// once answered, the same read returns the recorded rating and the
// surface shows it back read-only.
//
// Dispatch: §16 names no separate CSAT invitation — the desk's
// resolved/closed thank-you email already lands the customer on
// /customer/support, where this capture renders. The capture IS the
// delivery, so csat_requested_at stamps here, the first time the
// prompt is served to the requester (the desk transition is the
// desk's; changing it is not this surface's to do). §13 also names a
// csat_dispatch job type — running jobs is the §13 surface's build;
// nothing here fakes a job row.
//
// Exposure (§16): every statement below is predicated on tenant +
// the ticket's own requester_customer_id — a rating can only be read
// or written by the customer the ticket belongs to, and the state
// shape carries no internal data of any kind.
// ============================================================================

import { logTicketEvent } from "./tickets"

/** The store's scale — live CHECK support_tickets_csat_score_check:
 *  csat_score IS NULL OR 1–5. The writer validates the same range
 *  before the UPDATE so a bad score is a named 400, not a raw
 *  constraint error; the §17 reporting average consumes 1–5. */
export const CSAT_SCORE_MIN = 1
export const CSAT_SCORE_MAX = 5
/** Surface cap for the optional comment (no schema limit exists). */
export const CSAT_COMMENT_MAX = 1000

export class CsatError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface CsatState {
  state: "none" | "prompt" | "rated"
  ticketId: string | null
  ticketRef: string | null
  subject: string | null
  ticketStatus: string | null
  score: number | null
  comment: string | null
  requestedAt: string | null
  answeredAt: string | null
}

const NONE: CsatState = {
  state: "none", ticketId: null, ticketRef: null, subject: null,
  ticketStatus: null, score: null, comment: null, requestedAt: null, answeredAt: null,
}

const CSAT_COLS = `
  id::text AS id, ticket_ref, subject, status, csat_score, csat_comment,
  csat_requested_at::text AS csat_requested_at,
  csat_answered_at::text AS csat_answered_at`

function toState(r: any): CsatState {
  return {
    state: r.csat_score != null ? "rated" : "prompt",
    ticketId: r.id,
    ticketRef: r.ticket_ref,
    subject: r.subject ?? null,
    ticketStatus: r.status,
    score: r.csat_score ?? null,
    comment: r.csat_comment ?? null,
    requestedAt: r.csat_requested_at ?? null,
    answeredAt: r.csat_answered_at ?? null,
  }
}

/** The customer's most recent finished ticket — the rating subject. */
async function latestTerminalTicket(client: any, tenant: string, customerId: string) {
  const r = await client.query(
    `SELECT ${CSAT_COLS} FROM public.support_tickets
      WHERE tenant_id = $1 AND requester_customer_id = $2::uuid
        AND status IN ('resolved','closed') AND deleted_at IS NULL
      ORDER BY COALESCE(closed_at, resolved_at, updated_at) DESC, created_at DESC
      LIMIT 1`,
    [tenant, customerId],
  )
  return r.rows[0] ?? null
}

/**
 * The requester's CSAT state for their support view. Serving the
 * prompt is the request's delivery (§16 names no other), so the
 * first eligible read stamps csat_requested_at — once, predicated
 * on it still being unrequested and unanswered.
 */
export async function getCsatState(
  client: any, tenant: string, customerId: string,
): Promise<CsatState> {
  const t = await latestTerminalTicket(client, tenant, customerId)
  if (!t) return NONE
  if (t.csat_score == null && !t.csat_requested_at) {
    const stamped = await client.query(
      `UPDATE public.support_tickets SET csat_requested_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid
          AND csat_requested_at IS NULL AND csat_score IS NULL
        RETURNING csat_requested_at::text AS csat_requested_at`,
      [tenant, t.id],
    ).catch(() => null)
    if (stamped?.rows[0]?.csat_requested_at) t.csat_requested_at = stamped.rows[0].csat_requested_at
  }
  return toState(t)
}

/**
 * Record the requester's rating on their own finished ticket.
 * One rating per ticket: the UPDATE only lands while the row is
 * still unrated; a second submit finds no row to land on and is
 * refused with the recorded state.
 */
export async function submitCsat(
  client: any, tenant: string, customerId: string,
  input: { ticketId: string; score: unknown; comment?: unknown; actorLabel?: string | null },
): Promise<CsatState> {
  const score = typeof input.score === "number" ? input.score : Number(input.score)
  if (!Number.isInteger(score) || score < CSAT_SCORE_MIN || score > CSAT_SCORE_MAX) {
    throw new CsatError(400, `Score must be a whole number from ${CSAT_SCORE_MIN} to ${CSAT_SCORE_MAX}`)
  }
  let comment: string | null = null
  if (input.comment != null && String(input.comment).trim()) {
    comment = String(input.comment).trim()
    if (comment.length > CSAT_COMMENT_MAX) {
      throw new CsatError(400, `Comment is too long (${CSAT_COMMENT_MAX} characters max)`)
    }
  }
  const upd = await client.query(
    `UPDATE public.support_tickets
        SET csat_score = $3, csat_comment = $4, csat_answered_at = now(),
            csat_requested_at = COALESCE(csat_requested_at, now()),
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND requester_customer_id = $5::uuid
        AND status IN ('resolved','closed') AND csat_score IS NULL AND deleted_at IS NULL
      RETURNING ${CSAT_COLS}`,
    [tenant, input.ticketId, score, comment, customerId],
  )
  if (upd.rows.length === 0) {
    // Nothing landed — say why, from the requester's own row only.
    const cur = await client.query(
      `SELECT ${CSAT_COLS} FROM public.support_tickets
        WHERE tenant_id = $1 AND id = $2::uuid AND requester_customer_id = $3::uuid
          AND deleted_at IS NULL LIMIT 1`,
      [tenant, input.ticketId, customerId],
    )
    if (cur.rows.length === 0) throw new CsatError(404, "Ticket not found")
    if (cur.rows[0].csat_score != null) throw new CsatError(409, "This ticket already has your rating")
    throw new CsatError(409, "Only a resolved or closed ticket can be rated")
  }
  const row = upd.rows[0]
  // The append-only trail records the rating (§4 names the
  // csat_received event) — fail-soft, like every spine event write:
  // the rating itself has already landed.
  await logTicketEvent(client, tenant, row.id, {
    type: "csat_received",
    actorLabel: input.actorLabel ?? null,
    detail: { score },
  }).catch(() => {})
  return toState(row)
}
