import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// B.11 Cost — spend is computed from public.ai_invocations (exists live):
// total over the last 30 days, broken down by model and by feature, plus the
// invocation rows themselves. Before this route the cost page hardcoded
// $0.00 with empty breakdowns.

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("ai_ops", "read");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  try {
    const out = await withPg(async (c) => {
      const [total, byModel, byFeature, recent] = await Promise.all([
        c.query(
          `SELECT coalesce(sum(cost), 0)::float AS total,
                  count(*)::int AS invocations,
                  coalesce(sum(coalesce(input_tokens,0) + coalesce(output_tokens,0)), 0)::int AS tokens
             FROM public.ai_invocations
            WHERE tenant_id = $1 AND created_at >= now() - interval '30 days'`,
          [tenant]
        ),
        c.query(
          `SELECT coalesce(m.name, 'Unknown model') AS label, coalesce(sum(i.cost), 0)::float AS amount,
                  count(*)::int AS invocations
             FROM public.ai_invocations i
             LEFT JOIN public.ai_models m ON m.id = i.model_id
            WHERE i.tenant_id = $1 AND i.created_at >= now() - interval '30 days'
            GROUP BY m.name ORDER BY amount DESC`,
          [tenant]
        ),
        c.query(
          `SELECT feature AS label, coalesce(sum(cost), 0)::float AS amount, count(*)::int AS invocations
             FROM public.ai_invocations
            WHERE tenant_id = $1 AND created_at >= now() - interval '30 days'
            GROUP BY feature ORDER BY amount DESC`,
          [tenant]
        ),
        c.query(
          `SELECT i.id, i.feature, i.status, i.input_tokens, i.output_tokens,
                  i.cost::float AS cost, i.latency_ms, i.created_at,
                  m.name AS model_name, p.name AS prompt_name
             FROM public.ai_invocations i
             LEFT JOIN public.ai_models m ON m.id = i.model_id
             LEFT JOIN public.ai_prompts p ON p.id = i.prompt_id
            WHERE i.tenant_id = $1
            ORDER BY i.created_at DESC LIMIT 25`,
          [tenant]
        ),
      ]);
      return {
        total30d: total.rows[0]?.total ?? 0,
        invocations30d: total.rows[0]?.invocations ?? 0,
        tokens30d: total.rows[0]?.tokens ?? 0,
        byModel: byModel.rows,
        byFeature: byFeature.rows,
        recentInvocations: recent.rows,
      };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "ai cost failed" }, { status: 500 });
  }
}
