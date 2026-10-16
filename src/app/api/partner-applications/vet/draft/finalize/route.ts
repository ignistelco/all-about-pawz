import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { requestIp, requestUserAgent } from "@/lib/telemedicine/audit"
import { loadDraft, finalizeDraft, WizardSchemaMissing } from "@/lib/partner-wizard/vet-draft"
import { repointPartnerDocuments } from "@/lib/partner-wizard/vet-documents"
import { submitVetApplication } from "@/lib/partner-wizard/vet-submit"
import { stateCodesFromSteps } from "@/lib/partner-wizard/vet-payload"

// POST /api/partner-applications/vet/draft/finalize — STEP 10 submit.
// Assembles the full application from wizard_steps and runs the SAME
// shared core as POST /api/partner-applications/vet (insert + VCPR
// attestation verdict + referral/waitlist conversion). Outcomes:
//  · telemedicine, >=1 attested state permits virtual care -> the core
//    leaves status 'new'; the application proceeds to credentialing
//    review; response {converted:false, outcome:'credentialing_review'}.
//  · telemedicine, NO attested state permits -> the core converts at
//    intake (status 'converted_referral' + waitlist stamps + audit) and
//    returns conversionNotice title/body; response carries them as
//    resultTitle/resultBody with outcome:'converted_referral_partner'.
//  · lead_only -> no attestation, no gate; step 10 records state
//    placement only; outcome:'credentialing_review' (partner review).
// After a successful insert the wizard packet is copied onto the final
// row and the draft's documents are repointed to it; the draft row is
// then consumed. Copy/repoint failures are logged, never lose the
// already-recorded application.
export const dynamic = "force-dynamic"
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  if (!b?.id || !b?.resumeToken) return NextResponse.json({ error: "Draft id and resume token are required." }, { status: 400 })
  try {
    const draft = await loadDraft(String(b.id), String(b.resumeToken))
    if (!draft) return NextResponse.json({ error: "Draft not found or already submitted." }, { status: 404 })
    const s = draft.steps as Record<string, any>
    const s2 = s["2"] ?? {}, s3 = s["3"] ?? {}, s5 = s["5"] ?? {}, s10 = s["10"] ?? {}
    const placement = stateCodesFromSteps(s10.placementStates ?? s5.licenseStates ?? s5.licenseState ?? "")
    if (!placement.length) return NextResponse.json({ error: "Step 10 must confirm at least one state of licensure." }, { status: 400 })
    let vcprAttestations: unknown = undefined
    if (draft.partnerType === "telemedicine") {
      const atts = placement.map((st) => ({ state: st, virtual_care_permitted: (s10.attestations ?? {})[st] }))
      if (atts.some((a) => typeof a.virtual_care_permitted !== "boolean") || s10.attestAgreed !== true)
        return NextResponse.json({ error: "To apply for telemedicine, please complete the virtual-care attestation for each state where you are licensed." }, { status: 400 })
      vcprAttestations = atts
    }
    const payload = {
      practiceName: s2.practiceName, contactName: s2.contactName, email: s2.email, phone: s2.phone ?? "",
      address: s3.address ?? "", city: s3.city ?? "", state: s3.state ?? "", zip: s3.zip ?? "", zipCodesServed: s3.zipCodesServed ?? "",
      licenseNumber: s5.licenseNumber ?? "", licenseState: placement[0],
      partner_type: draft.partnerType,
      ...(vcprAttestations ? { vcprAttestations, vcprAttestedByName: s["9"]?.signatoryName ?? s2.contactName } : {}),
    }
    const r = await submitVetApplication(payload, { ipAddress: requestIp(req), userAgent: requestUserAgent(req) })
    if (r.httpStatus !== 200 || !r.body.id) return NextResponse.json(r.body, { status: r.httpStatus })
    const finalId = String(r.body.id)
    try {
      await pgQueryStrict(`UPDATE clinical.vet_partner_applications SET wizard_steps=$2::jsonb, current_step=10 WHERE id=$1::uuid`, [finalId, JSON.stringify(draft.steps)])
      await repointPartnerDocuments("vet", draft.id, finalId)
      await finalizeDraft(draft, finalId)
    } catch (e) { console.error("[vet/draft/finalize] packet copy/repoint", finalId, e) }
    const converted = r.body.converted === true
    return NextResponse.json({ ...r.body, outcome: converted ? "converted_referral_partner" : "credentialing_review", wizardApplicationId: finalId })
  } catch (e) {
    if (e instanceof WizardSchemaMissing) return NextResponse.json({ error: "Wizard drafts are not configured yet (database migration pending).", code: "WIZARD_SCHEMA_MISSING" }, { status: 503 })
    console.error("[vet/draft/finalize]", e); return NextResponse.json({ error: "Could not submit right now. Please try again later." }, { status: 500 })
  }
}
