import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET /api/seller/ai — the seller's AI position: the platform's model
// registry for the tenant (ai_models), the seller's OWN AI usage
// (ai_invocations carries seller_id — usage is attributable per
// seller, aggregated here with the recent invocation log), and the
// seller's AI disclosure acknowledgments (seller_ai_disclosures —
// feature + acknowledged_at; the acknowledgment record the AI
// disclosures surface renders).
export async function GET() {
  const denied = await sellerSectionGuard("ai-ops");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [models, invocations, disclosures] = await Promise.all([
        c.query(
          `SELECT id, name, provider, model_ref, version, status
             FROM public.ai_models
            WHERE tenant_id = $1
            ORDER BY name`,
          [tenant],
        ),
        scopedRows(c, "ai_invocations", sellerId),
        scopedRows(c, "seller_ai_disclosures", sellerId),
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
        disclosures: disclosures as Record<string, unknown>[],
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

// POST /api/seller/ai — acknowledge the AI disclosure for a feature that
// has run on the seller's store. Writes seller_ai_disclosures (one row
// per seller per feature — re-acknowledging returns the existing row).
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("ai-ops");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const feature = typeof body.feature === "string" ? body.feature.trim() : "";
    if (!feature) {
      return NextResponse.json({ error: "feature is required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      const existing = await c.query(
        `SELECT id, feature, acknowledged_at FROM public.seller_ai_disclosures
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND feature = $3
          LIMIT 1`,
        [tenant, sellerId, feature],
      );
      if (existing.rows[0]) {
        return { disclosure: existing.rows[0] as Record<string, unknown>, already: true as const };
      }
      const ins = await c.query(
        `INSERT INTO public.seller_ai_disclosures (tenant_id, seller_id, feature, acknowledged_at)
         VALUES ($1, $2::uuid, $3, now())
         RETURNING id, feature, acknowledged_at`,
        [tenant, sellerId, feature],
      );
      const disclosure = ins.rows[0] as Record<string, unknown>;
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "ai_disclosure.acknowledged",
        entityType: "seller_ai_disclosure",
        entityId: String(disclosure.id),
        afterState: { feature },
        ipAddress: requestIp(req),
      });
      return { disclosure, already: false as const };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(
      { ok: true, disclosure: out.disclosure, alreadyAcknowledged: out.already },
      { status: out.already ? 200 : 201 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to acknowledge disclosure" },
      { status: 500 },
    );
  }
}
