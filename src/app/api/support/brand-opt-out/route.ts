import { NextRequest, NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket } from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/support/brand-opt-out — public brand opt-out claim intake
// (Sunny's ruling, 2026-10-14: a rights-holder mechanism on the DMCA-page
// pattern — file claim → admin verifies → block applies). A brand owner
// (or their authorized agent) asks that their products not be sold on the
// platform, at one of two strengths THEY choose:
//   by_approval — nothing of theirs sells without the brand's approval
//   ever        — hard opt-out: never sold on the platform
// A verified opt-out sits ABOVE seller_brand_authorizations: a seller's
// approved authorization cannot override the brand's own opt-out.
//
// The claim files into the SAME Support Desk queue as every other ticket
// (category 'legal', requester_type 'external' — a rights holder usually
// has no platform account), identified as a brand opt-out claim in the
// subject and in ticket metadata (source 'brand_opt_out_form', topic
// 'brand_opt_out', the chosen strength). The full claim rides the first
// ticket message, including which elements are missing: like the DMCA
// intake, a deficient claim is FILED, not dropped, and the acknowledgment
// names what's missing.
//
// ⭐ NO BLOCK IS APPLIED BY THIS ROUTE. The opt-out record store does not
// exist yet (all-schema census, 2026-10-14 — Sunny's schema call), so
// there is no applied state to write: verification is a human desk step,
// and enforcement lands at the seller brand gate the day the store
// exists. The public page states this plainly: claims are verified by
// the platform team before any block applies.
// ============================================================================

const STRENGTHS = ["by_approval", "ever"] as const
type Strength = (typeof STRENGTHS)[number]

const strengthLabel = (s: Strength) =>
  s === "ever"
    ? "Never sell (hard opt-out)"
    : "By approval only (nothing sells without the brand's approval)"

export async function POST(req: NextRequest) {
  const p = await req.json().catch(() => null)
  if (!p) return NextResponse.json({ ok: false, error: "Invalid body" }, { status: 400 })

  const email = String(p.claimantEmail || "").trim()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ ok: false, error: "A valid contact email is required so we can acknowledge the claim and reach you during verification." }, { status: 400 })
  }

  const brandName = String(p.brandName || "").trim()
  const strength = STRENGTHS.includes(p.strength) ? (p.strength as Strength) : null

  const productLines: string[] = Array.isArray(p.productLines)
    ? p.productLines.map((u: unknown) => String(u).trim()).filter(Boolean)
    : String(p.productLines || "").split(/\n+/).map((s) => s.trim()).filter(Boolean)

  // Completeness is computed, not assumed — the same discipline as the
  // DMCA intake. A deficient claim still files; verification asks for the
  // missing elements on the case.
  const missing: string[] = []
  if (!brandName) missing.push("brand_name")
  if (!strength) missing.push("strength_choice")
  if (!String(p.claimantName || "").trim()) missing.push("claimant_name")
  if (p.isAgent === true && !String(p.representedBrand || "").trim()) missing.push("represented_brand_owner")
  if (p.authorityAttested !== true) missing.push("authority_statement")
  if (p.accuracyAttested !== true) missing.push("accuracy_statement")
  if (!String(p.signature || "").trim()) missing.push("signature")
  const complete = missing.length === 0

  const out = await withPg(async (c) => {
    const tenant = TENANT_ID()
    const ticket = await createTicket(c, tenant, {
      requesterType: "external",
      requesterName: String(p.claimantName || "").trim() || null,
      requesterEmail: email,
      subject: `Brand opt-out claim — ${brandName || "brand not named"}${strength ? ` (${strengthLabel(strength)})` : ""}`,
      category: "legal",
      priority: "high",
      channel: "other",
      metadata: {
        source: "brand_opt_out_form",
        topic: "brand_opt_out",
        strength,
        brand_name: brandName || null,
        elements_complete: complete,
        missing_elements: missing,
      },
    })

    const claimText = [
      "Brand opt-out claim received via the public form (/brand-opt-out).",
      `Brand: ${brandName || "—"}`,
      `Strength requested: ${strength ? strengthLabel(strength) : "NOT CHOSEN — ask the claimant"}`,
      `Claimant: ${String(p.claimantName || "—").trim()} <${email}>`,
      p.claimantPhone ? `Phone: ${String(p.claimantPhone).trim()}` : null,
      p.company ? `Company: ${String(p.company).trim()}` : null,
      p.isAgent
        ? `Filing as authorized agent for: ${String(p.representedBrand || "—").trim()}`
        : "Filing as the brand owner.",
      p.trademarkRegistration
        ? `Trademark registration (as provided): ${String(p.trademarkRegistration).trim()}`
        : "Trademark registration: not provided.",
      productLines.length
        ? `Products/listings identified by the claimant: ${productLines.join(", ")}`
        : "Products/listings identified by the claimant: none specified — the claim covers the brand as a whole.",
      p.details ? `Details: ${String(p.details).trim()}` : null,
      `Authority statement attested: ${p.authorityAttested === true ? "yes" : "NO"}`,
      `Accuracy statement attested: ${p.accuracyAttested === true ? "yes" : "NO"}`,
      `Signed: ${String(p.signature || "—").trim()}`,
      complete
        ? "Claim is elements-complete. Next step: verify the claimant's authority over the brand, then record the opt-out decision."
        : `Claim is DEFICIENT — missing: ${missing.join(", ")}. Ask for the missing elements on this case; do not treat the claim as verified.`,
      "No block applies until the claim is verified. A verified opt-out outranks every seller brand authorization for this brand.",
    ].filter(Boolean).join("\n")

    await appendTicketMessage(c, tenant, ticket, {
      customerId: null,
      channel: "other",
      direction: "inbound",
      status: "received",
      fromAddress: email,
      body: claimText,
      metadata: { source: "brand_opt_out_form", topic: "brand_opt_out" },
    })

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
