import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { withPg } from "@/lib/crm/enterprise"
import { emailOk, isMissingTable, partnerAppRateLimited, str, tenantId } from "@/lib/partner-applications"
import { partnerApplicationFollowup } from "@/lib/partner-application-followup"
import { requestIp, requestUserAgent } from "@/lib/telemedicine/audit"
import {
  conversionNotice,
  convertVetApplication,
  verdictFromAttestation,
} from "@/lib/telemedicine/signup-gate"
import {
  VCPR_ATTESTATION_VERSION,
  parseVcprAttestations,
} from "@/lib/telemed/shared"

// POST /api/partner-applications/vet — public veterinary-partner intake.
// partner_type is "lead_only" (vet leads by zip code) or "telemedicine"
// (join the vet portal). Writes a vet_partner_applications row (status "new").
// If the table does not exist yet, answers 503 honestly (no mocked success).
//
// THE VCPR ATTESTATION AT SIGN-UP (Sunny's ruling, 2026-10-16 —
// supersedes the 2026-10-14 table-driven intake verdict): there is NO
// 50-state gate. The VET attests at onboarding, per state of licensure,
// whether that state allows a VCPR to be established through virtual
// care; the attestation is stored verbatim (migration 20261080) and
// state_vcpr_rules serves as reference data only. A telemedicine
// application WITHOUT a valid attestation is refused (400) — the join
// form collects it. An attestation permitting virtual care in at least
// one state proceeds to credentialing; an attestation permitting it in
// NO state is converted at intake — referral partner + telemedicine
// waitlist on the one record, audited, never a dead end — and the
// response carries the plain-language conversion notice the join form
// shows the applicant. lead_only applications never attest and are
// never gated (they never sought telemedicine).

export const dynamic = "force-dynamic"

const TYPES = new Set(["lead_only", "telemedicine"])

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  }

  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const practiceName = str(b.practiceName, 160)
  const contactName = str(b.contactName, 120)
  const email = str(b.email, 200)
  const phone = str(b.phone, 40)
  const partnerType = TYPES.has(String(b.partner_type)) ? String(b.partner_type) : ""

  if (!practiceName || !contactName || !email || !partnerType) {
    return NextResponse.json(
      { error: "Practice name, contact name, email and partner type are required." },
      { status: 400 },
    )
  }
  if (!emailOk(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })

  const stateVal = str(b.state, 40) || null
  const licenseStateVal = str(b.licenseState, 40) || null

  // The VCPR attestation (telemedicine applications only): the vet's
  // own statement, per state of licensure. Required — there is no
  // table-driven substitute since the 2026-10-16 ruling.
  const attestations =
    partnerType === "telemedicine" ? parseVcprAttestations(b.vcprAttestations) : null
  if (partnerType === "telemedicine" && !attestations) {
    return NextResponse.json(
      {
        error:
          "To apply for telemedicine, please complete the virtual-care attestation for each state where you are licensed.",
      },
      { status: 400 },
    )
  }
  const attestedByName =
    str(b.vcprAttestedByName, 120) || (attestations ? contactName : null)

  const baseParams = [
    tenantId(),
    practiceName,
    contactName,
    email,
    phone || null,
    str(b.address, 200) || null,
    str(b.city, 80) || null,
    stateVal,
    str(b.zip, 10) || null,
    str(b.zipCodesServed, 500) || null,
    str(b.licenseNumber, 80) || null,
    licenseStateVal,
    partnerType,
  ]

  try {
    let id: string | null = null
    try {
      const r = await pgQueryStrict<{ id: string }>(
        `insert into clinical.vet_partner_applications
           (tenant_id, practice_name, contact_name, email, phone, address, city, state, zip,
            zip_codes_served, license_number, license_state, partner_type,
            vcpr_attestations, vcpr_attestation_version, vcpr_attested_at,
            vcpr_attested_by_name)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,now(),$16)
         returning id`,
        [
          ...baseParams,
          attestations ? JSON.stringify(attestations) : null,
          attestations ? VCPR_ATTESTATION_VERSION : null,
          attestedByName,
        ],
      )
      id = r[0]?.id ?? null
    } catch (e) {
      // Migration 20261080 not yet applied to this database: the funnel
      // must not lose the applicant — fall back to the pre-attestation
      // insert and log loudly. The attestation is then absent on the
      // row (visible as such at the credentialing desk), never faked.
      if ((e as { code?: string })?.code !== "42703") throw e
      console.error(
        "[partner-applications/vet] vcpr attestation columns missing (migration 20261080 unapplied) — recording application without attestation",
        e,
      )
      const r = await pgQueryStrict<{ id: string }>(
        `insert into clinical.vet_partner_applications
           (tenant_id, practice_name, contact_name, email, phone, address, city, state, zip,
            zip_codes_served, license_number, license_state, partner_type)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         returning id`,
        baseParams,
      )
      id = r[0]?.id ?? null
    }

    // The attestation verdict (telemedicine applications only).
    // Fail-soft by the platform's audit discipline: the application row
    // is already recorded; a verdict error leaves it unconverted
    // (converted_at NULL marks it re-runnable) and is logged, never
    // silently swallowed and never allowed to lose the submission.
    let conversion: { title: string; body: string } | null = null
    if (id && partnerType === "telemedicine" && attestations) {
      try {
        conversion = await withPg(async (client) => {
          const verdict = await verdictFromAttestation(client, attestations)
          if (verdict.disposition !== "convert") return null
          const done = await convertVetApplication(client, {
            tenantId: tenantId(),
            applicationId: id,
            verdict,
            ipAddress: requestIp(req),
            userAgent: requestUserAgent(req),
            basis:
              "The veterinarian attested at onboarding that no state of licensure permits a VCPR to be established through virtual care (Sunny's attestation ruling, 2026-10-16); the application converts to referral partner + telemedicine waitlist at intake.",
          })
          return done ? conversionNotice(verdict) : null
        })
      } catch (e) {
        console.error("[partner-applications/vet] vcpr attestation verdict", id, e)
      }
    }

    if (id) {
      partnerApplicationFollowup({
        kind: "vet",
        contactName,
        email,
        phone: phone || null,
        businessName: practiceName,
        partnerType,
        applicationId: id,
      }).catch(() => {})
    }
    return NextResponse.json({
      ok: true,
      id,
      ...(attestations
        ? { attestedStates: attestations, attestationVersion: VCPR_ATTESTATION_VERSION }
        : {}),
      ...(conversion
        ? {
            converted: true,
            standing: "referral_partner",
            telemedicineWaitlisted: true,
            resultTitle: conversion.title,
            resultBody: conversion.body,
          }
        : {}),
    })
  } catch (e) {
    console.error("[partner-applications/vet]", e)
    if (isMissingTable(e)) {
      return NextResponse.json(
        { error: "Partner applications are not configured yet. Please contact us directly." },
        { status: 503 },
      )
    }
    return NextResponse.json(
      { error: "Could not submit right now. Please try again later." },
      { status: 500 },
    )
  }
}
