import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { withPg } from "@/lib/crm/enterprise";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";
import { listAudiencePolicies, recordAcceptance } from "@/lib/policies/acceptances";

export const dynamic = "force-dynamic";

// ===========================================================================
// /api/customer/policies — H3 · Buyer acceptances + F4 · Version history,
// the CUSTOMER leg of the policy graph. Policies are written once in the
// admin and published to the doc store; this route is the customer's
// read + accept surface over that same store:
//
//   GET  — the published policies (seller_policies, S4 shadow fill), each
//          with its current version, its full version history
//          (doc_article_versions), and the caller's own acceptance
//          state from the registry (cms_policy_acceptances).
//   POST — record the caller's acceptance of a policy's CURRENT
//          version in cms_policy_acceptances, keyed by their customers
//          row (customer_id) and auth identity (user_id) — the keys the
//          admin registry resolves to the "buyer" audience. The version
//          is resolved server-side; re-accepting the same version
//          returns the existing record.
//
// Identity: the site session (sessionForSiteFlow, the customer
// ai-disclosures pattern), resolved to the customers row by email /
// auth user id. Signed-out callers get 401 — an acceptance is an
// identified act.
// ===========================================================================

async function customerIdentity(
  req: NextRequest,
): Promise<{ tenant: string; customerId: string | null; userId: string | null } | { error: NextResponse }> {
  const { user } = await sessionForSiteFlow();
  if (!user) {
    return { error: NextResponse.json({ error: "not_signed_in", code: "NO_SESSION" }, { status: 401 }) };
  }
  const tenant = resolveTenantId(req);
  const email = String((user as any).email || "").toLowerCase();
  const authUserId = String((user as any).authUserId || "");
  const found = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT id::text AS id FROM public.customers
        WHERE (tenant_id = $1 OR tenant_id IS NULL)
          AND (lower(email) = lower($2) OR ($3 <> '' AND "userId"::text = $3))
        ORDER BY (tenant_id = $1) DESC LIMIT 1`,
      [tenant, email, authUserId],
    );
    return rows[0]?.id ?? null;
  });
  return { tenant, customerId: found ?? null, userId: authUserId || null };
}

export async function GET(req: NextRequest) {
  const idn = await customerIdentity(req);
  if ("error" in idn) return idn.error;
  try {
    const out = await withPg(async (c) => {
      const policies = await listAudiencePolicies(c, idn.tenant, {
        customerId: idn.customerId,
        userId: idn.userId,
      });
      return NextResponse.json({ policies });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed to load policies" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const idn = await customerIdentity(req);
  if ("error" in idn) return idn.error;
  const b = await req.json().catch(() => ({}));
  const policyId = typeof b.policy_id === "string" ? b.policy_id.trim() : "";
  if (!policyId) {
    return NextResponse.json({ error: "policy_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (c) => {
      const res = await recordAcceptance(
        c,
        idn.tenant,
        { customerId: idn.customerId, userId: idn.userId },
        policyId,
      );
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
      return NextResponse.json(
        { acceptance: res.acceptance, already: res.already },
        { status: res.already ? 200 : 201 },
      );
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed to record acceptance" }, { status: 500 });
  }
}
