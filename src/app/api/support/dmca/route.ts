import { NextRequest, NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket } from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"
import { appendTakedownLog } from "@/lib/support/regulated"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/support/dmca — public DMCA takedown intake. Files into the
// SAME Support Desk queue as a category 'dmca' ticket (requester_type
// 'external' — a rights holder usually has no platform account) with the
// §512(c)(3)(A) notice elements in the dmca_details side table.
//
// Per the statute's own logic, a DEFICIENT notice is not rejected and
// not silently dropped: it is filed as workflow 'needs_info' with the
// missing elements recorded, and the acknowledgment asks for them.
// Enforcement (unpublishing) stays with moderation/Trust & Safety — this
// ticket is the case file and the communication record.
// ============================================================================

export async function POST(req: NextRequest) {
  const p = await req.json().catch(() => null)
  if (!p) return NextResponse.json({ ok: false, error: "Invalid body" }, { status: 400 })

  const email = String(p.complainantEmail || "").trim()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ ok: false, error: "A valid complainant email is required so we can acknowledge the notice." }, { status: 400 })
  }

  const urls: string[] = Array.isArray(p.infringingUrls)
    ? p.infringingUrls.map((u: unknown) => String(u).trim()).filter(Boolean)
    : String(p.infringingUrls || "").split(/\n+/).map((s) => s.trim()).filter(Boolean)

  // The six §512(c)(3)(A) elements — completeness is computed, not assumed.
  const missing: string[] = []
  if (!String(p.signature || "").trim()) missing.push("signature")
  if (!String(p.workDescription || "").trim()) missing.push("copyrighted_work_identification")
  if (urls.length === 0) missing.push("infringing_material_identification")
  if (!String(p.complainantName || "").trim()) missing.push("complainant_name")
  if (!String(p.complainantAddress || "").trim()) missing.push("complainant_address")
  if (!String(p.complainantPhone || "").trim()) missing.push("complainant_phone")
  if (p.goodFaith !== true) missing.push("good_faith_statement")
  if (p.perjury !== true) missing.push("perjury_statement")
  const complete = missing.length === 0

  const out = await withPg(async (c) => {
    const tenant = TENANT_ID()
    const workShort = String(p.workDescription || "copyrighted work").trim().slice(0, 60)
    const ticket = await createTicket(c, tenant, {
      requesterType: "external",
      requesterName: String(p.complainantName || "").trim() || null,
      requesterEmail: email,
      requesterPhone: String(p.complainantPhone || "").trim() || null,
      subject: `DMCA notice — ${workShort}`,
      category: "dmca",
      priority: "high",
      channel: "other",
      metadata: { source: "dmca_form" },
    })

    const noticeText = [
      "DMCA takedown notice received via the public form.",
      `Complainant: ${String(p.complainantName || "—").trim()} <${email}>`,
      p.isAgent ? `Acting as agent for: ${String(p.representedOwner || "—").trim()}` : "Filing as the copyright owner.",
      `Copyrighted work: ${String(p.workDescription || "—").trim()}`,
      p.workUrl ? `Work location: ${String(p.workUrl).trim()}` : null,
      `Infringing material: ${urls.length ? urls.join(", ") : "—"}`,
      `Good-faith statement attested: ${p.goodFaith === true ? "yes" : "NO"}`,
      `Accuracy/perjury statement attested: ${p.perjury === true ? "yes" : "NO"}`,
      `Signed: ${String(p.signature || "—").trim()}`,
      complete ? "Notice is elements-complete." : `Notice is DEFICIENT — missing: ${missing.join(", ")}. Workflow: needs_info (request the missing elements; do not act on the notice yet).`,
    ].filter(Boolean).join("\n")

    await appendTicketMessage(c, tenant, ticket, {
      customerId: null,
      channel: "other",
      direction: "inbound",
      status: "received",
      fromAddress: email,
      body: noticeText,
      metadata: { source: "dmca_form" },
    })

    const det = await c.query(
      `INSERT INTO public.dmca_details
         (tenant_id, ticket_id, notice_kind, received_via, complainant_name, complainant_email,
          complainant_address, complainant_phone, complainant_is_agent, represented_owner,
          signature_text, signed_at, copyrighted_work_description, copyrighted_work_url,
          infringing_urls, good_faith_attested, perjury_attested, elements_complete,
          missing_elements, workflow_status, acknowledged_at,
          notice_received_at, authorized_agent_for_owner, rights_owner_name, signature_kind)
       VALUES ($1, $2::uuid, 'takedown', 'form', $3, $4, $5, $6, $7, $8, $9, now(), $10, $11,
               $12::jsonb, $13, $14, $15, $16::jsonb, $17, now(),
               now(), $7, $8, $18)
       RETURNING id::text AS id`,
      [
        tenant, ticket.id,
        String(p.complainantName || "").trim() || null, email,
        String(p.complainantAddress || "").trim() || null,
        String(p.complainantPhone || "").trim() || null,
        p.isAgent === true, String(p.representedOwner || "").trim() || null,
        String(p.signature || "").trim() || null,
        String(p.workDescription || "").trim() || null,
        String(p.workUrl || "").trim() || null,
        JSON.stringify(urls),
        p.goodFaith === true, p.perjury === true, complete,
        JSON.stringify(missing),
        complete ? "under_review" : "needs_info",
        String(p.signature || "").trim() ? "electronic" : null,
      ],
    )

    // The append-only takedown log opens with the receipt itself —
    // every later workflow act appends to the same trail (B2).
    await appendTakedownLog(c, tenant, {
      ticketId: ticket.id,
      dmcaDetailsId: det.rows[0].id,
      action: "notice_received",
      detail: {
        elementsComplete: complete,
        missingElements: missing,
        workflowStatus: complete ? "under_review" : "needs_info",
        receivedVia: "form",
      },
    }).catch((e) => console.error("[dmca] takedown log open failed:", e))

    // The acknowledgment email (the received-confirmation template) —
    // best effort; the filing itself has landed either way.
    const emailed = await notifyTicketReceived(ticket)

    return NextResponse.json({
      ok: true,
      ticketRef: ticket.ticketRef,
      elementsComplete: complete,
      missingElements: missing,
      emailed,
    }, { status: 201 })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}
