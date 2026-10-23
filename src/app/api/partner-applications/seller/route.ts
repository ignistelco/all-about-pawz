import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { emailOk, isMissingTable, partnerAppRateLimited, str, tenantId } from "@/lib/partner-applications"
import { partnerApplicationFollowup } from "@/lib/partner-application-followup"
import { attachIntakeCase } from "@/app/api/onboarding/_lib"

// POST /api/partner-applications/seller — public seller/manufacturer/brand intake.
// Writes a seller_partner_applications row (status "new").
// seller_partner_applications has no website / product_categories /
// production_capacity / brand_names columns — its structured columns are
// business_name / contact_name / email / phone / partner_type / status /
// notes. The extra filing facts ride in `notes` as a labeled summary (the
// pattern the seller-onboarding build uses); the structured detail is
// filed by the seller at Step 4 into seller_onboarding_state.data.
// If the table does not exist yet, answers 503 honestly (no mocked success).

export const dynamic = "force-dynamic"

const TYPES = new Set(["seller", "manufacturer", "brand"])

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  }

  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const businessName = str(b.businessName, 160)
  const contactName = str(b.contactName, 120)
  const email = str(b.email, 200)
  const phone = str(b.phone, 40)
  const partnerType = TYPES.has(String(b.partner_type)) ? String(b.partner_type) : ""

  if (!businessName || !contactName || !email || !partnerType) {
    return NextResponse.json(
      { error: "Business name, contact name, email and partner type are required." },
      { status: 400 },
    )
  }
  if (!emailOk(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })

  const website = str(b.website, 200)
  const productCategories = str(b.productCategories, 1000)
  const productionCapacity = str(b.productionCapacity, 1000)
  const brandNames = str(b.brandNames, 500)
  // The public interest form's own fields: its business-type answer and
  // its free-text "what should we know" answer file here too.
  const businessType = str(b.businessType, 200)
  const about = str(b.about, 2000)

  // No applicant data is discarded: the fields without columns are
  // composed into the filing summary that rides in `notes`.
  const notes = [
    "Seller application filed from the public seller application form.",
    website ? `Website: ${website}` : null,
    businessType ? `Business type: ${businessType}` : null,
    productCategories ? `Product categories: ${productCategories}` : null,
    productionCapacity ? `Production capacity: ${productionCapacity}` : null,
    brandNames ? `Brand names: ${brandNames}` : null,
    about ? `About the business: ${about}` : null,
  ]
    .filter(Boolean)
    .join("\n")

  try {
    const r = await pgQueryStrict<{ id: string }>(
      `insert into seller_partner_applications
         (tenant_id, business_name, contact_name, email, phone, partner_type, notes)
       values ($1,$2,$3,$4,$5,$6,$7)
       returning id`,
      [tenantId(), businessName, contactName, email, phone || null, partnerType, notes],
    )
    const id = r[0]?.id ?? null
    if (id) {
      partnerApplicationFollowup({
        kind: "seller",
        contactName,
        email,
        phone: phone || null,
        businessName,
        partnerType,
        applicationId: id,
      }).catch(() => {})
    }
    // Onboarding engine: create/link a case for this intake (failure-isolated —
    // attachIntakeCase never throws and a null result changes nothing here).
    const onboardingCaseId = id
      ? await attachIntakeCase({ kind: "seller", applicationId: id, email, partnerType })
      : null
    return NextResponse.json({ ok: true, id, ...(onboardingCaseId ? { onboardingCaseId } : {}) })
  } catch (e) {
    console.error("[partner-applications/seller]", e)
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
