import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/imports — the seller's catalog import history
// (seller_catalog_imports).
export async function GET() {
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
  description?: unknown;
}

const MAX_ROWS = 200;

// POST /api/seller/imports — bulk-create listings from spreadsheet rows.
// Bulk import is a GRANTED capability (seller_capabilities.can_bulk_import,
// the seller.bulk_import action toggle from the admin Users editor): the
// gate is enforced here, server-side. The run is recorded in
// seller_catalog_imports with real success/error counts, failed rows are
// reported back per-row, and every created item enters the catalog exactly
// like a single listing submission: seller-attributed, pending review.
export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const filename = typeof body.filename === "string" ? body.filename : "spreadsheet.csv";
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
      const allowed = (capRes.rows[0] as { can_bulk_import?: boolean } | undefined)
        ?.can_bulk_import;
      if (!allowed) return { forbidden: true as const };

      const impIns = await c.query(
        `INSERT INTO public.seller_catalog_imports
           (tenant_id, seller_id, filename, source, status, total_rows)
         VALUES ($1, $2::uuid, $3, 'spreadsheet', 'processing', $4)
         RETURNING id`,
        [tenant, sellerId, filename, rows.length],
      );
      const importId = (impIns.rows[0] as { id: string }).id;

      let success = 0;
      const errors: { row: number; error: string }[] = [];

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const name = String(r.name ?? r.title ?? "").trim();
        if (!name) {
          errors.push({ row: i + 1, error: "Missing product name" });
          continue;
        }
        const priceCents =
          typeof r.price_cents === "number"
            ? Math.round(r.price_cents)
            : Math.round((Number(r.price) || 0) * 100);
        const slug =
          name
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9\s-]/g, "")
            .replace(/[\s_]+/g, "-")
            .replace(/-+/g, "-")
            .substring(0, 120) || `item-${i + 1}`;
        try {
          const ins = await c.query(
            `INSERT INTO public.commerce_catalog_items (tenant_id, name, metadata)
             VALUES ($1, $2, $3)
             RETURNING id`,
            [
              tenant,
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
            await c.query(
              `INSERT INTO public.commerce_prices (tenant_id, catalog_item_id, price, valid_from)
               VALUES ($1, $2, $3, now())`,
              [tenant, itemId, priceCents],
            );
          }
          success++;
        } catch (e) {
          errors.push({
            row: i + 1,
            error: e instanceof Error ? e.message : "Insert failed",
          });
        }
      }

      await c.query(
        `UPDATE public.seller_catalog_imports
            SET status = $1, success_rows = $2, error_count = $3, updated_at = now()
          WHERE id = $4::uuid`,
        [errors.length === 0 ? "completed" : "completed_with_errors", success, errors.length, importId],
      );

      return { importId, total: rows.length, success, errors };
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
