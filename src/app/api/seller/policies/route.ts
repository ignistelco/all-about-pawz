import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET /api/seller/policies — the marketplace policies published for this
// tenant (data-graph H3: Policy Center publishes → sellers read and accept),
// each with the seller's own acceptance state. POST accepts a policy at its
// current version, writing the real seller_policy_acceptances row the admin
// side reads — acceptance is a write, not local state.
export async function GET() {
  const denied = await sellerSectionGuard("governance");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [policiesRes, acceptRes] = await Promise.all([
        c.query(
          `SELECT id, title, slug, layer, category, body, status, current_version, updated_at
             FROM public.seller_policies
            WHERE status = 'published' AND (tenant_id = $1 OR tenant_id IS NULL)
            ORDER BY layer ASC, category ASC, title ASC`,
          [tenant],
        ),
        c.query(
          `SELECT id, policy_id, policy_version, accepted_at
             FROM public.seller_policy_acceptances
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY accepted_at DESC`,
          [tenant, sellerId],
        ),
      ]);
      return { policies: policiesRes.rows, acceptances: acceptRes.rows };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load policies" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("governance");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const policyId = typeof body.policy_id === "string" ? body.policy_id : "";
    if (!policyId) {
      return NextResponse.json({ error: "policy_id is required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      const pRes = await c.query(
        `SELECT id, title, current_version
           FROM public.seller_policies
          WHERE id = $1::uuid AND status = 'published'
            AND (tenant_id = $2 OR tenant_id IS NULL)
          LIMIT 1`,
        [policyId, tenant],
      );
      const policy = pRes.rows[0] as Record<string, unknown> | undefined;
      if (!policy) return { notFound: true as const };
      const version = Number(policy.current_version ?? 1) || 1;

      const existing = await c.query(
        `SELECT id, accepted_at FROM public.seller_policy_acceptances
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND policy_id = $3::uuid
            AND policy_version = $4
          LIMIT 1`,
        [tenant, sellerId, policyId, version],
      );
      if (existing.rows[0]) {
        return { acceptance: existing.rows[0], already: true as const };
      }

      const ins = await c.query(
        `INSERT INTO public.seller_policy_acceptances
           (tenant_id, seller_id, policy_id, policy_version)
         VALUES ($1, $2::uuid, $3::uuid, $4)
         RETURNING id, policy_id, policy_version, accepted_at`,
        [tenant, sellerId, policyId, version],
      );
      const acceptance = ins.rows[0] as Record<string, unknown>;

      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "policy.accepted",
        entityType: "seller_policy",
        entityId: policyId,
        afterState: { title: policy.title, policy_version: version },
        ipAddress: requestIp(req),
      });

      return { acceptance, already: false as const };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in out) {
      return NextResponse.json({ error: "Policy not found" }, { status: 404 });
    }
    return NextResponse.json(
      { ok: true, acceptance: out.acceptance, alreadyAccepted: out.already },
      { status: out.already ? 200 : 201 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to record acceptance" },
      { status: 500 },
    );
  }
}
