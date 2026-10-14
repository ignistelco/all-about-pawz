import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// B4 Brand Registry — one brand's detail (Admin tree §B4). Read-only by
// design: authorization DECISIONS are M2's seat (/admin/sellers/
// verification, which stamps reviewed_by/reviewed_at and notifies the
// seller on rejection); this face shows the brand's full recorded state —
// registry fields, its authorization population with the sellers holding
// them, and its live listing footprint — so a reviewer deciding at M2 or
// verifying an opt-out claim works from the whole record.
//
// Footprint attribution is exact brand-NAME text (seller_listings.brand /
// commerce_catalog_items.brand — neither store carries a brand_id; see the
// list route's header census). Duplicate registry names share the
// name-attributed footprint; the response names that when it applies.
//
// Opt-out: no opt-out store exists (all-schema census, 2026-10-14), so the
// optOut block reports the recorded state — none — and is never dressed
// up. Claims intake is the public /brand-opt-out page, filed to the
// Support Desk for human verification.
// ---------------------------------------------------------------------------

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const denied = await requireModuleApi("sellers", "read")
  if (denied) return denied
  const { id } = await ctx.params
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid brand id" }, { status: 400 })
  }
  const tenant = resolveTenantId(req)

  const out = await withPg(async (c) => {
    const brandRes = await c.query(
      `SELECT id::text AS id, tenant_id::text AS tenant_id, name, slug,
              description, logo_url, website, pricing_tier, wholesale_confirmed,
              owner_seller_id::text AS owner_seller_id, status,
              published_at::text AS published_at,
              created_at::text AS created_at, updated_at::text AS updated_at
         FROM public.brands
        WHERE id = $1::uuid AND tenant_id = $2`,
      [id, tenant],
    )
    const brand = brandRes.rows[0] as Record<string, unknown> | undefined
    if (!brand) return { notFound: true as const }

    const name = String(brand.name)

    const authRes = await c.query(
      `SELECT a.id::text AS id, a.seller_id::text AS seller_id,
              s.display_name AS seller_name, s.status AS seller_status,
              s.seller_type AS seller_type,
              a.authorization_type, a.evidence_url, a.status,
              a.valid_from::text AS valid_from, a.valid_until::text AS valid_until,
              a.reviewed_by, a.reviewed_at::text AS reviewed_at,
              a.created_at::text AS created_at
         FROM public.seller_brand_authorizations a
         JOIN public.sellers s ON s.id = a.seller_id AND s.tenant_id = $2
        WHERE a.brand_id = $1::uuid
        ORDER BY a.created_at DESC`,
      [id, tenant],
    )

    const listingRes = await c.query(
      `SELECT l.id::text AS id, l.title, l.sku, l.status, l.suppression_reason,
              l.seller_id::text AS seller_id, s.display_name AS seller_name,
              l.created_at::text AS created_at
         FROM public.seller_listings l
         JOIN public.sellers s ON s.id = l.seller_id AND s.tenant_id = l.tenant_id
        WHERE l.tenant_id = $2 AND l.brand = $1
        ORDER BY l.created_at DESC
        LIMIT 100`,
      [name, tenant],
    )

    const catalogCountRes = await c.query(
      `SELECT count(*)::int AS n FROM public.commerce_catalog_items
        WHERE tenant_id = $2 AND brand = $1`,
      [name, tenant],
    )
    const catalogSampleRes = await c.query(
      `SELECT name, sku, active FROM public.commerce_catalog_items
        WHERE tenant_id = $2 AND brand = $1
        ORDER BY name ASC
        LIMIT 10`,
      [name, tenant],
    )

    const dupRes = await c.query(
      `SELECT count(*)::int AS n FROM public.brands
        WHERE tenant_id = $2 AND lower(name) = lower($1)`,
      [name, tenant],
    )
    const sameName = Number((dupRes.rows[0] as { n: number }).n)

    return {
      brand: {
        id: brand.id,
        name: brand.name,
        slug: brand.slug,
        description: brand.description ?? null,
        logoUrl: brand.logo_url ?? null,
        website: brand.website ?? null,
        pricingTier: brand.pricing_tier ?? null,
        wholesaleConfirmed: brand.wholesale_confirmed ?? false,
        ownerSellerId: brand.owner_seller_id ?? null,
        status: brand.status,
        publishedAt: brand.published_at ?? null,
        createdAt: brand.created_at,
        updatedAt: brand.updated_at,
      },
      authorizations: (
        authRes.rows as Record<string, unknown>[]
      ).map((a) => ({
        id: a.id,
        sellerId: a.seller_id,
        seller: a.seller_name ?? "—",
        sellerStatus: a.seller_status,
        sellerType: a.seller_type,
        authorizationType: a.authorization_type,
        evidenceUrl: a.evidence_url ?? null,
        status: a.status,
        validFrom: a.valid_from ?? null,
        validUntil: a.valid_until ?? null,
        reviewedBy: a.reviewed_by ?? null,
        reviewedAt: a.reviewed_at ?? null,
        createdAt: a.created_at,
      })),
      footprint: {
        attribution:
          "Listings and catalog items are attributed by exact brand-name text — neither store carries a brand_id.",
        sameNameBrands: sameName,
        listings: (
          listingRes.rows as Record<string, unknown>[]
        ).map((l) => ({
          id: l.id,
          title: l.title,
          sku: l.sku,
          status: l.status,
          suppressionReason: l.suppression_reason || null,
          sellerId: l.seller_id,
          seller: l.seller_name ?? "—",
          createdAt: l.created_at,
        })),
        catalogItems: Number(
          (catalogCountRes.rows[0] as { n: number }).n,
        ),
        catalogSample: (
          catalogSampleRes.rows as Record<string, unknown>[]
        ).map((ci) => ({
          name: ci.name,
          sku: ci.sku,
          active: ci.active,
        })),
      },
      optOut: {
        established: false,
        recordedState: null as string | null,
        note:
          "No opt-out is recorded for this brand. The opt-out list is not yet established (no record store exists); claims filed on the public page arrive as Support Desk cases and are verified by the platform team before any block applies.",
      },
      decisionsSeat:
        "Authorization decisions (approve/reject) are recorded at the verification desk: /admin/sellers/verification",
    }
  })

  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  if ("notFound" in out) {
    return NextResponse.json({ error: "Brand not found" }, { status: 404 })
  }
  return NextResponse.json(out)
}
