import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { buildFixQueue } from "@/lib/sellers/listing-quality";

export const dynamic = "force-dynamic";

// GET /api/seller/catalog — the seller-side catalog governance record
// (data graph B): the review-queue view of their listings in
// seller_listings — including suppression_reason (B2: a suppressed listing
// and its reason must be visible to the seller) and health_score (listing
// quality) — plus variant groups, listing media, the tenant category tree
// with the seller's category permissions/approvals (B3), brand
// authorizations (B4), catalog import history, and their product feed
// items. The storefront listing editor itself runs on
// /api/seller/products (commerce_catalog_items); this route serves the
// governed seller_* record around it. It also serves the listing-quality
// record (latest listing_quality KPI snapshot + the completeness fix
// queue + insights) and the suppressed-listings set, whose store is the
// recorded suppression_reason on the listing itself.
export async function GET() {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [
        listings,
        variantGroups,
        categoryPermissions,
        imports,
        brandsRaw,
        feedItems,
        insights,
      ] = await Promise.all([
        scopedRows(c, "seller_listings", sellerId),
        scopedRows(c, "seller_variant_groups", sellerId),
        scopedRows(c, "seller_category_permissions", sellerId),
        scopedRows(c, "seller_catalog_imports", sellerId),
        scopedRows(c, "seller_brand_authorizations", sellerId),
        scopedRows(c, "seller_feed_items", sellerId),
        scopedRows(c, "seller_insights", sellerId),
      ]);

      // Brand authorizations carry brand_id — resolve display names from
      // the brands registry so surfaces never render a bare uuid.
      const brands = brandsRaw as Record<string, unknown>[];
      const brandIds = brands
        .map((b) => b.brand_id)
        .filter((v): v is string => typeof v === "string");
      if (brandIds.length > 0) {
        const names = await c.query(
          `SELECT id, name FROM public.brands WHERE id = ANY($1::uuid[])`,
          [brandIds],
        );
        const byId = new Map(
          (names.rows as { id: string; name: string }[]).map((r) => [r.id, r.name]),
        );
        for (const b of brands) {
          b.brand_name = byId.get(String(b.brand_id)) || null;
        }
      }

      const listingIds = listings
        .map((l) => (l as Record<string, unknown>).id)
        .filter((v): v is string => typeof v === "string");

      const [mediaRes, categoriesRes, approvalsRes] = await Promise.all([
        listingIds.length
          ? c.query(
              `SELECT id, listing_id, url, alt_text, sort_order, is_primary, created_at
                 FROM public.seller_listing_media
                WHERE tenant_id = $1 AND listing_id = ANY($2::uuid[])
                ORDER BY sort_order ASC`,
              [tenant, listingIds],
            )
          : Promise.resolve({ rows: [] as unknown[] }),
        c.query(
          // The category tree is taxonomy_nodes — the ONE category system.
          // This read used to serve public.seller_catalog_categories, a
          // twin store with ZERO rows, so the seller categories page and
          // picker always rendered empty. is_active derives from the
          // node's publish status (published = listable).
          `SELECT id, parent_id, name, slug, sort_order,
                  (status = 'published') AS is_active
             FROM public.taxonomy_nodes
            WHERE tenant_id = $1
            ORDER BY sort_order ASC, name ASC`,
          [tenant],
        ),
        c.query(
          `SELECT seller_id, node_id, status, reviewed_at
             FROM public.seller_category_approvals
            WHERE seller_id = $1::uuid
            ORDER BY reviewed_at DESC NULLS LAST`,
          [sellerId],
        ),
      ]);

      // Listing quality (original tree: /seller/catalog/quality reads
      // kpi_snapshots (listing_quality) + insights): the seller's latest
      // recorded listing_quality KPI against its definition's target.
      const kpiRes = await c.query(
        `SELECT s.value, s.snapshot_date::text AS snapshot_date,
                d.name, d.target, d.threshold, d.unit
           FROM public.seller_kpi_snapshots s
           LEFT JOIN public.seller_kpi_definitions d
             ON d.tenant_id = s.tenant_id AND d.key = s.kpi_key
          WHERE s.tenant_id = $1 AND s.seller_id = $2::uuid
            AND s.kpi_key = 'listing_quality'
          ORDER BY s.snapshot_date DESC, s.created_at DESC
          LIMIT 1`,
        [tenant, sellerId],
      );

      // Suppressions (both trees name the same store: the recorded reason
      // on the listing — listings.suppression_reason): the seller's
      // suppressed listings, served as their own set so the suppression
      // surface reads the store, not a guess over a page of listings.
      const suppressedRes = await c.query(
        `SELECT id, title, sku, price, status, suppression_reason, updated_at
           FROM public.seller_listings
          WHERE tenant_id = $1 AND seller_id = $2::uuid
            AND suppression_reason IS NOT NULL AND suppression_reason <> ''
          ORDER BY updated_at DESC`,
        [tenant, sellerId],
      );

      // The fix queue: completeness issues derived from the listings' own
      // stored fields + their stored media (see lib/sellers/listing-quality).
      const mediaByListing = new Map<string, number>();
      for (const m of mediaRes.rows as Record<string, unknown>[]) {
        const key = String(m.listing_id ?? "");
        if (key) mediaByListing.set(key, (mediaByListing.get(key) ?? 0) + 1);
      }

      return {
        listings,
        variantGroups,
        media: mediaRes.rows,
        categories: categoriesRes.rows,
        categoryPermissions,
        categoryApprovals: approvalsRes.rows,
        imports,
        brands,
        feedItems,
        insights,
        qualityKpi: kpiRes.rows[0] || null,
        suppressedListings: suppressedRes.rows,
        listingIssues: buildFixQueue(
          listings as Record<string, unknown>[],
          mediaByListing,
        ),
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load catalog" },
      { status: 500 },
    );
  }
}
