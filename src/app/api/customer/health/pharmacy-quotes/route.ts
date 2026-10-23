import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"

export const dynamic = "force-dynamic"

// ============================================================================
// Pharmacy price/ETA quotes — §19.2, build-list B7.5.
//
// GET (customer): the live quotes for a medication from the tenant's
// pharmacy partners out of clinical.pharmacy_price_quotes — the store
// the comparison panel reads. Latest unexpired quote per partner.
//
// POST (feed): a pharmacy-scoped session publishes quotes for its own
// profile; staff (admin/employee) may publish for any profile in the
// tenant. Quotes are facts a partner stands behind — the platform
// never generates or estimates one.
// ============================================================================

async function session() {
  const jar = await cookies()
  const raw =
    jar.get("pawz_session")?.value || jar.get("pawz-session")?.value || jar.get("session")?.value
  if (!raw) return null
  const payload = await verifySessionToken(raw).catch(() => null)
  return payload ? sessionFromPayload(payload) : null
}

interface QuoteRow {
  id: string
  pharmacy_profile_id: string
  pharmacy_name: string | null
  license_state: string | null
  medication_name: string
  strength: string | null
  quantity: number | null
  price_cents: number
  eta_days: number | null
  eta_text: string | null
  quoted_at: string
}

export async function GET(req: NextRequest) {
  const user = await session()
  if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const medication = (req.nextUrl.searchParams.get("medication") || "").trim()
  if (!medication) return NextResponse.json({ error: "medication is required." }, { status: 400 })
  const strength = (req.nextUrl.searchParams.get("strength") || "").trim()

  try {
    const quotes = await withPg(async (client) => {
      const { rows } = await client.query(
        `SELECT DISTINCT ON (q.pharmacy_profile_id)
                q.id::text AS id, q.pharmacy_profile_id::text AS pharmacy_profile_id,
                p.pharmacy_name, p.license_state,
                q.medication_name, q.strength, q.quantity, q.price_cents,
                q.eta_days, q.eta_text, q.quoted_at::text AS quoted_at
           FROM clinical.pharmacy_price_quotes q
           JOIN clinical.pharmacy_profiles p ON p.id = q.pharmacy_profile_id
          WHERE q.tenant_id = $1
            AND lower(q.medication_name) = lower($2)
            AND ($3 = '' OR q.strength IS NULL OR lower(q.strength) = lower($3))
            AND (q.expires_at IS NULL OR q.expires_at > now())
          ORDER BY q.pharmacy_profile_id, q.quoted_at DESC`,
        [MASTER_TENANT(), medication, strength],
      )
      return rows as QuoteRow[]
    })
    const sorted = [...quotes].sort((a, b) => a.price_cents - b.price_cents)
    return NextResponse.json({
      medication,
      quotes: sorted.map((q) => ({
        id: q.id,
        partnerId: q.pharmacy_profile_id,
        partnerName: q.pharmacy_name,
        licenseState: q.license_state,
        medicationName: q.medication_name,
        strength: q.strength,
        quantity: q.quantity,
        price: q.price_cents / 100,
        priceCents: q.price_cents,
        etaDays: q.eta_days,
        etaText: q.eta_text,
        quotedAt: q.quoted_at,
      })),
    })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load pharmacy quotes" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const user = await session()
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const isStaff = user.scope === "admin" || user.scope === "employee"
  const isPharmacy = (user as any).scope === "pharmacy" || (user as any).portal === "pharmacy"
  if (!isStaff && !isPharmacy) {
    return NextResponse.json({ error: "Pharmacy or staff session required." }, { status: 403 })
  }
  const b = await req.json().catch(() => ({}))
  const medicationName = String(b?.medicationName || "").trim().slice(0, 200)
  const priceCents = Math.round(Number(b?.priceCents))
  if (!medicationName || !Number.isFinite(priceCents) || priceCents < 0) {
    return NextResponse.json({ error: "medicationName and a non-negative priceCents are required." }, { status: 400 })
  }

  try {
    const quote = await withPg(async (client) => {
      // Resolve the profile the quote belongs to: a pharmacy session
      // quotes only as itself; staff name the profile explicitly.
      let profileId = typeof b?.pharmacyProfileId === "string" ? b.pharmacyProfileId : null
      if (!isStaff) {
        const mine = await client.query(
          `SELECT id::text AS id FROM clinical.pharmacy_profiles
            WHERE tenant_id = $1 AND portal_user_id = $2::uuid LIMIT 1`,
          [MASTER_TENANT(), user.id],
        )
        profileId = mine.rows[0]?.id || null
      }
      if (!profileId) throw Object.assign(new Error("No pharmacy profile to quote for."), { status: 400 })
      const { rows } = await client.query(
        `INSERT INTO clinical.pharmacy_price_quotes
           (tenant_id, pharmacy_profile_id, medication_name, strength, quantity,
            price_cents, eta_days, eta_text, source, expires_at)
         VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz)
         RETURNING id::text AS id, quoted_at::text AS quoted_at`,
        [
          MASTER_TENANT(),
          profileId,
          medicationName,
          typeof b?.strength === "string" ? b.strength.slice(0, 80) : null,
          Number.isFinite(Number(b?.quantity)) ? Math.round(Number(b.quantity)) : null,
          priceCents,
          Number.isFinite(Number(b?.etaDays)) ? Math.round(Number(b.etaDays)) : null,
          typeof b?.etaText === "string" ? b.etaText.slice(0, 120) : null,
          isStaff ? "staff_entry" : "partner_feed",
          typeof b?.expiresAt === "string" ? b.expiresAt : null,
        ],
      )
      return rows[0]
    })
    return NextResponse.json({ ok: true, quote }, { status: 201 })
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "Failed to publish quote" },
      { status: e?.status === 400 ? 400 : 500 },
    )
  }
}
