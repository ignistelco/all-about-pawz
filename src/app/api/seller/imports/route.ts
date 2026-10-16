import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { brandGate } from "@/lib/sellers/brand-gate";
import {
  ensureSellerListingRow,
  ensureSellerInventoryRow,
} from "@/lib/sellers/inventory-entrance";
import type { SellerQueryFn } from "@/lib/sellers/attribution";

export const dynamic = "force-dynamic";

// GET /api/seller/imports — the seller's catalog import history
// (seller_catalog_imports).
export async function GET() {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { sellerId } = sc.ctx;
    const out = await withPg(async (c) => ({
      imports: await scopedRows(c, "seller_catalog_imports", sellerId),
    }));
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load imports" },
      { status: 500 },
    );
  }
}

interface ImportRow {
  name?: unknown;
  title?: unknown;
  price?: unknown;
  price_cents?: unknown;
  brand?: unknown;
  sku?: unknown;
  gtin?: unknown;
  upc?: unknown;
  stock?: unknown;
  description?: unknown;
}

const MAX_ROWS = 200;

// POST /api/seller/imports — bulk-create listings from spreadsheet rows.
// Access: bulk import is a GRANTED capability (seller_capabilities
// .can_bulk_import, the seller.bulk_import action toggle from the admin
// Users editor) — OR the seller is still onboarding (status 'applied')
// and the run comes from the onboarding wizard (source 'onboarding'):
// a new seller brings their starting catalog in as part of onboarding.
// Per-row rules, in order:
//  1. Brand gate — a row whose brand is in the platform registry needs
//     the seller's approved authorization for that brand, else the row
//     is refused with the reason (no authorization, no listing).
//  2. Canonical match — the catalog is canonical (Sunny's no-Amazon
//     principle): a row that matches a product the catalog already
//     carries — exact SKU, else exact brand + name — does NOT spawn a
//     competing duplicate. The seller's offer attaches to the existing
//     product as a governed listing (seller_listings.product_id) at
//     the seller's price, pending review, and the row reports as
//     "matched". The canonical catalog carries no GTIN column, so a
//     row's GTIN is recorded on the seller's listing, never used as a
//     match key.
//  3. Otherwise the row creates the product exactly like a single
//     listing submission: seller-attributed, pending review.
// The run is recorded in seller_catalog_imports with real counts.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const filename = typeof body.filename === "string" ? body.filename : "spreadsheet.csv";
    const source = body.source === "onboarding" ? "onboarding" : "spreadsheet";
    const rows = Array.isArray(body.rows) ? (body.rows as ImportRow[]) : [];
    if (rows.length === 0) {
      return NextResponse.json({ error: "No rows supplied" }, { status: 400 });
    }
    if (rows.length > MAX_ROWS) {
      return NextResponse.json(
        { error: `Import is limited to ${MAX_ROWS} rows per file` },
        { status: 400 },
      );
    }

    const out = await withPg(async (c) => {
      const capRes = await c.query(
        `SELECT can_bulk_import FROM public.seller_capabilities
          WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
        [tenant, sellerId],
      );
      const capable = (capRes.rows[0] as { can_bulk_import?: boolean } | undefined)
        ?.can_bulk_import;
      const onboardingRun =
        source === "onboarding" &&
        String((seller as Record<string, unknown>).status || "").toLowerCase() === "applied";
      if (!capable && !onboardingRun) return { forbidden: true as const };

      const impIns = await c.query(
        `INSERT INTO public.seller_catalog_imports
           (tenant_id, seller_id, filename, source, status, total_rows)
         VALUES ($1, $2::uuid, $3, $4, 'processing', $5)
         RETURNING id`,
        [tenant, sellerId, filename, source, rows.length],
      );
      const importId = (impIns.rows[0] as { id: string }).id;

      let created = 0;
      const matched: { row: number; product_id: string; product_name: string; matched_by: string }[] = [];
      const errors: { row: number; error: string }[] = [];

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const name = String(r.name ?? r.title ?? "").trim();
        if (!name) {
          errors.push({ row: i + 1, error: "Missing product name" });
          continue;
        }
        const brand = typeof r.brand === "string" ? r.brand.trim() : "";
        const sku = typeof r.sku === "string" ? r.sku.trim() : "";
        const gtin =
          typeof r.gtin === "string" ? r.gtin.trim() : typeof r.upc === "string" ? r.upc.trim() : "";
        const priceCents =
          typeof r.price_cents === "number"
            ? Math.round(r.price_cents)
            : Math.round((Number(r.price) || 0) * 100);
        const stock = Number.isFinite(Number(r.stock)) ? Math.max(0, Math.trunc(Number(r.stock))) : 0;
        try {
          // 1. Brand gate.
          const gate = await brandGate(c, tenant, sellerId, brand);
          if (gate.optOut && !gate.allowed) {
            // Brand opt-out refusal — overrides any seller authorization.
            errors.push({
              row: i + 1,
              error: gate.optOut.strength === "ever"
                ? `Brand opt-out: "${gate.brand?.name}" has opted out of being sold on this platform. A brand's opt-out overrides seller authorizations, so listings under this brand are not permitted. This row was not imported.`
                : `Brand opt-out: "${gate.brand?.name}" may only be sold with the brand's own approval, and your authorization is ${gate.authorizationStatus || "not on file"}. This row was not imported.`,
            });
            continue;
          }
          if (gate.governed && !gate.allowed) {
            errors.push({
              row: i + 1,
              error: `Brand authorization required: "${gate.brand?.name}" is a registered brand, and your authorization is ${gate.authorizationStatus || "not on file"}. This row was not imported.`,
            });
            continue;
          }

          // 2. Canonical match — exact SKU first, then exact brand+name
          // (the catalog item's brand is its real column, falling back
          // to the metadata brand the listing writers stamp).
          let match: { id: string; name: string; matched_by: string } | null = null;
          if (sku) {
            const m = await c.query(
              `SELECT id, name FROM public.commerce_catalog_items
                WHERE tenant_id = $1 AND sku <> '' AND LOWER(sku) = LOWER($2)
                ORDER BY created_at ASC LIMIT 1`,
              [tenant, sku],
            );
            if (m.rows[0]) match = { ...(m.rows[0] as { id: string; name: string }), matched_by: "sku" };
          }
          if (!match && brand) {
            const m = await c.query(
              `SELECT id, name FROM public.commerce_catalog_items
                WHERE tenant_id = $1
                  AND LOWER(COALESCE(NULLIF(brand, ''), metadata->>'brand', '')) = LOWER($2)
                  AND LOWER(name) = LOWER($3)
                ORDER BY created_at ASC LIMIT 1`,
              [tenant, brand, name],
            );
            if (m.rows[0]) match = { ...(m.rows[0] as { id: string; name: string }), matched_by: "brand_name" };
          }

          if (match) {
            // Attach, never duplicate: the seller's offer lands on the
            // existing product as their governed listing. This goes
            // through the SAME entrance as every other creation path —
            // the old blind INSERT here was the one broken leg of the
            // §3 entrance: it wrote sku as NULL (seller_listings.sku
            // is NOT NULL, so a brand+name match on a SKU-less row
            // errored out with no listing and no inventory), and it
            // inserted a fresh seller_listings row on every re-import
            // of the same product instead of ensuring the one record.
            // The attach IS this row's listing creation, so an
            // entrance failure is reported as the row's error rather
            // than a false "matched".
            const q: SellerQueryFn = async (sql, params) =>
              (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[];
            const listing = await ensureSellerListingRow(q, {
              tenantId: tenant,
              sellerId,
              productId: match.id,
              sku,
              title: name,
              description: typeof r.description === "string" ? r.description : null,
              brand: brand || null,
              gtin: gtin || null,
              priceDollars: priceCents > 0 ? priceCents / 100 : null,
              stock,
              status: "pending_review",
            });
            // Inventory entrance (tree §3): the attached listing gets
            // its seller_inventory row at the imported stock, so the
            // stock editor / low-stock / movements loop has its row
            // from the moment the listing exists.
            await ensureSellerInventoryRow(q, {
              tenantId: tenant,
              sellerId,
              listingId: listing.listingId,
              sku,
              initialAvailable: stock,
            });
            matched.push({ row: i + 1, product_id: match.id, product_name: match.name, matched_by: match.matched_by });
            continue;
          }

          // 3. New product — the existing creation path, unchanged.
          const slug =
            name
              .toLowerCase()
              .trim()
              .replace(/[^a-z0-9\s-]/g, "")
              .replace(/[\s_]+/g, "-")
              .replace(/-+/g, "-")
              .substring(0, 120) || `item-${i + 1}`;
          const ins = await c.query(
            `INSERT INTO public.commerce_catalog_items (tenant_id, sku, name, metadata)
             VALUES ($1, $2, $3, $4)
             RETURNING id`,
            [
              tenant,
              sku,
              name,
              JSON.stringify({
                slug,
                seller_id: sellerId,
                brand: typeof r.brand === "string" ? r.brand : "",
                sku: typeof r.sku === "string" ? r.sku : "",
                description: typeof r.description === "string" ? r.description : "",
                status: "pending_review",
                import_id: importId,
              }),
            ],
          );
          const itemId = (ins.rows[0] as { id: string }).id;
          if (priceCents > 0) {
            // price_list_id is NOT NULL with no default (live-
            // verified): name the tenant's active RETAIL list, the
            // list every live price row carries — omitting it made
            // every priced import row fail.
            await c.query(
              `INSERT INTO public.commerce_prices (tenant_id, price_list_id, catalog_item_id, price, valid_from)
               VALUES ($1,
                       (SELECT id FROM public.commerce_price_lists
                         WHERE tenant_id = $1 AND code = 'RETAIL' AND active = true LIMIT 1),
                       $2, $3, now())`,
              [tenant, itemId, priceCents],
            );
          }
          // Inventory entrance (tree §3): the new listing gets its
          // governed listing record and its seller_inventory row at the
          // imported stock — same entrance as a single listing creation.
          try {
            const q: SellerQueryFn = async (sql, params) =>
              (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[];
            const listing = await ensureSellerListingRow(q, {
              tenantId: tenant,
              sellerId,
              productId: itemId,
              sku,
              title: name,
              description: typeof r.description === "string" ? r.description : null,
              brand: brand || null,
              priceDollars: priceCents > 0 ? priceCents / 100 : null,
              stock,
              status: "pending_review",
            });
            await ensureSellerInventoryRow(q, {
              tenantId: tenant,
              sellerId,
              listingId: listing.listingId,
              sku,
              initialAvailable: stock,
            });
          } catch (e) {
            console.error(
              "[seller/imports] inventory entrance failed (created row):",
              e instanceof Error ? e.message : e,
            );
          }
          created++;
        } catch (e) {
          errors.push({
            row: i + 1,
            error: e instanceof Error ? e.message : "Insert failed",
          });
        }
      }

      const success = created + matched.length;
      await c.query(
        `UPDATE public.seller_catalog_imports
            SET status = $1, success_rows = $2, error_count = $3, updated_at = now()
          WHERE id = $4::uuid`,
        [errors.length === 0 ? "completed" : "completed_with_errors", success, errors.length, importId],
      );

      return { importId, total: rows.length, success, created, matched, errors };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("forbidden" in out) {
      return NextResponse.json(
        { error: "Bulk import isn't enabled for this seller account." },
        { status: 403 },
      );
    }
    return NextResponse.json({ ok: true, ...out }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to run import" },
      { status: 500 },
    );
  }
}
