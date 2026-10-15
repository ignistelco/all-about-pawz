import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { withPg } from "@/lib/crm/enterprise"
import { emailOk, isMissingTable, partnerAppRateLimited, str, tenantId } from "@/lib/partner-applications"
import { partnerApplicationFollowup } from "@/lib/partner-application-followup"
import { requestIp, requestUserAgent } from "@/lib/telemedicine/audit"
import {
  conversionNotice,
  convertVetApplication,
  evaluateVcprSignupGate,
} from "@/lib/telemedicine/signup-gate"

// POST /api/partner-applications/vet — public veterinary-partner intake.
// partner_type is "lead_only" (vet leads by zip code) or "telemedicine"
// (join the vet portal). Writes a vet_partner_applications row (status "new").
// If the table does not exist yet, answers 503 honestly (no mocked success).
//
// THE VCPR GATE AT SIGN-UP (Sunny's ruling, 2026-10-14 — signup-gate.ts):
// a telemedicine application whose recorded states ALL bar virtual VCPR
// in state_vcpr_rules is AUTOMATICALLY converted at intake — referral
// partner + telemedicine waitlist on the one record, audited, never a
// dead end — and the response carries the plain-language conversion
// notice the join form shows the applicant. Any recorded state allowing
// virtual VCPR (or no resolvable state) proceeds exactly as before.
// lead_only applications are not gated (they never sought telemedicine).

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

  try {
    const r = await pgQueryStrict<{ id: string }>(
      `insert into clinical.vet_partner_applications
         (tenant_id, practice_name, contact_name, email, phone, address, city, state, zip,
          zip_codes_served, license_number, license_state, partner_type)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       returning id`,
      [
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
      ],
    )
    const id = r[0]?.id ?? null

    // The VCPR gate (telemedicine applications only). Fail-soft by the
    // platform's audit discipline: the application row is already
    // recorded; a gate error leaves it unconverted (converted_at NULL
    // marks it re-runnable) and is logged, never silently swallowed and
    // never allowed to lose the applicant's submission.
    let conversion: { title: string; body: string } | null = null
    if (id && partnerType === "telemedicine") {
      try {
        conversion = await withPg(async (client) => {
          const verdict = await evaluateVcprSignupGate(client, {
            state: stateVal,
            licenseState: licenseStateVal,
          })
          if (verdict.disposition !== "convert") return null
          const done = await convertVetApplication(client, {
            tenantId: tenantId(),
            applicationId: id,
            verdict,
            ipAddress: requestIp(req),
            userAgent: requestUserAgent(req),
          })
          return done ? conversionNotice(verdict) : null
        })
      } catch (e) {
        console.error("[partner-applications/vet] vcpr signup gate", id, e)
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
