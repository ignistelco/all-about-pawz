import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import {
  sellerContext,
  sellerContextError,
  sellerSectionGuard,
} from "@/lib/sellers/api-context";
import {
  listSellerCustomers,
  type CustomerQueryFn,
} from "@/lib/sellers/customers";

export const dynamic = "force-dynamic";

// GET /api/seller/customers/export — the seller's customer book as a
// CSV download (name, email, orders, lifetime spend, last order),
// following the house export pattern (orders / inventory exports).
// Real rows only — a seller with no customers exports the header row
// alone. Sorted by lifetime spend, biggest customers first.

const COLUMNS = [
  "name",
  "email",
  "orders",
  "lifetime_spend",
  "last_order",
] as const;

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET() {
  const denied = await sellerSectionGuard("customers");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const q: CustomerQueryFn = async (sql, params) =>
        (await c.query(sql, params as unknown[])).rows as Record<
          string,
          unknown
        >[];
      return listSellerCustomers(q, tenant, sellerId, {
        search: "",
        sort: "spend",
        limit: 5000,
        offset: 0,
      });
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const lines = [COLUMNS.join(",")];
    for (const cust of out.customers) {
      lines.push(
        [
          csvEscape(cust.name || ""),
          csvEscape(cust.email || ""),
          csvEscape(cust.order_count),
          csvEscape(cust.lifetime_spend.toFixed(2)),
          csvEscape(cust.last_order_at || ""),
        ].join(","),
      );
    }
    return new NextResponse(lines.join("\r\n") + "\r\n", {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="customers-export.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to export customers" },
      { status: 500 },
    );
  }
}
