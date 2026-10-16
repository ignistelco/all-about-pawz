import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { withPg } from "@/lib/crm/enterprise";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";

export const dynamic = "force-dynamic";

// J6 · Customer AI-disclosure acknowledgment — the recording leg the
// disclosures registry was missing for the customer audience. Mirrors the
// seller pattern (/api/seller/ai): the signed-in customer acknowledges a
// feature's disclosure once; the record lands in
// public.customer_ai_disclosure_acks (migration 20261093) and re-posting
// returns the existing record instead of duplicating it.

export async function POST(req: NextRequest) {
  const { user } = await sessionForSiteFlow();
  if (!user) {
    return NextResponse.json({ error: "not_signed_in", code: "NO_SESSION" }, { status: 401 });
  }
  const b = await req.json().catch(() => ({}));
  const feature = String(b.feature || "").trim();
  if (!feature) {
    return NextResponse.json({ error: "feature is required" }, { status: 400 });
  }
  const tenant = resolveTenantId(req);
  const email = String((user as any).email || "").toLowerCase();
  const authUserId = String((user as any).authUserId || "");
  try {
    const out = await withPg(async (c) => {
      const { rows: cust } = await c.query(
        `SELECT id::text AS id FROM public.customers
          WHERE (tenant_id = $1 OR tenant_id IS NULL)
            AND (lower(email) = lower($2) OR ($3 <> '' AND "userId"::text = $3))
          ORDER BY (tenant_id = $1) DESC LIMIT 1`,
        [tenant, email, authUserId]
      );
      const customerId = cust[0]?.id ?? null;
      const userId = authUserId || null;
      const existing = await c.query(
        `SELECT id, feature, acknowledged_at FROM public.customer_ai_disclosure_acks
          WHERE tenant_id = $1 AND feature = $2
            AND (($3::uuid IS NOT NULL AND customer_id = $3::uuid)
              OR ($4::uuid IS NOT NULL AND user_id = $4::uuid))
          LIMIT 1`,
        [tenant, feature, customerId, userId]
      );
      if (existing.rows[0]) {
        return NextResponse.json({ acknowledgment: existing.rows[0], already: true });
      }
      const { rows } = await c.query(
        `INSERT INTO public.customer_ai_disclosure_acks (tenant_id, customer_id, user_id, feature, acknowledged_at)
         VALUES ($1, $2::uuid, $3::uuid, $4, now())
         RETURNING id, feature, acknowledged_at`,
        [tenant, customerId, userId, feature]
      );
      return NextResponse.json({ acknowledgment: rows[0], already: false }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  } catch (e: any) {
    return NextResponse.json(
      { error: "acknowledgment failed (is migration 20261093 applied?)" },
      { status: 500 }
    );
  }
}
