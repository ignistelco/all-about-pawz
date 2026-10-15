import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { brandGate } from "@/lib/sellers/brand-gate"

export const dynamic = "force-dynamic"

async function getSellerId(c: any, tenant: string, email: string) {
  const r = await c.query(
    `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
    [tenant, email]
  )
  return r.rows[0]?.id || null
}

function authed(req: NextRequest) {
  return cookies().then(async (store) => {
    const token = store.get(SESSION_COOKIE_NAME)?.value
    const payload = verifySessionToken(token)
    if (!payload) return null
    return (payload as any).email || ""
  })
}

// GET /api/seller/products/[id]
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const email = await authed(req)
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }
      const { rows } = await c.query(
        `SELECT ci.id, ci.name, ci.metadata,
                COALESCE((SELECT price FROM public.commerce_prices
                          WHERE catalog_item_id = ci.id ORDER BY valid_from DESC LIMIT 1), 0)::int AS price_cents
           FROM public.commerce_catalog_items ci
          WHERE ci.id = $1 AND ci.metadata->>'seller_id' = $2 LIMIT 1`,
        [id, sellerId]
      )
      if (!rows[0]) return { error: "Product not found", status: 404 }
      return { product: rows[0] }
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error) return NextResponse.json(out, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json({ error: "Failed to load product" }, { status: 500 })
  }
}

// PATCH /api/seller/products/[id]
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const email = await authed(req)
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    const tenant = TENANT_ID()
    const body = await req.json().catch(() => ({}))

    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      // Verify ownership
      const own = await c.query(
        `SELECT id, metadata FROM public.commerce_catalog_items
          WHERE id = $1 AND metadata->>'seller_id' = $2 LIMIT 1`,
        [id, sellerId]
      )
      if (!own.rows[0]) return { error: "Product not found", status: 404 }

      const meta = { ...(own.rows[0].metadata || {}) }
      if (body.description !== undefined) meta.description = body.description
      if (body.brand !== undefined) {
        // Brand gate (same rule as listing creation): moving a listing
        // under a registered brand requires an approved authorization.
        const gate = await brandGate(c, tenant, String(sellerId), String(body.brand || ""))
        if (gate.optOut && !gate.allowed) {
          // Brand opt-out refusal — overrides any seller authorization.
          return {
            error: gate.optOut.strength === "ever"
              ? `Brand opt-out: "${gate.brand?.name}" has opted out of being sold on this platform. A brand's opt-out overrides seller authorizations, so listings under this brand are not permitted.`
              : `Brand opt-out: "${gate.brand?.name}" may only be sold with the brand's own approval, and your authorization is ${gate.authorizationStatus || "not on file"}.`,
            status: 403,
          }
        }
        if (gate.governed && !gate.allowed) {
          return {
            error: `Brand authorization required: "${gate.brand?.name}" is a registered brand, and your authorization is ${gate.authorizationStatus || "not on file"}.`,
            status: 403,
          }
        }
        meta.brand = body.brand
      }

      await c.query(
        `UPDATE public.commerce_catalog_items
            SET name = COALESCE($3, name), metadata = $4, updated_at = now()
          WHERE id = $1 AND tenant_id = $2`,
        [id, tenant, body.name?.trim() || null, JSON.stringify(meta)]
      )

      if (body.price_cents !== undefined && body.price_cents >= 0) {
        await c.query(
          `INSERT INTO public.commerce_prices (tenant_id, catalog_item_id, price, valid_from)
           VALUES ($1, $2, $3, now())`,
          [tenant, id, body.price_cents]
        )
      }
      return { ok: true }
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error) return NextResponse.json(out, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json({ error: "Failed to update product" }, { status: 500 })
  }
}
