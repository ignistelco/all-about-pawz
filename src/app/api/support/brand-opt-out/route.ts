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
// ⭐ THE CLAIM IS ALSO RECORDED (B4 completion, 2026-10-14): the opt-out
// store public.brand_opt_outs is LIVE (migration 20261060; Sunny approved
// the proposal and the parent applied the DDL). When the claimed brand
// resolves unambiguously against the registry AND the claim carries the
// elements the record requires (the strength choice + the claimant's
// name), this route inserts the brand_opt_outs row in 'filed' state in
// the same flow and links both ways: the row's claim_ticket_ref is the
// desk case's ref, and the ticket's metadata carries the claim id. When
// the brand does NOT resolve (unknown name, or a duplicate-name ambiguity)
// — or a required element is missing — the desk ticket still files alone
// (a human matches/records it during verification); no row is ever forced
// against the record's NOT NULL brand FK, and no brand row is invented.
// FILING APPLIES NO BLOCK: the claim is decided at the registry queue
// (/api/admin/brand-registry/opt-outs — verify → apply), and an applied
// opt-out is enforced at the seller brand gate, above every seller
// authorization. The public page states this plainly.
// ============================================================================

const STRENGTHS = ["by_approval", "ever"] as const
type Strength = (typeof STRENGTHS)[number]

const strengthLabel = (s: Strength) =>
  s === "ever"
    ? "Never sell (hard opt-out)"
    : "By approval only (nothing sells without the brand's approval)"

/** Same slug derivation the registry's brand_before trigger applies. */
const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")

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

    // Record the claim in the opt-out store when it can be recorded
    // honestly: the brand resolves to exactly ONE registry row (exact
    // name or slug match — duplicate registry names make a name claim
    // ambiguous, and ambiguity is resolved by a human, not a guess) and
    // the record's required elements are present (strength + claimant
    // name; the email was validated before filing). Otherwise the desk
    // case above is the claim's only record, and verification completes
    // the matching by hand.
    let claimId: string | null = null
    let brandResolved = false
    if (brandName) {
      const { rows: matches } = await c.query(
        `SELECT id::text AS id FROM public.brands
          WHERE tenant_id = $1
            AND (lower(name) = lower($2) OR slug = $3)`,
        [tenant, brandName, slugify(brandName)],
      )
      brandResolved = matches.length === 1
      if (brandResolved && strength && String(p.claimantName || "").trim()) {
        const { rows: inserted } = await c.query(
          `INSERT INTO public.brand_opt_outs
             (tenant_id, brand_id, strength, status, claimant_name,
              claimant_email, claimant_phone, claimant_company, is_agent,
              represented_owner, trademark_registration,
              attestation_authority, attestation_accuracy, signature_text,
              signed_at, claim_ticket_ref, details)
           VALUES ($1, $2::uuid, $3, 'filed', $4, $5, $6, $7, $8, $9, $10,
                   $11, $12, $13,
                   CASE WHEN $13 IS NOT NULL THEN now() END, $14, $15)
           RETURNING id::text AS id`,
          [
            tenant,
            matches[0].id,
            strength,
            String(p.claimantName).trim(),
            email,
            String(p.claimantPhone || "").trim() || null,
            String(p.company || "").trim() || null,
            p.isAgent === true,
            p.isAgent === true
              ? String(p.representedBrand || "").trim() || null
              : null,
            String(p.trademarkRegistration || "").trim() || null,
            p.authorityAttested === true,
            p.accuracyAttested === true,
            String(p.signature || "").trim() || null,
            ticket.ticketRef,
            claimText,
          ],
        )
        claimId = (inserted[0] as { id: string }).id
        // Link the other way: the desk case carries the claim id.
        await c.query(
          `UPDATE public.support_tickets
              SET metadata = COALESCE(metadata, '{}'::jsonb)
                             || jsonb_build_object('brand_opt_out_claim_id', $2::text),
                  updated_at = now()
            WHERE id = $1::uuid AND tenant_id = $3`,
          [ticket.id, claimId, tenant],
        )
      }
    }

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
      claimRecorded: claimId !== null,
      claimId,
      brandResolved,
      elementsComplete: complete,
      missingElements: missing,
      emailed,
    }, { status: 201 })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}
