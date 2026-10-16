import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/analytics/export?type=<report>&range=<7d|30d|90d|12m>
// — the CSV behind every report the Reports / Analytics surfaces offer.
// Each type downloads the seller's REAL rows for the range (the same
// stores the on-screen run summaries aggregate), never a rendered
// summary and never sample data. 'traffic' has no connected seller
// data source, so it answers 422 with the reason instead of a file —
// the same truth the run history records.
// Money: commerce totals are TEXT dollars (parsed by stripping
// non-numerics); seller_* money columns are dollars.

const RANGE_DAYS: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 };
const TYPES = [
  "sales", "orders", "inventory", "payouts", "returns",
  "catalog", "pricing", "assortment", "fulfillment", "traffic",
] as const;

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(headers: string[], rows: Record<string, unknown>[]): string {
  const lines = [headers.join(",")];
  for (const r of rows) lines.push(headers.map((h) => csvCell(r[h])).join(","));
  return lines.join("\r\n") + "\r\n";
}

const ORDER_TOTAL = `NULLIF(regexp_replace(coalesce(o.total_amount, ''), '[^0-9.]', '', 'g'), '')::numeric`;

export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("analytics");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const type = req.nextUrl.searchParams.get("type") || "";
    const range = req.nextUrl.searchParams.get("range") || "30d";
    if (!TYPES.includes(type as (typeof TYPES)[number])) {
      return NextResponse.json({ error: "Unknown report type" }, { status: 400 });
    }
    if (type === "traffic") {
      return NextResponse.json(
        { error: "No storefront traffic data source is connected for sellers yet, so there are no traffic rows to export." },
        { status: 422 },
      );
    }
    const days = RANGE_DAYS[range] ?? 30;

    const out = await withPg(async (c) => {
      switch (type) {
        case "sales":
        case "orders": {
          const r = await c.query(
            `SELECT o.id AS order_id, o.created_at, o.status, o.payment_status,
                    o.fulfillment_status, ${ORDER_TOTAL} AS total_dollars,
                    o.metadata->>'earnings_fee' AS earnings_fee_dollars
               FROM public.commerce_orders o
              WHERE o.tenant_id = $1 AND o.metadata->>'seller_id' = $2
                AND o.created_at >= now() - ($3 || ' days')::interval
              ORDER BY o.created_at DESC LIMIT 5000`,
            [tenant, sellerId, String(days)],
          );
          return toCsv(
            ["order_id", "created_at", "status", "payment_status", "fulfillment_status", "total_dollars", "earnings_fee_dollars"],
            r.rows as Record<string, unknown>[],
          );
        }
        case "inventory": {
          const r = await c.query(
            `SELECT id AS inventory_id, listing_id, sku, available, reserved, updated_at
               FROM public.seller_inventory
              WHERE tenant_id = $1 AND seller_id = $2::uuid
              ORDER BY updated_at DESC LIMIT 5000`,
            [tenant, sellerId],
          );
          return toCsv(
            ["inventory_id", "listing_id", "sku", "available", "reserved", "updated_at"],
            r.rows as Record<string, unknown>[],
          );
        }
        case "payouts": {
          const r = await c.query(
            `SELECT id AS payout_id, created_at, scheduled_at, paid_at, amount, status, payout_method_id
               FROM public.seller_payouts
              WHERE tenant_id = $1 AND seller_id = $2::uuid
                AND created_at >= now() - ($3 || ' days')::interval
              ORDER BY created_at DESC LIMIT 5000`,
            [tenant, sellerId, String(days)],
          );
          return toCsv(
            ["payout_id", "created_at", "scheduled_at", "paid_at", "amount", "status", "payout_method_id"],
            r.rows as Record<string, unknown>[],
          );
        }
        case "returns": {
          const r = await c.query(
            `SELECT id AS return_id, created_at, status, order_id, reason
               FROM public.seller_return_requests
              WHERE tenant_id = $1 AND seller_id = $2::uuid
                AND created_at >= now() - ($3 || ' days')::interval
              ORDER BY created_at DESC LIMIT 5000`,
            [tenant, sellerId, String(days)],
          );
          return toCsv(
            ["return_id", "created_at", "status", "order_id", "reason"],
            r.rows as Record<string, unknown>[],
          );
        }
        case "catalog":
        case "assortment": {
          const r = await c.query(
            `SELECT ci.id AS listing_id, ci.name, ci.brand, ci.sku, ci.item_type,
                    ci.active, ci.metadata->>'status' AS listing_status, ci.created_at
               FROM public.commerce_catalog_items ci
              WHERE ci.tenant_id = $1 AND ci.metadata->>'seller_id' = $2
              ORDER BY ci.created_at DESC LIMIT 5000`,
            [tenant, sellerId],
          );
          return toCsv(
            ["listing_id", "name", "brand", "sku", "item_type", "active", "listing_status", "created_at"],
            r.rows as Record<string, unknown>[],
          );
        }
        case "pricing": {
          const r = await c.query(
            `SELECT ci.id AS listing_id, ci.name, ci.brand,
                    (SELECT price FROM public.commerce_prices p
                      WHERE p.catalog_item_id = ci.id
                      ORDER BY p.valid_from DESC LIMIT 1) AS latest_price_cents,
                    ci.metadata->>'status' AS listing_status, ci.created_at
               FROM public.commerce_catalog_items ci
              WHERE ci.tenant_id = $1 AND ci.metadata->>'seller_id' = $2
              ORDER BY ci.created_at DESC LIMIT 5000`,
            [tenant, sellerId],
          );
          return toCsv(
            ["listing_id", "name", "brand", "latest_price_cents", "listing_status", "created_at"],
            r.rows as Record<string, unknown>[],
          );
        }
        case "fulfillment": {
          const r = await c.query(
            `SELECT id AS seller_order_id, order_id, order_number, created_at, status,
                    is_late, subtotal, shipping_cost, tax, total
               FROM public.seller_orders
              WHERE tenant_id = $1 AND seller_id = $2::uuid
                AND created_at >= now() - ($3 || ' days')::interval
              ORDER BY created_at DESC LIMIT 5000`,
            [tenant, sellerId, String(days)],
          );
          return toCsv(
            ["seller_order_id", "order_id", "order_number", "created_at", "status", "is_late", "subtotal", "shipping_cost", "tax", "total"],
            r.rows as Record<string, unknown>[],
          );
        }
      }
      return "";
    });

    if (out === null || out === undefined) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return new NextResponse(out, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${type}-report-last-${days}-days.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to export report" },
      { status: 500 },
    );
  }
}
