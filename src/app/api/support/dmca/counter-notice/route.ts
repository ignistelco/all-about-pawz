import { NextRequest, NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { appendTicketMessage, getTicketById, logTicketEvent } from "@/lib/support/tickets"
import { fileCounterNotice, RegulatedError } from "@/lib/support/regulated"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/support/dmca/counter-notice — public DMCA counter-notice
// intake (§512(g)(3)). The uploader whose material was taken down files
// against the takedown's support ticket (identified by its SUP ref,
// which the uploader notification carried). The counter notice is
// recorded on dmca_counter_notices linked to the original notice, its
// §512(g)(3) elements are computed (a deficient filing is recorded
// with its missing elements, never silently dropped — the same rule
// the takedown intake applies), the case moves to
// counter_notice_window, and the filing lands on the append-only
// takedown log + the ticket's own thread and event history.
//
// A counter notice is only receivable once a takedown has been
// actioned — before that there is nothing to counter. Restoration is
// a separate desk act governed by the §512(g) window the desk stamps
// when it forwards the counter notice to the complainant.
// ============================================================================

const RECEIVABLE = ["actioned_takedown", "uploader_notified", "counter_notice_window"]

export async function POST(req: NextRequest) {
  const p = await req.json().catch(() => null)
  if (!p) return NextResponse.json({ ok: false, error: "Invalid body" }, { status: 400 })

  const ticketRef = String(p.ticketRef || "").trim()
  if (!ticketRef) {
    return NextResponse.json({ ok: false, error: "The ticket reference from your takedown notification (e.g. SUP-0042) is required." }, { status: 400 })
  }
  const email = String(p.submitterEmail || "").trim()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ ok: false, error: "A valid submitter email is required so we can acknowledge the counter notice." }, { status: 400 })
  }

  try {
    const out = await withPg(async (c) => {
      const tenant = TENANT_ID()
      const found = await c.query(
        `SELECT id::text AS id FROM public.support_tickets
          WHERE tenant_id = $1 AND ticket_ref = $2 AND category = 'dmca' LIMIT 1`,
        [tenant, ticketRef],
      )
      const ticketId = found.rows[0]?.id as string | undefined
      if (!ticketId) {
        return NextResponse.json({ ok: false, error: "No DMCA case with that reference was found." }, { status: 404 })
      }
      const ticket = await getTicketById(c, tenant, ticketId)
      if (!ticket) {
        return NextResponse.json({ ok: false, error: "No DMCA case with that reference was found." }, { status: 404 })
      }
      const det = await c.query(
        `SELECT * FROM public.dmca_details WHERE tenant_id = $1::uuid AND ticket_id = $2::uuid LIMIT 1`,
        [tenant, ticket.id],
      )
      const details = det.rows[0]
      if (!details) {
        return NextResponse.json({ ok: false, error: "That case has no DMCA notice record." }, { status: 404 })
      }
      if (!RECEIVABLE.includes(details.workflow_status)) {
        return NextResponse.json({
          ok: false,
          error: `This case is '${details.workflow_status}' — a counter notice can only be filed after a takedown has been actioned and the uploader notified.`,
        }, { status: 409 })
      }

      const input = {
        submitterName: p.submitterName,
        submitterEmail: email,
        submitterAddress: p.submitterAddress,
        submitterPhone: p.submitterPhone,
        signature: p.signature,
        priorLocation: p.priorLocation,
        jurisdictionConsent: p.jurisdictionConsent === true,
        perjury: p.perjury === true,
      }
      const { row, missing, complete } = await fileCounterNotice(c, tenant, ticket, details, input)

      const noticeText = [
        "DMCA counter notice received via the public form.",
        `Submitter: ${String(p.submitterName || "—").trim()} <${email}>`,
        `Material was located at: ${String(p.priorLocation || "—").trim()}`,
        `Consent to jurisdiction attested: ${input.jurisdictionConsent ? "yes" : "NO"}`,
        `Perjury statement (removal by mistake or misidentification) attested: ${input.perjury ? "yes" : "NO"}`,
        `Signed: ${String(p.signature || "—").trim()}`,
        complete
          ? "Counter notice is elements-complete. The §512(g) restore window runs from when the desk forwards it to the complainant."
          : `Counter notice is DEFICIENT — missing: ${missing.join(", ")}. Recorded on the case; the desk will request the missing elements.`,
      ].join("\n")

      await appendTicketMessage(c, tenant, ticket, {
        customerId: null,
        channel: "other",
        direction: "inbound",
        status: "received",
        fromAddress: email,
        body: noticeText,
        metadata: { source: "dmca_counter_notice_form", counterNoticeId: row.id },
      })
      await logTicketEvent(c, tenant, ticket.id, {
        type: "dmca_updated",
        actorLabel: String(p.submitterName || "").trim() || email,
        detail: { counterNoticeId: row.id, elementsComplete: complete, missingElements: missing, workflow: "counter_notice_window" },
      }).catch(() => {})

      return NextResponse.json({
        ok: true,
        ticketRef: ticket.ticketRef,
        counterNoticeId: row.id,
        elementsComplete: complete,
        missingElements: missing,
      }, { status: 201 })
    })
    return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
  } catch (e) {
    if (e instanceof RegulatedError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: e.status })
    }
    throw e
  }
}
