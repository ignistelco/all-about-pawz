import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/inventory/export — §C.8 inventory export: the
// seller's own stock record (seller_inventory) as a CSV download,
// with listing titles resolved from seller_listings. Real rows only —
// a seller with no inventory exports the header row alone. The
// governed stock store is seller_inventory (what the stock editor
// writes and the movement ledger backs), never the listings mirror.

const COLUMNS = ["sku", "title", "listing_id", "available", "reserved", "bin_location", "updated_at"] as const;

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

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

    const rows = await withPg(async (c) => {
      const { rows } = await c.query(
        `SELECT inv.sku AS sku,
                COALESCE(sl.title, '') AS title,
                inv.listing_id::text AS listing_id,
                inv.available AS available,
                inv.reserved AS reserved,
                COALESCE(inv.bin_location, '') AS bin_location,
                inv.updated_at AS updated_at
           FROM public.seller_inventory inv
           LEFT JOIN public.seller_listings sl
             ON sl.id = inv.listing_id AND sl.tenant_id = inv.tenant_id
            AND sl.seller_id = inv.seller_id
          WHERE inv.tenant_id = $1 AND inv.seller_id = $2::uuid
          ORDER BY inv.sku ASC, inv.updated_at DESC
          LIMIT 5000`,
        [tenant, sellerId],
      );
      return rows as Record<string, unknown>[];
    });

    if (!rows) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const lines = [COLUMNS.join(",")];
    for (const r of rows) {
      lines.push(COLUMNS.map((col) => csvEscape(r[col])).join(","));
    }
    return new NextResponse(lines.join("\r\n") + "\r\n", {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="inventory-export.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to export inventory" },
      { status: 500 },
    );
  }
}
