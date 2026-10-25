import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolvePharmacyActor,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// §15.2 / §15.3 — the fulfillment partner's formulary, phase 1 (manual
// path, per the 2026-10-25 decision sweep). Under the 2026-10-14
// addendum the partner's catalog lived in the partner's own system;
// the phase-1 build gives the ONE national partner a platform surface
// to maintain it by hand instead: what they stock, in what
// strength/form, at what unit price, and its stock state. That manual
// maintenance IS the phase-1 pricing/inventory sync (§15.3) — no feed
// is pretended. The credentialing profile (§15.1, pharmacy/profile)
// stays read-only and separate: standing is derived there, the
// formulary here is the partner's own working record.
//
// The caller must hold the partner's pharmacy_profiles record
// (portal_user_id = their auth user id) and touches ONLY its own rows.

const STOCK_STATES = ["in_stock", "low_stock", "out_of_stock"] as const

const NOT_PARTNER = () =>
  NextResponse.json(
    { error: "This account is not the fulfillment partner pharmacy." },
    { status: 403 },
  )

const UNAVAILABLE = () =>
  NextResponse.json({ error: "Database unavailable." }, { status: 503 })

async function actor() {
  const user = await rxSessionUser()
  if (!user) return { response: NextResponse.json({ error: "Sign in required." }, { status: 401 }) }
  return { user }
}

function shapeRow(r: any) {
  return {
    id: r.id,
    medicationName: r.medication_name,
    strength: r.strength,
    form: r.form,
    unitPriceCents: r.unit_price_cents === null ? null : Number(r.unit_price_cents),
    stockStatus: r.stock_status,
    notes: r.notes,
    updatedAt: r.updated_at,
  }
}

export async function GET() {
  const a = await actor()
  if ("response" in a) return a.response
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, a.user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const res = await client.query(
      `SELECT id, medication_name, strength, form, unit_price_cents,
              stock_status, notes, updated_at
         FROM clinical.pharmacy_formulary
        WHERE tenant_id = $1 AND pharmacy_profile_id = $2::uuid
        ORDER BY medication_name ASC, strength ASC NULLS LAST`,
      [MASTER_TENANT(), partner.id],
    )
    return { kind: "ok" as const, items: res.rows.map(shapeRow) }
  })
  if (!result) return UNAVAILABLE()
  if (result.kind === "not_partner") return NOT_PARTNER()
  return NextResponse.json({ ok: true, items: result.items })
}

export async function POST(req: NextRequest) {
  const a = await actor()
  if ("response" in a) return a.response
  const body = await req.json().catch(() => null)
  const medicationName = String(body?.medicationName || "").trim()
  if (!medicationName) {
    return NextResponse.json({ error: "medicationName is required." }, { status: 400 })
  }
  const stockStatus = body?.stockStatus ? String(body.stockStatus) : "in_stock"
  if (!STOCK_STATES.includes(stockStatus as any)) {
    return NextResponse.json({ error: "stockStatus must be in_stock, low_stock, or out_of_stock." }, { status: 400 })
  }
  const unitPriceCents =
    body?.unitPriceCents === null || body?.unitPriceCents === undefined
      ? null
      : Number(body.unitPriceCents)
  if (unitPriceCents !== null && (!Number.isInteger(unitPriceCents) || unitPriceCents < 0)) {
    return NextResponse.json({ error: "unitPriceCents must be a non-negative integer or null." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, a.user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const res = await client.query(
      `INSERT INTO clinical.pharmacy_formulary
         (tenant_id, pharmacy_profile_id, medication_name, strength, form,
          unit_price_cents, stock_status, notes)
       VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8)
       RETURNING id, medication_name, strength, form, unit_price_cents,
                 stock_status, notes, updated_at`,
      [
        MASTER_TENANT(),
        partner.id,
        medicationName,
        body?.strength ? String(body.strength).trim() : null,
        body?.form ? String(body.form).trim() : null,
        unitPriceCents,
        stockStatus,
        body?.notes ? String(body.notes).trim() : null,
      ],
    )
    return { kind: "ok" as const, item: shapeRow(res.rows[0]) }
  })
  if (!result) return UNAVAILABLE()
  if (result.kind === "not_partner") return NOT_PARTNER()
  return NextResponse.json({ ok: true, item: result.item })
}

export async function PATCH(req: NextRequest) {
  const a = await actor()
  if ("response" in a) return a.response
  const body = await req.json().catch(() => null)
  const id = String(body?.id || "")
  if (!id) {
    return NextResponse.json({ error: "id is required." }, { status: 400 })
  }
  if (body?.stockStatus !== undefined && !STOCK_STATES.includes(String(body.stockStatus) as any)) {
    return NextResponse.json({ error: "stockStatus must be in_stock, low_stock, or out_of_stock." }, { status: 400 })
  }
  if (
    body?.unitPriceCents !== undefined &&
    body?.unitPriceCents !== null &&
    (!Number.isInteger(Number(body.unitPriceCents)) || Number(body.unitPriceCents) < 0)
  ) {
    return NextResponse.json({ error: "unitPriceCents must be a non-negative integer or null." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, a.user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const res = await client.query(
      `UPDATE clinical.pharmacy_formulary
          SET unit_price_cents = CASE WHEN $3 THEN $4 ELSE unit_price_cents END,
              stock_status = COALESCE($5, stock_status),
              notes = CASE WHEN $6 THEN $7 ELSE notes END,
              strength = CASE WHEN $8 THEN $9 ELSE strength END,
              form = CASE WHEN $10 THEN $11 ELSE form END,
              updated_at = now()
        WHERE id = $1::uuid AND tenant_id = $12 AND pharmacy_profile_id = $2::uuid
        RETURNING id, medication_name, strength, form, unit_price_cents,
                  stock_status, notes, updated_at`,
      [
        id,
        partner.id,
        body?.unitPriceCents !== undefined,
        body?.unitPriceCents === undefined ? null : body.unitPriceCents === null ? null : Number(body.unitPriceCents),
        body?.stockStatus !== undefined ? String(body.stockStatus) : null,
        body?.notes !== undefined,
        body?.notes !== undefined ? (body.notes === null ? null : String(body.notes)) : null,
        body?.strength !== undefined,
        body?.strength !== undefined ? (body.strength === null ? null : String(body.strength)) : null,
        body?.form !== undefined,
        body?.form !== undefined ? (body.form === null ? null : String(body.form)) : null,
        MASTER_TENANT(),
      ],
    )
    if (res.rows.length === 0) return { kind: "not_found" as const }
    return { kind: "ok" as const, item: shapeRow(res.rows[0]) }
  })
  if (!result) return UNAVAILABLE()
  if (result.kind === "not_partner") return NOT_PARTNER()
  if (result.kind === "not_found") {
    return NextResponse.json({ error: "Formulary item not found." }, { status: 404 })
  }
  return NextResponse.json({ ok: true, item: result.item })
}
