import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { computeReplenishmentRecommendations } from "@/lib/sellers/replenishment";
import type { SellerQueryFn } from "@/lib/sellers/attribution";
import { notifySeller } from "@/lib/sellers/notify";
import { bustPublicShopFaces } from "@/lib/sellers/public-bust";
import { mirrorStockToPublic } from "@/lib/sellers/stock-bridge";

export const dynamic = "force-dynamic";

// Low-stock threshold (§C.7): the seller's own setting from
// seller_inventory_settings (migration 20261131), falling back to the
// platform default of 5 when no row exists (or the table read fails).
export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function sellerLowStockThreshold(c: any, tenant: string, sellerId: string): Promise<number> {
  try {
    const r = await c.query(
      `SELECT low_stock_threshold FROM public.seller_inventory_settings
        WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
      [tenant, sellerId],
    );
    const v = Number(r.rows[0]?.low_stock_threshold);
    return Number.isFinite(v) && v >= 0 ? Math.trunc(v) : DEFAULT_LOW_STOCK_THRESHOLD;
  } catch {
    return DEFAULT_LOW_STOCK_THRESHOLD;
  }
}

// Low-stock crossing notice (comms layer): the replenishment
// computation's `created` count is exactly the crossing event — SKUs
// that just fell to/below the seller's threshold and were not already
// flagged (refreshes of open recommendations never re-notify; a
// restock resolves the recommendation, so a later re-crossing is a
// new event). Event "listings": the preference model's fixed buckets
// carry no inventory toggle; stock level is a listing-health fact and
// rides the product bucket. notifySeller is failure-isolated.
async function notifyLowStockCrossing(
  tenant: string,
  sellerId: string,
  created: number,
  lowCount: number,
  threshold: number,
): Promise<void> {
  if (created <= 0) return;
  await notifySeller({
    tenantId: tenant,
    sellerId,
    event: "listings",
    type: "low_stock",
    title:
      created === 1
        ? "Low stock: 1 product needs restocking"
        : `Low stock: ${created} products need restocking`,
    body: `${created} of your products just dropped to or below your low-stock threshold of ${threshold} units (${lowCount} currently flagged). Restock recommendations are waiting in your inventory surface.`,
    link: "/seller/inventory/overview",
  });
}

// GET /api/seller/inventory — the seller's own warehouse stock record:
// per-listing available/reserved quantities (seller_inventory), the
// movement ledger behind them, replenishment recommendations, and WFS
// inbound shipments. POST records a stock adjustment: it updates the
// seller_inventory row AND appends the movement — the ledger stays the
// source of truth, exactly like the platform stock model.
export async function GET() {
  const denied = await sellerSectionGuard("inventory");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const lowStockThreshold = await sellerLowStockThreshold(c, tenant, sellerId);
      // Replenishment producer (tree §3.4): recommendations are
      // computed from the seller's real stock on read and persisted,
      // so the surface never depends on a job that doesn't exist.
      // Failure-isolated — a failed computation must not take the
      // whole inventory read down with it.
      try {
        const q: SellerQueryFn = async (sql, params) =>
          (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[];
        const rec = await computeReplenishmentRecommendations(q, { tenantId: tenant, sellerId, threshold: lowStockThreshold });
        await notifyLowStockCrossing(tenant, sellerId, rec.created, rec.lowCount, lowStockThreshold);
      } catch (e) {
        console.error(
          "[seller/inventory] replenishment computation failed:",
          e instanceof Error ? e.message : e,
        );
      }
      const [inventory, movements, recommendations, inbound] = await Promise.all([
        scopedRows(c, "seller_inventory", sellerId, "updated_at DESC"),
        scopedRows(c, "seller_inventory_movements", sellerId),
        scopedRows(c, "seller_replenishment_recommendations", sellerId),
        scopedRows(c, "seller_wfs_inbound_shipments", sellerId),
      ]);
      return { inventory, movements, recommendations, inbound, lowStockThreshold };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load inventory" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("inventory");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    // Low-stock threshold (§C.7): persist the seller's own threshold
    // (seller_inventory_settings) and recompute recommendations under
    // it, so the low-stock surfaces and the producer agree at once.
    if (body.action === "set_low_stock_threshold") {
      const raw = Number(body.low_stock_threshold);
      if (!Number.isFinite(raw) || raw < 0 || raw > 100000) {
        return NextResponse.json(
          { error: "Low-stock threshold must be a whole number between 0 and 100000" },
          { status: 400 },
        );
      }
      const threshold = Math.trunc(raw);
      const out = await withPg(async (c) => {
        await c.query(
          `INSERT INTO public.seller_inventory_settings (tenant_id, seller_id, low_stock_threshold)
           VALUES ($1, $2::uuid, $3)
           ON CONFLICT (tenant_id, seller_id)
           DO UPDATE SET low_stock_threshold = EXCLUDED.low_stock_threshold, updated_at = now()`,
          [tenant, sellerId, threshold],
        );
        const q: SellerQueryFn = async (sql, params) =>
          (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[];
        const rec = await computeReplenishmentRecommendations(q, { tenantId: tenant, sellerId, threshold });
        await notifyLowStockCrossing(tenant, sellerId, rec.created, rec.lowCount, threshold);
        return { lowStockThreshold: threshold, ...rec };
      });
      if (!out) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      }
      return NextResponse.json({ ok: true, ...out });
    }

    // Replenishment (§3.4): explicit recompute trigger — the same
    // computation GET performs on read, on demand, under the seller's
    // own low-stock threshold.
    if (body.action === "recompute_recommendations") {
      const out = await withPg(async (c) => {
        const threshold = await sellerLowStockThreshold(c, tenant, sellerId);
        const q: SellerQueryFn = async (sql, params) =>
          (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[];
        const rec = await computeReplenishmentRecommendations(q, { tenantId: tenant, sellerId, threshold });
        await notifyLowStockCrossing(tenant, sellerId, rec.created, rec.lowCount, threshold);
        return rec;
      });
      if (!out) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      }
      return NextResponse.json({ ok: true, ...out });
    }

    // WFS inbound (§3.5): create a shipment to the fulfillment
    // warehouse from stock the seller holds. Items reference the
    // seller's own listings; the shipment is recorded with the
    // reference, carrier, and tracking the reader displays.
    if (body.kind === "wfs_inbound") {
      const rawItems = Array.isArray(body.items) ? body.items : [];
      const items: { listing_id: string | null; sku: string; quantity: number }[] = [];
      for (const raw of rawItems) {
        if (!raw || typeof raw !== "object") continue;
        const r = raw as Record<string, unknown>;
        const quantity = Math.trunc(Number(r.quantity));
        if (!Number.isFinite(quantity) || quantity <= 0) continue;
        items.push({
          listing_id: typeof r.listing_id === "string" && r.listing_id ? r.listing_id : null,
          sku: typeof r.sku === "string" ? r.sku : "",
          quantity,
        });
      }
      if (items.length === 0) {
        return NextResponse.json(
          { error: "Add at least one item with a quantity to the shipment." },
          { status: 400 },
        );
      }
      const carrier = typeof body.carrier === "string" ? body.carrier.trim() : "";
      const tracking =
        typeof body.tracking_number === "string" ? body.tracking_number.trim() : "";
      const status =
        body.status === "in_transit" || body.status === "received" ? body.status : "draft";

      const out = await withPg(async (c) => {
        // Every referenced listing must be the seller's own; its SKU
        // fills in when the item didn't carry one.
        const listingIds = [...new Set(items.map((i) => i.listing_id).filter(Boolean))] as string[];
        if (listingIds.length > 0) {
          const lres = await c.query(
            `SELECT id, sku FROM public.seller_listings
              WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = ANY($3::uuid[])`,
            [tenant, sellerId, listingIds],
          );
          const byId = new Map<string, string>(
            (lres.rows as Record<string, unknown>[]).map((r) => [String(r.id), String(r.sku ?? "")]),
          );
          for (const item of items) {
            if (!item.listing_id) continue;
            if (!byId.has(item.listing_id)) return { badListing: true as const };
            if (!item.sku) item.sku = byId.get(item.listing_id) || "";
          }
        }
        const shipmentRef = `WFS-${globalThis.crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        const ins = await c.query(
          `INSERT INTO public.seller_wfs_inbound_shipments
             (tenant_id, seller_id, shipment_ref, status, tracking_number, carrier, items)
           VALUES ($1, $2::uuid, $3, $4, $5, $6, $7::jsonb)
           RETURNING id, shipment_ref, status, carrier, tracking_number, created_at`,
          [
            tenant,
            sellerId,
            shipmentRef,
            status,
            tracking || null,
            carrier || null,
            JSON.stringify(items),
          ],
        );
        return { shipment: ins.rows[0] as Record<string, unknown> };
      });

      if (!out) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      }
      if ("badListing" in out) {
        return NextResponse.json(
          { error: "A shipment item references a listing that isn't yours." },
          { status: 400 },
        );
      }
      return NextResponse.json({ ok: true, shipment: out.shipment }, { status: 201 });
    }

    const available = Number(body.available);
    if (!Number.isFinite(available) || available < 0) {
      return NextResponse.json(
        { error: "A non-negative available quantity is required" },
        { status: 400 },
      );
    }

    // Initialize stock (§3.2): a listing with no inventory row gets
    // one here — created at the posted quantity with the movement
    // ledger entry that backs it — instead of the adjustment path's
    // by-id-only update, which could never create the row. If the
    // listing already has a row, this sets its quantity the same way
    // an adjustment does.
    const listingId = typeof body.listing_id === "string" ? body.listing_id : "";
    if (listingId && typeof body.inventory_id !== "string") {
      const qty = Math.trunc(available);
      const out = await withPg(async (c) => {
        const lres = await c.query(
          `SELECT id, sku FROM public.seller_listings
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            LIMIT 1`,
          [listingId, tenant, sellerId],
        );
        const listing = lres.rows[0] as Record<string, unknown> | undefined;
        if (!listing) return { notFound: true as const };
        const sku = String(listing.sku ?? "");

        const existing = await c.query(
          `SELECT id, available FROM public.seller_inventory
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND listing_id = $3::uuid
            LIMIT 1`,
          [tenant, sellerId, listingId],
        );
        const row = existing.rows[0] as Record<string, unknown> | undefined;
        if (row) {
          const before = Number(row.available ?? 0);
          const delta = qty - before;
          await c.query(
            `UPDATE public.seller_inventory SET available = $1, updated_at = now()
              WHERE id = $2::uuid`,
            [qty, String(row.id)],
          );
          if (delta !== 0) {
            await c.query(
              `INSERT INTO public.seller_inventory_movements
                 (tenant_id, seller_id, listing_id, sku, movement_type, quantity, notes)
               VALUES ($1, $2::uuid, $3::uuid, $4, 'adjustment', $5, $6)`,
              [
                tenant,
                sellerId,
                listingId,
                sku,
                delta,
                `Stock set in seller portal: ${before} → ${qty}`,
              ],
            );
          }
          return { created: false as const, inventoryId: String(row.id), delta };
        }

        const ins = await c.query(
          `INSERT INTO public.seller_inventory
             (tenant_id, seller_id, listing_id, sku, available, reserved)
           VALUES ($1, $2::uuid, $3::uuid, $4, $5, 0)
           RETURNING id`,
          [tenant, sellerId, listingId, sku, qty],
        );
        const inventoryId = String((ins.rows[0] as Record<string, unknown>).id);
        if (qty !== 0) {
          await c.query(
            `INSERT INTO public.seller_inventory_movements
               (tenant_id, seller_id, listing_id, sku, movement_type, quantity, notes)
             VALUES ($1, $2::uuid, $3::uuid, $4, 'initial_stock', $5, $6)`,
            [
              tenant,
              sellerId,
              listingId,
              sku,
              qty,
              "Initial stock recorded in seller portal",
            ],
          );
        }
        return { created: true as const, inventoryId, delta: qty };
      });

      if (!out) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      }
      if ("notFound" in out) {
        return NextResponse.json({ error: "Listing not found" }, { status: 404 });
      }
      // The stock write is a public fact: mirror it to the variant
      // flag every public stock read derives from, and bust the shop
      // faces so the change renders on the freshness contract.
      await withPg(async (c) => {
        await mirrorStockToPublic(c, tenant, listingId, Math.trunc(available));
      });
      bustPublicShopFaces();
      return NextResponse.json(
        { ok: true, created: out.created, inventory_id: out.inventoryId, delta: out.delta },
        { status: out.created ? 201 : 200 },
      );
    }

    const inventoryId = typeof body.inventory_id === "string" ? body.inventory_id : "";
    if (!inventoryId) {
      return NextResponse.json(
        { error: "inventory_id (adjust an existing row) or listing_id (initialize stock) is required" },
        { status: 400 },
      );
    }

    const out = await withPg(async (c) => {
      const cur = await c.query(
        `SELECT id, listing_id, sku, available
           FROM public.seller_inventory
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
          LIMIT 1`,
        [inventoryId, tenant, sellerId],
      );
      const row = cur.rows[0] as Record<string, unknown> | undefined;
      if (!row) return { notFound: true as const };

      const before = Number(row.available ?? 0);
      const delta = Math.trunc(available) - before;
      await c.query(
        `UPDATE public.seller_inventory
            SET available = $1, updated_at = now()
          WHERE id = $2::uuid`,
        [Math.trunc(available), inventoryId],
      );
      if (delta !== 0) {
        await c.query(
          `INSERT INTO public.seller_inventory_movements
             (tenant_id, seller_id, listing_id, sku, movement_type, quantity, notes)
           VALUES ($1, $2::uuid, $3::uuid, $4, 'adjustment', $5, $6)`,
          [
            tenant,
            sellerId,
            (row.listing_id as string) || null,
            // seller_inventory_movements.sku is NOT NULL in the live
            // schema — the movement carries the inventory row's own SKU.
            String(row.sku ?? ""),
            delta,
            `Stock adjusted in seller portal: ${before} → ${Math.trunc(available)}`,
          ],
        );
      }
      return { updated: true as const, delta, listingId: (row.listing_id as string) || null };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in out) {
      return NextResponse.json({ error: "Inventory row not found" }, { status: 404 });
    }
    if (out.listingId) {
      await withPg(async (c) => {
        await mirrorStockToPublic(c, tenant, out.listingId as string, Math.trunc(available));
      });
    }
    bustPublicShopFaces();
    return NextResponse.json({ ok: true, delta: out.delta });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to adjust stock" },
      { status: 500 },
    );
  }
}
