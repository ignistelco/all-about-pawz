import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { emailOk, isMissingTable, partnerAppRateLimited, str, tenantId } from "@/lib/partner-applications"
import { partnerApplicationFollowup } from "@/lib/partner-application-followup"
import { attachIntakeCase } from "@/app/api/onboarding/_lib"

// POST /api/partner-applications/pharmacy — public pharmacy-partner intake.
// Model (stored as partner_type) is "fulfillment_center" or "independent".
// Writes a pharmacy_partner_applications row (status "new").
// If the table does not exist yet, answers 503 honestly (no mocked success).

export const dynamic = "force-dynamic"

const MODELS = new Set(["fulfillment_center", "independent"])

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  }

  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const pharmacyName = str(b.pharmacyName, 160)
  const pharmacistName = str(b.pharmacistName, 120)
  const email = str(b.email, 200)
  const phone = str(b.phone, 40)
  // The form posts `model`; also accept `partner_type` for robustness.
  const model = MODELS.has(String(b.model))
    ? String(b.model)
    : MODELS.has(String(b.partner_type))
      ? String(b.partner_type)
      : ""

  if (!pharmacyName || !pharmacistName || !email || !model) {
    return NextResponse.json(
      { error: "Pharmacy name, pharmacist name, email and partner model are required." },
      { status: 400 },
    )
  }
  if (!emailOk(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })

  try {
    const r = await pgQueryStrict<{ id: string }>(
      `insert into clinical.pharmacy_partner_applications
         (tenant_id, pharmacy_name, pharmacist_name, email, phone, address, city, state, zip,
          zip_codes_served, license_number, license_state, partner_type)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       returning id`,
      [
        tenantId(),
        pharmacyName,
        pharmacistName,
        email,
        phone || null,
        str(b.address, 200) || null,
        str(b.city, 80) || null,
        str(b.state, 40) || null,
        str(b.zip, 10) || null,
        str(b.zipCodesServed, 500) || null,
        str(b.licenseNumber, 80) || null,
        str(b.licenseState, 40) || null,
        model,
      ],
    )
    const id = r[0]?.id ?? null
    if (id) {
      partnerApplicationFollowup({
        kind: "pharmacy",
        contactName: pharmacistName,
        email,
        phone: phone || null,
        businessName: pharmacyName,
        partnerType: model,
        applicationId: id,
      }).catch(() => {})
    }
    // Onboarding engine: create/link a case for this intake (failure-isolated).
    const onboardingCaseId = id
      ? await attachIntakeCase({ kind: "pharmacy", applicationId: id, email, partnerType: model })
      : null
    return NextResponse.json({ ok: true, id, ...(onboardingCaseId ? { onboardingCaseId } : {}) })
  } catch (e) {
    console.error("[partner-applications/pharmacy]", e)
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
