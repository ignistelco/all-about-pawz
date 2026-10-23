import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { withPg } from "@/lib/crm/enterprise";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";
import { listAudiencePolicies, recordAcceptance } from "@/lib/policies/acceptances";

export const dynamic = "force-dynamic";

// ===========================================================================
// /api/telemed/policies — H3 · Vet acceptances + F4 · Version history,
// the TELEMED leg of the policy graph. Telemed has no acceptance store
// of its own (lib/telemedicine/commercial.ts): a vet's policy
// acceptances live in the shared CMS registry
// (cms_policy_acceptances), keyed by the vet's auth user id — the key
// the admin registry resolves against clinical.veterinarians to the
// "vet" audience.
//
//   GET  — the published doc-store policies with current version,
//          version history, and the vet's own acceptance state.
//   POST — record the vet's acceptance of a policy's current version.
//
// Identity: the site session resolved to a telemedicine actor
// (clinical.veterinarians or clinical.pharmacy_profiles — the
// ai-disclosures pattern). An identity with no telemed home gets 403.
// ===========================================================================

async function telemedIdentity(
  req: NextRequest,
): Promise<{ tenant: string; userId: string } | { error: NextResponse }> {
  const { user } = await sessionForSiteFlow();
  if (!user) {
    return { error: NextResponse.json({ error: "not_signed_in", code: "NO_SESSION" }, { status: 401 }) };
  }
  const tenant = resolveTenantId(req);
  const authUserId = String((user as any).authUserId || "");
  if (!authUserId) {
    return { error: NextResponse.json({ error: "no_actor_identity" }, { status: 403 }) };
  }
  const actor = await withPg(async (c) => {
    const { rows: vet } = await c.query(
      `SELECT id FROM clinical.veterinarians WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
      [tenant, authUserId],
    );
    if (vet[0]) return "vet";
    const { rows: pharm } = await c.query(
      `SELECT id FROM clinical.pharmacy_profiles WHERE tenant_id = $1 AND portal_user_id = $2::uuid LIMIT 1`,
      [tenant, authUserId],
    );
    if (pharm[0]) return "pharmacy";
    return null;
  });
  if (!actor) {
    return {
      error: NextResponse.json(
        { error: "This identity has no telemedicine actor record (vet or pharmacy)." },
        { status: 403 },
      ),
    };
  }
  return { tenant, userId: authUserId };
}

export async function GET(req: NextRequest) {
  const idn = await telemedIdentity(req);
  if ("error" in idn) return idn.error;
  try {
    const out = await withPg(async (c) => {
      const policies = await listAudiencePolicies(c, idn.tenant, { userId: idn.userId });
      return NextResponse.json({ policies });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Failed to load policies" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const idn = await telemedIdentity(req);
  if ("error" in idn) return idn.error;
  const b = await req.json().catch(() => ({}));
  const policyId = typeof b.policy_id === "string" ? b.policy_id.trim() : "";
  if (!policyId) {
    return NextResponse.json({ error: "policy_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (c) => {
      const res = await recordAcceptance(c, idn.tenant, { userId: idn.userId }, policyId);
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
