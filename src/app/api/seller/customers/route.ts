import { NextRequest, NextResponse } from "next/server";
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

// GET /api/seller/customers — the seller's OWN customer book: one row
// per customer of THIS seller, aggregated from the seller_orders
// bridge (orders, lifetime spend, average order value, first/last
// order, last order status, the seller's private tags). Search by
// name/email; sort by spend (default), recency, order count, or name;
// paginated. A seller with no attributed orders gets an honest empty
// list — customers are earned by orders, never fabricated.
export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("customers");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const sp = req.nextUrl.searchParams;
    const search = sp.get("q") || "";
    const sort = sp.get("sort") || "spend";
    const page = Math.max(1, Number(sp.get("page") || 1) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number(sp.get("pageSize") || 25) || 25),
    );

    const out = await withPg(async (c) => {
      const q: CustomerQueryFn = async (sql, params) =>
        (await c.query(sql, params as unknown[])).rows as Record<
          string,
          unknown
        >[];
      return listSellerCustomers(q, tenant, sellerId, {
        search,
        sort,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({
      customers: out.customers,
      total: out.total,
      page,
      pageSize,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load customers" },
      { status: 500 },
    );
  }
}
