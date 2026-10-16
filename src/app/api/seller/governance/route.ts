import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/governance — the seller's OWN governance record: policy
// violations flagged against them (Trust & Safety writes these from the
// admin side — data graph F1), their appeals and their status (F2 decisions
// land back on these rows), open investigations, and the seller_audit_log
// entries that concern their account. Tenant + seller scoped throughout.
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
      const [violations, appeals, investigations, audit] = await Promise.all([
        scopedRows(c, "seller_violations", sellerId),
        scopedRows(c, "seller_appeals", sellerId),
        scopedRows(c, "seller_investigations", sellerId),
        c.query(
          `SELECT id, actor_type, action, entity_type, entity_id, after_state, created_at
             FROM public.seller_audit_log
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC
            LIMIT 100`,
          [tenant, sellerId],
        ).then((r) => r.rows),
      ]);
      return { violations, appeals, investigations, audit };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load governance" },
      { status: 500 },
    );
  }
}
