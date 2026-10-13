import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { emailOk, isMissingTable, partnerAppRateLimited, str, tenantId } from "@/lib/partner-applications"
import { partnerApplicationFollowup } from "@/lib/partner-application-followup"

// POST /api/partner-applications/seller — public seller/manufacturer/brand intake.
// Writes a seller_partner_applications row (status "new").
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

  try {
    const r = await pgQueryStrict<{ id: string }>(
      `insert into seller_partner_applications
         (tenant_id, business_name, contact_name, email, phone, website,
          product_categories, production_capacity, brand_names, partner_type)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       returning id`,
      [
        tenantId(),
        businessName,
        contactName,
        email,
        phone || null,
        str(b.website, 200) || null,
        str(b.productCategories, 1000) || null,
        str(b.productionCapacity, 1000) || null,
        str(b.brandNames, 500) || null,
        partnerType,
      ],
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
    return NextResponse.json({ ok: true, id })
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
