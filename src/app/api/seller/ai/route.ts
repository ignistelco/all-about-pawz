import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/ai — the seller's AI position: the platform's model
// registry for the tenant (ai_models), and the seller's OWN AI usage
// (ai_invocations carries seller_id — usage is attributable per
// seller, aggregated here with the recent invocation log).
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [models, invocations] = await Promise.all([
        c.query(
          `SELECT id, name, provider, model_ref, version, status
             FROM public.ai_models
            WHERE tenant_id = $1
            ORDER BY name`,
          [tenant],
        ),
        scopedRows(c, "ai_invocations", sellerId),
      ]);
      const rows = invocations as Record<string, unknown>[];
      const totals = rows.reduce<{ calls: number; inputTokens: number; outputTokens: number; cost: number }>(
        (acc, r) => {
          acc.calls += 1;
          acc.inputTokens += Number(r.input_tokens ?? 0) || 0;
          acc.outputTokens += Number(r.output_tokens ?? 0) || 0;
          acc.cost += Number(r.cost ?? 0) || 0;
          return acc;
        },
        { calls: 0, inputTokens: 0, outputTokens: 0, cost: 0 },
      );
      const features = [...new Set(rows.map((r) => String(r.feature ?? "ai")))].sort();
      return {
        models: models.rows as Record<string, unknown>[],
        invocations: rows,
        totals,
        features,
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load AI data" },
      { status: 500 },
    );
  }
}
