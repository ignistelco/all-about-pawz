import "server-only"
import { pgQueryStrict } from "@/lib/pg"
import { withPg } from "@/lib/crm/enterprise"
import { emailOk, isMissingTable, str, tenantId } from "@/lib/partner-applications"
import { partnerApplicationFollowup } from "@/lib/partner-application-followup"
import { conversionNotice, convertVetApplication, verdictFromAttestation } from "@/lib/telemedicine/signup-gate"
import { VCPR_ATTESTATION_VERSION, parseVcprAttestations } from "@/lib/telemed/shared"

// vet-submit.ts — THE shared vet intake core, extracted verbatim from
// POST /api/partner-applications/vet so the flat route and the 10-step
// wizard's final submit run the SAME insert + attestation verdict +
// conversion code (incl. the 42703 pre-attestation fallback). Behavior
// is identical to the original route; callers supply ip/userAgent for
// the conversion audit stamp.
const TYPES = new Set(["lead_only", "telemedicine"])
export interface VetSubmitResult { httpStatus: number; body: Record<string, unknown> }

export async function submitVetApplication(b: any, meta: { ipAddress?: string | null; userAgent?: string | null }): Promise<VetSubmitResult> {
  if (!b) return { httpStatus: 400, body: { error: "Invalid request" } }
  const practiceName = str(b.practiceName, 160); const contactName = str(b.contactName, 120)
  const email = str(b.email, 200); const phone = str(b.phone, 40)
  const partnerType = TYPES.has(String(b.partner_type)) ? String(b.partner_type) : ""
  if (!practiceName || !contactName || !email || !partnerType)
    return { httpStatus: 400, body: { error: "Practice name, contact name, email and partner type are required." } }
  if (!emailOk(email)) return { httpStatus: 400, body: { error: "Enter a valid email." } }
  const stateVal = str(b.state, 40) || null; const licenseStateVal = str(b.licenseState, 40) || null
  const attestations = partnerType === "telemedicine" ? parseVcprAttestations(b.vcprAttestations) : null
  if (partnerType === "telemedicine" && !attestations)
    return { httpStatus: 400, body: { error: "To apply for telemedicine, please complete the virtual-care attestation for each state where you are licensed." } }
  const attestedByName = str(b.vcprAttestedByName, 120) || (attestations ? contactName : null)
  const baseParams = [tenantId(), practiceName, contactName, email, phone || null, str(b.address, 200) || null, str(b.city, 80) || null, stateVal, str(b.zip, 10) || null, str(b.zipCodesServed, 500) || null, str(b.licenseNumber, 80) || null, licenseStateVal, partnerType]
  try {
    let id: string | null = null
    try {
      const r = await pgQueryStrict<{ id: string }>(
        `insert into clinical.vet_partner_applications
           (tenant_id, practice_name, contact_name, email, phone, address, city, state, zip,
            zip_codes_served, license_number, license_state, partner_type,
            vcpr_attestations, vcpr_attestation_version, vcpr_attested_at, vcpr_attested_by_name)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,now(),$16) returning id`,
        [...baseParams, attestations ? JSON.stringify(attestations) : null, attestations ? VCPR_ATTESTATION_VERSION : null, attestedByName])
      id = r[0]?.id ?? null
    } catch (e) {
      if ((e as { code?: string })?.code !== "42703") throw e
      console.error("[partner-applications/vet] vcpr attestation columns missing (migration 20261080 unapplied) — recording application without attestation", e)
      const r = await pgQueryStrict<{ id: string }>(
        `insert into clinical.vet_partner_applications
           (tenant_id, practice_name, contact_name, email, phone, address, city, state, zip, zip_codes_served, license_number, license_state, partner_type)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`, baseParams)
      id = r[0]?.id ?? null
    }
    let conversion: { title: string; body: string } | null = null
    if (id && partnerType === "telemedicine" && attestations) {
      try {
        conversion = await withPg(async (client) => {
          const verdict = await verdictFromAttestation(client, attestations)
          if (verdict.disposition !== "convert") return null
          const done = await convertVetApplication(client, { tenantId: tenantId(), applicationId: id, verdict, ipAddress: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null,
            basis: "The veterinarian attested at onboarding that no state of licensure permits a VCPR to be established through virtual care (Sunny's attestation ruling, 2026-10-16); the application converts to referral partner + telemedicine waitlist at intake." })
          return done ? conversionNotice(verdict) : null
        })
      } catch (e) { console.error("[partner-applications/vet] vcpr attestation verdict", id, e) }
    }
    if (id) partnerApplicationFollowup({ kind: "vet", contactName, email, phone: phone || null, businessName: practiceName, partnerType, applicationId: id }).catch(() => {})
    return { httpStatus: 200, body: { ok: true, id,
      ...(attestations ? { attestedStates: attestations, attestationVersion: VCPR_ATTESTATION_VERSION } : {}),
      ...(conversion ? { converted: true, standing: "referral_partner", telemedicineWaitlisted: true, resultTitle: conversion.title, resultBody: conversion.body } : {}) } }
  } catch (e) {
    console.error("[partner-applications/vet]", e)
    if (isMissingTable(e)) return { httpStatus: 503, body: { error: "Partner applications are not configured yet. Please contact us directly." } }
    return { httpStatus: 500, body: { error: "Could not submit right now. Please try again later." } }
  }
}
