import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { authedEmail, authedSeller, sellerScopedRows } from "@/app/api/seller/returns/route"

export const dynamic = "force-dynamic"

// GET /api/seller/shipping — templates, carrier accounts, labels,
// exceptions, delivery promises. The designed stores are the seller_*
// tables (seller_shipping_templates, seller_carrier_accounts,
// seller_shipping_labels, seller_shipping_exceptions,
// seller_delivery_promises); the generic names the original feature
// tree's diagram used do not exist in the live schema — this route
// read them and so read nothing.
export async function GET(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const [templates, carriers, labels, exceptions, promises] = await Promise.all([
        sellerScopedRows(c, "seller_shipping_templates", sellerId),
        sellerScopedRows(c, "seller_carrier_accounts", sellerId),
        sellerScopedRows(c, "seller_shipping_labels", sellerId),
        sellerScopedRows(c, "seller_shipping_exceptions", sellerId),
        sellerScopedRows(c, "seller_delivery_promises", sellerId),
      ])
      return {
        // A template's service label is its service_level, falling back
        // to its carrier (the surface renders `service`, then `carrier`).
        templates: templates.rows.map((t: any) => ({
          ...t,
          service: t.service ?? t.service_level ?? t.carrier ?? null,
        })),
        // A carrier account's standing is its is_active flag (the
        // store carries no status column) — surface it in the shape
        // the carriers page renders, with the carrier name alongside.
        carriers: carriers.rows.map((c: any) => ({
          ...c,
          carrier_name: c.carrier_name ?? c.carrier ?? null,
          status: c.status ?? (c.is_active === false ? "inactive" : "active"),
        })),
        labels: labels.rows,
        exceptions: exceptions.rows,
        promises: promises.rows,
        tables: {
          seller_shipping_templates: templates.exists,
          seller_carrier_accounts: carriers.exists,
          seller_shipping_labels: labels.exists,
          seller_shipping_exceptions: exceptions.exists,
          seller_delivery_promises: promises.exists,
        },
      }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load shipping" },
      { status: 500 }
    )
  }
}

// POST /api/seller/shipping — { kind: "template" | "promise" | "carrier", ...fields }
// Writes the designed seller_* stores with their real columns:
// a template is (name, carrier, service_level, rate_type, base_rate,
// free_over, is_active); a delivery promise is (listing_id, region,
// promised_days) — the surface's handling + transit days are the two
// components of the promised delivery window, stored as their sum.
export async function POST(req: NextRequest) {
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const kind =
      body.kind === "promise" ? "promise" : body.kind === "carrier" ? "carrier" : "template"
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      if (kind === "carrier") {
        // Carrier-account connect (tree §7.2): the seller records
        // their own carrier account — the carrier and their account
        // reference with that carrier. No credentials are collected
        // or stored here; the reference is the account identifier the
        // seller holds with the carrier (account number / customer
        // id), and label buying itself still runs through the
        // platform's configured providers.
        const carrier = String(body.carrier || "").trim()
        if (!carrier) return { error: "A carrier is required.", status: 400 }
        const ins = await c.query(
          `INSERT INTO public.seller_carrier_accounts
             (tenant_id, seller_id, carrier, account_ref, is_active)
           VALUES ($1, $2::uuid, $3, $4, true)
           RETURNING id, carrier, account_ref, is_active, created_at`,
          [
            tenant,
            sellerId,
            carrier,
            typeof body.account_ref === "string" && body.account_ref.trim()
              ? body.account_ref.trim()
              : null,
          ],
        )
        return { ok: true, carrier: ins.rows[0] }
      }

      if (kind === "promise") {
        const meta = body.metadata && typeof body.metadata === "object" ? body.metadata : {}
        const handling = Number(meta.handling_days ?? body.handling_days)
        const transit = Number(meta.transit_days ?? body.transit_days)
        const promised =
          Number.isFinite(handling) || Number.isFinite(transit)
            ? Math.max(0, Math.trunc((Number.isFinite(handling) ? handling : 0) + (Number.isFinite(transit) ? transit : 0)))
            : Number.isFinite(Number(body.promised_days))
              ? Math.max(0, Math.trunc(Number(body.promised_days)))
              : null
        if (promised === null) {
          return { error: "A delivery promise needs handling and transit days.", status: 400 }
        }
        const ins = await c.query(
          `INSERT INTO public.seller_delivery_promises
             (tenant_id, seller_id, listing_id, region, promised_days)
           VALUES ($1, $2::uuid, $3::uuid, $4, $5)
           RETURNING id, promised_days, created_at`,
          [
            tenant,
            sellerId,
            typeof body.listing_id === "string" && body.listing_id ? body.listing_id : null,
            typeof body.region === "string" && body.region ? body.region : null,
            promised,
          ],
        )
        return { ok: true, promise: ins.rows[0] }
      }

      const name = String(body.name || "").trim()
      if (!name) return { error: "A template name is required.", status: 400 }
      const ins = await c.query(
        `INSERT INTO public.seller_shipping_templates
           (tenant_id, seller_id, name, carrier, service_level, rate_type, base_rate, free_over, is_active)
         VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, true)
         RETURNING id, name, carrier, service_level, created_at`,
        [
          tenant,
          sellerId,
          name,
          typeof body.carrier === "string" && body.carrier ? body.carrier : null,
          typeof body.service_level === "string" && body.service_level ? body.service_level : null,
          typeof body.rate_type === "string" && body.rate_type ? body.rate_type : null,
          Number.isFinite(Number(body.base_rate)) && body.base_rate !== undefined ? Number(body.base_rate) : null,
          Number.isFinite(Number(body.free_over)) && body.free_over !== undefined ? Number(body.free_over) : null,
        ],
      )
      return { ok: true, template: ins.rows[0] }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save" },
      { status: 500 }
    )
  }
}
