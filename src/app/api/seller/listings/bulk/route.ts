import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { brandGate } from "@/lib/sellers/brand-gate";
import {
  composeBulkCsv,
  parseBulkCsv,
  validateBulkRow,
  type BulkListingUpdate,
} from "@/lib/sellers/bulk-csv";
import { ensureSellerInventoryRow } from "@/lib/sellers/inventory-entrance";
import { mirrorStockToPublic } from "@/lib/sellers/stock-bridge";
import { bustPublicShopFaces } from "@/lib/sellers/public-bust";
import type { SellerQueryFn } from "@/lib/sellers/attribution";

export const dynamic = "force-dynamic";

// GET /api/seller/listings/bulk — §2.2 CSV EXPORT of the caller's own
// listings. Real rows from seller_listings (the governed listing store),
// composed server-side in the shared bulk column contract — never a
// client-side fabrication. An account with no listings exports the
// header row alone, which is also the import template.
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
      const { rows } = await c.query(
        `SELECT id::text AS listing_id, product_id::text AS product_id,
                COALESCE(sku, '') AS sku, COALESCE(title, '') AS title,
                COALESCE(description, '') AS description,
                COALESCE(brand, '') AS brand, COALESCE(gtin, '') AS gtin,
                price, stock, COALESCE(status, '') AS status
           FROM public.seller_listings
          WHERE tenant_id = $1 AND seller_id = $2::uuid
          ORDER BY title ASC, created_at ASC
          LIMIT 500`,
        [tenant, sellerId],
      );
      return rows as Record<string, unknown>[];
    });
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return new NextResponse(composeBulkCsv(out), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="listings-export.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to export listings" },
      { status: 500 },
    );
  }
}

interface RowError {
  row: number;
  errors: string[];
}

// POST /api/seller/listings/bulk — §2.2 CSV IMPORT (bulk edit of the
// caller's own listings). Accepts the raw CSV either as multipart form
// field "file" or as JSON { csv, filename }.
//
// Per-row contract:
//  1. The row is validated whole (lib/sellers/bulk-csv.ts: identity,
//     required title, prohibited ad copy from listing-quality.ts,
//     price/stock sanity, seller-settable states). Any failure rejects
//     the row — it is reported, never silently dropped, never applied.
//  2. A valid row applies inside its OWN transaction: the governed
//     listing row, the inventory row (+ movement ledger entry when the
//     stock value actually changes, the stock editor's own pattern),
//     and the storefront mirror on commerce_catalog_items /
//     commerce_prices when the listing carries a product. Any failure
//     rolls the whole row back — a row is never half-applied.
//  3. A brand change runs the same brand gate as the listing editor.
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
    const { tenant, sellerId } = sc.ctx;

    let csvText = "";
    let filename = "listings-bulk.csv";
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData().catch(() => null);
      const file = form?.get("file");
      if (file && typeof file === "object" && "text" in file) {
        csvText = await (file as File).text();
        filename = (file as File).name || filename;
      }
    } else {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.csv === "string") csvText = body.csv;
      if (typeof body.filename === "string" && body.filename) filename = body.filename;
    }
    if (!csvText.trim()) {
      return NextResponse.json({ error: "No CSV content supplied" }, { status: 400 });
    }

    const parsed = parseBulkCsv(csvText);
    if ("error" in parsed) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const headers = new Set(parsed.headers);

    const out = await withPg(async (c) => {
      const impIns = await c.query(
        `INSERT INTO public.seller_catalog_imports
           (tenant_id, seller_id, filename, source, status, total_rows)
         VALUES ($1, $2::uuid, $3, 'bulk_csv', 'processing', $4)
         RETURNING id`,
        [tenant, sellerId, filename, parsed.rows.length],
      );
      const importId = (impIns.rows[0] as { id: string }).id;

      const updated: { row: number; listing_id: string; title: string }[] = [];
      const errors: RowError[] = [];

      for (let i = 0; i < parsed.rows.length; i++) {
        const rowNo = i + 2; // the header is file row 1
        const verdict = validateBulkRow(parsed.rows[i], headers);
        if (!verdict.ok) {
          errors.push({ row: rowNo, errors: verdict.errors });
          continue;
        }
        const upd: BulkListingUpdate = verdict.update;
        try {
          await c.query("BEGIN");

          const found = upd.listingId
            ? await c.query(
                `SELECT id, product_id, sku, title, brand, stock
                   FROM public.seller_listings
                  WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
                  LIMIT 1`,
                [tenant, sellerId, upd.listingId],
              )
            : await c.query(
                `SELECT id, product_id, sku, title, brand, stock
                   FROM public.seller_listings
                  WHERE tenant_id = $1 AND seller_id = $2::uuid AND LOWER(sku) = LOWER($3)
                  ORDER BY created_at ASC LIMIT 1`,
                [tenant, sellerId, upd.sku ?? ""],
              );
          const listing = found.rows[0] as
            | { id: string; product_id: string | null; sku: string | null; title: string | null; brand: string | null; stock: number | null }
            | undefined;
          if (!listing) {
            await c.query("ROLLBACK");
            errors.push({
              row: rowNo,
              errors: [
                upd.listingId
                  ? `No listing of yours has id ${upd.listingId}`
                  : `No listing of yours has SKU "${upd.sku}"`,
              ],
            });
            continue;
          }

          // Brand gate, only when the row actually moves the listing
          // under a different brand (the listing editor's own rule).
          if (
            upd.fields.brand !== undefined &&
            (upd.fields.brand || "") !== (listing.brand || "")
          ) {
            const gate = await brandGate(c, tenant, sellerId, upd.fields.brand || "");
            if (gate.optOut && !gate.allowed) {
              await c.query("ROLLBACK");
              errors.push({
                row: rowNo,
                errors: [
                  gate.optOut.strength === "ever"
                    ? `Brand opt-out: "${gate.brand?.name}" has opted out of being sold on this platform. A brand's opt-out overrides seller authorizations, so listings under this brand are not permitted.`
                    : `Brand opt-out: "${gate.brand?.name}" may only be sold with the brand's own approval, and your authorization is ${gate.authorizationStatus || "not on file"}.`,
                ],
              });
              continue;
            }
            if (gate.governed && !gate.allowed) {
              await c.query("ROLLBACK");
              errors.push({
                row: rowNo,
                errors: [
                  `Brand authorization required: "${gate.brand?.name}" is a registered brand, and your authorization is ${gate.authorizationStatus || "not on file"}.`,
                ],
              });
              continue;
            }
          }

          // The governed listing row.
          const sets: string[] = [];
          const params: unknown[] = [tenant, sellerId, listing.id];
          const addSet = (col: string, value: unknown) => {
            params.push(value);
            sets.push(`${col} = $${params.length}`);
          };
          if (upd.fields.title !== undefined) addSet("title", upd.fields.title);
          if (upd.fields.description !== undefined) addSet("description", upd.fields.description);
          if (upd.fields.brand !== undefined) addSet("brand", upd.fields.brand);
          if (upd.fields.gtin !== undefined) addSet("gtin", upd.fields.gtin);
          if (upd.fields.price !== undefined) addSet("price", upd.fields.price);
          if (upd.fields.stock !== undefined) addSet("stock", upd.fields.stock);
          if (upd.fields.status !== undefined) addSet("status", upd.fields.status);
          if (sets.length > 0) {
            await c.query(
              `UPDATE public.seller_listings
                  SET ${sets.join(", ")}, updated_at = now()
                WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid`,
              params,
            );
          }

          // Stock: the inventory row follows the listing's stock, with a
          // movement entry when the quantity actually changes (the
          // stock editor's pattern); a listing with no inventory row
          // yet gets its entrance row at the imported quantity.
          if (upd.fields.stock !== undefined) {
            const invRes = await c.query(
              `SELECT id, available FROM public.seller_inventory
                WHERE tenant_id = $1 AND seller_id = $2::uuid AND listing_id = $3::uuid
                LIMIT 1`,
              [tenant, sellerId, listing.id],
            );
            const inv = invRes.rows[0] as { id: string; available: number } | undefined;
            if (inv) {
              const before = Number(inv.available) || 0;
              if (before !== upd.fields.stock) {
                await c.query(
                  `UPDATE public.seller_inventory SET available = $1, updated_at = now()
                    WHERE id = $2::uuid`,
                  [upd.fields.stock, inv.id],
                );
                await c.query(
                  `INSERT INTO public.seller_inventory_movements
                     (tenant_id, seller_id, listing_id, sku, movement_type, quantity, notes)
                   VALUES ($1, $2::uuid, $3::uuid, $4, 'adjustment', $5, $6)`,
                  [
                    tenant,
                    sellerId,
                    listing.id,
                    String(listing.sku ?? ""),
                    upd.fields.stock - before,
                    `Stock set by bulk CSV import: ${before} → ${upd.fields.stock}`,
                  ],
                );
              }
            } else {
              const q: SellerQueryFn = async (sql, p) =>
                (await c.query(sql, p as unknown[])).rows as Record<string, unknown>[];
              await ensureSellerInventoryRow(q, {
                tenantId: tenant,
                sellerId,
                listingId: String(listing.id),
                sku: String(listing.sku ?? ""),
                initialAvailable: upd.fields.stock,
              });
            }
            // Public stock bridge: the variant flag every public
            // stock read derives from follows the seller's quantity.
            await mirrorStockToPublic(c, tenant, String(listing.id), upd.fields.stock);
          }

          // Storefront mirror: the catalog item the shoppers see follows
          // the governed record (name, status/brand/description stamp,
          // and a new price row when the price changed — the editor's
          // own write shapes).
          if (listing.product_id) {
            const metaRes = await c.query(
              `SELECT metadata FROM public.commerce_catalog_items
                WHERE id = $1::uuid AND tenant_id = $2
                  AND metadata->>'seller_id' = $3
                LIMIT 1`,
              [listing.product_id, tenant, sellerId],
            );
            if (metaRes.rows[0]) {
              const meta = { ...((metaRes.rows[0] as { metadata: Record<string, unknown> }).metadata || {}) };
              if (upd.fields.description !== undefined) meta.description = upd.fields.description ?? "";
              if (upd.fields.brand !== undefined) meta.brand = upd.fields.brand ?? "";
              if (upd.fields.status !== undefined) meta.status = upd.fields.status;
              await c.query(
                `UPDATE public.commerce_catalog_items
                    SET name = COALESCE($3, name), metadata = $4, updated_at = now()
                  WHERE id = $1::uuid AND tenant_id = $2`,
                [
                  listing.product_id,
                  tenant,
                  upd.fields.title ?? null,
                  JSON.stringify(meta),
                ],
              );
              if (upd.fields.price !== undefined) {
                // price_list_id is NOT NULL with no default (live-
                // verified): name the tenant's active RETAIL list —
                // omitting it rolled back every priced bulk row.
                await c.query(
                  `INSERT INTO public.commerce_prices (tenant_id, price_list_id, catalog_item_id, price, valid_from)
                   VALUES ($1,
                           (SELECT id FROM public.commerce_price_lists
                             WHERE tenant_id = $1 AND code = 'RETAIL' AND active = true LIMIT 1),
                           $2::uuid, $3, now())`,
                  // commerce_prices.price is DOLLARS (upd.fields.price
                  // already is) — writing cents here priced the shop 100×.
                  [tenant, listing.product_id, upd.fields.price],
                );
              }
            }
          }

          await c.query("COMMIT");
          updated.push({
            row: rowNo,
            listing_id: String(listing.id),
            title: upd.fields.title ?? String(listing.title ?? ""),
          });
        } catch (e) {
          await c.query("ROLLBACK").catch(() => {});
          errors.push({
            row: rowNo,
            errors: [e instanceof Error ? e.message : "Apply failed; the row was rolled back"],
          });
        }
      }

      await c.query(
        `UPDATE public.seller_catalog_imports
            SET status = $1, success_rows = $2, error_count = $3, updated_at = now()
          WHERE id = $4::uuid`,
        [
          errors.length === 0 ? "completed" : "completed_with_errors",
          updated.length,
          errors.length,
          importId,
        ],
      );

      return { importId, total: parsed.rows.length, updated, errors };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    // Rows that landed changed the public store (title, price, stock,
    // status): bust the shop faces once for the run.
    if (out.updated.length > 0) bustPublicShopFaces();
    return NextResponse.json({ ok: true, ...out }, { status: 200 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to run bulk import" },
      { status: 500 },
    );
  }
}
