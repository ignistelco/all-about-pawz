import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/pricing — the seller's pricing record: strategies
// (seller_pricing_strategies) and AutoPrice rules (seller_autoprice_rules).
// POST creates or deletes the seller's OWN AutoPrice rules — the write the
// AutoPrice surface's rule editor performs.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [strategies, autopriceRules] = await Promise.all([
        scopedRows(c, "seller_pricing_strategies", sellerId),
        scopedRows(c, "seller_autoprice_rules", sellerId),
      ]);
      return { strategies, autopriceRules };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load pricing" },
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
    const action = typeof body.action === "string" ? body.action : "";

    const out = await withPg(async (c) => {
      if (action === "delete_rule") {
        const id = typeof body.id === "string" ? body.id : "";
        if (!id) return { badRequest: "id is required" as const };
        await c.query(
          `DELETE FROM public.seller_autoprice_rules
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid`,
          [id, tenant, sellerId],
        );
        return { deleted: true as const };
      }
      if (action === "create_rule") {
        const rule =
          body.rule && typeof body.rule === "object" && !Array.isArray(body.rule)
            ? (body.rule as Record<string, unknown>)
            : {};
        const num = (v: unknown) => {
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        };
        const ins = await c.query(
          `INSERT INTO public.seller_autoprice_rules
             (tenant_id, seller_id, strategy_id, listing_id, min_price, max_price, rule, is_active)
           VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::jsonb, true)
           RETURNING id, strategy_id, listing_id, min_price, max_price, rule, is_active, created_at`,
          [
            tenant,
            sellerId,
            typeof body.strategy_id === "string" ? body.strategy_id : null,
            typeof body.listing_id === "string" ? body.listing_id : null,
            num(body.min_price),
            num(body.max_price),
            JSON.stringify(rule),
          ],
        );
        return { rule: ins.rows[0] as Record<string, unknown> };
      }
      return { badRequest: "Unknown action" as const };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("badRequest" in out) {
      return NextResponse.json({ error: out.badRequest }, { status: 400 });
    }
    return NextResponse.json({ ok: true, ...out }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update pricing" },
      { status: 500 },
    );
  }
}
