import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/inventory — the seller's own warehouse stock record:
// per-listing available/reserved quantities (seller_inventory), the
// movement ledger behind them, replenishment recommendations, and WFS
// inbound shipments. POST records a stock adjustment: it updates the
// seller_inventory row AND appends the movement — the ledger stays the
// source of truth, exactly like the platform stock model.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [inventory, movements, recommendations, inbound] = await Promise.all([
        scopedRows(c, "seller_inventory", sellerId, "updated_at DESC"),
        scopedRows(c, "seller_inventory_movements", sellerId),
        scopedRows(c, "seller_replenishment_recommendations", sellerId),
        scopedRows(c, "seller_wfs_inbound_shipments", sellerId),
      ]);
      return { inventory, movements, recommendations, inbound };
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
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const inventoryId = typeof body.inventory_id === "string" ? body.inventory_id : "";
    const available = Number(body.available);
    if (!inventoryId || !Number.isFinite(available) || available < 0) {
      return NextResponse.json(
        { error: "inventory_id and a non-negative available quantity are required" },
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
      return { updated: true as const, delta };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in out) {
      return NextResponse.json({ error: "Inventory row not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, delta: out.delta });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to adjust stock" },
      { status: 500 },
    );
  }
}
