import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import { recordAcceptance } from "@/lib/policies/acceptances";

// ============================================================================
// GET /api/employee/policies — F4 · Policy Management + H1 · Policy
// Authoring, the EMPLOYEE read leg of the Admin Data Graph. The graph's
// contract: policies are written once in the admin (Publish → all portals)
// and read everywhere — F4's policy list and version history fan out to
// all four portals, and H3's acceptance registry gives each audience its
// own acceptances back.
//
// Stores (live schema, read before writing this route):
//   public.seller_policies        — the ONE policy store (BL-13 twin-store
//                                   consolidation). The site-policy set
//                                   (category='Site policy', status=
//                                   'published') is what staff read here;
//                                   the same table's marketplace layers
//                                   govern sellers on their own faces.
//                                   The doc store's policy content-type,
//                                   this leg's previous source, is retired
//                                   as a policy store.
//   public.cms_policy_acceptances — the acceptance registry (page_id,
//                                   page_version, customer_id | user_id,
//                                   accepted_at). The employee's own rows
//                                   are the ones keyed by their auth user
//                                   id — H3 "Employee acceptances".
//
// TENANT SCOPING: the resolved tenant is a WHERE predicate in both
// statements; the caller's acceptances are additionally pinned to their
// own session-authoritative auth id. Caller must hold a crm_staff row in
// the tenant (the B.7 staff resolution every employee route uses).
// Read-only — authoring (H1 drafts / review / legal sign-off) is
// admin-only by the graph.
// ============================================================================

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);

      const s = await client.query(
        `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
        [tenant, userId],
      );
      if (!s.rows[0]) {
        return NextResponse.json({ policies: [], acceptances: [] });
      }

      // S4 read-time shadowing: the staff member's own tenant's published
      // policies, with the master tenant's published policies filling any
      // slug the tenant has not shadowed with its own version. Master
      // rows are read, never mutated; a tenant policy that shadows a
      // master slug replaces it for this tenant's staff only. (When the
      // resolved tenant IS the master, the fill is a no-op.)
      const master = await client.query(
        `SELECT id::text AS id FROM public.tenants WHERE slug = 'all-about-pawz' LIMIT 1`,
      ).catch(() => ({ rows: [] as any[] }));
      const masterId = master.rows[0]?.id ?? null;
      const policies = await client.query(
        `SELECT id, title, body, NULL::int AS sort_order, updated_at
           FROM public.seller_policies
          WHERE category = 'Site policy' AND status = 'published'
            AND (tenant_id = $1
                 OR ($2::uuid IS NOT NULL AND tenant_id = $2::uuid
                     AND NOT EXISTS (
                       SELECT 1 FROM public.seller_policies t
                        WHERE t.tenant_id = $1 AND t.category = 'Site policy'
                          AND t.status = 'published' AND t.slug = seller_policies.slug)))
          ORDER BY title ASC`,
        [tenant, masterId],
      );

      const acceptances = await client.query(
        `SELECT id::text AS id, page_id::text AS page_id, page_version, accepted_at
           FROM public.cms_policy_acceptances
          WHERE tenant_id = $1 AND user_id = $2::uuid
          ORDER BY accepted_at DESC
          LIMIT 100`,
        [tenant, userId],
      );

      // F4 version history: the policy store's version rows for the
      // policies above, fanned out to this portal like the policies
      // themselves (previously versions reached no portal surface).
      const policyIds = (policies.rows as Record<string, unknown>[]).map((p) => String(p.id));
      const versionsByPolicy: Record<string, unknown[]> = {};
      if (policyIds.length) {
        const v = await client.query(
          `SELECT sv.policy_id::text AS article_id, sv.version AS version_number, sp.title AS title, sv.body, sv.change_notes AS change_note, sv.created_at
             FROM public.seller_policy_versions sv
             JOIN public.seller_policies sp ON sp.id = sv.policy_id
            WHERE sv.policy_id::text = ANY($1::text[])
            ORDER BY sv.policy_id, sv.version DESC`,
          [policyIds],
        );
        for (const row of v.rows as Record<string, unknown>[]) {
          const key = String(row.article_id);
          (versionsByPolicy[key] ??= []).push({
            version: Number(row.version_number),
            title: row.title,
            body: row.body ?? null,
            changeNote: row.change_note ?? null,
            createdAt: row.created_at ?? null,
          });
        }
      }

      return NextResponse.json({
        policies: (policies.rows as Record<string, unknown>[]).map((p) => ({
          id: p.id,
          title: p.title,
          body: p.body,
          sortOrder: p.sort_order,
          updatedAt: p.updated_at,
          currentVersion: (versionsByPolicy[String(p.id)] ?? [])[0]
            ? Number((versionsByPolicy[String(p.id)][0] as { version: number }).version)
            : 1,
          versions: versionsByPolicy[String(p.id)] ?? [],
        })),
        acceptances: (acceptances.rows as Record<string, unknown>[]).map((a) => ({
          id: a.id,
          pageId: a.page_id,
          pageVersion: a.page_version,
          acceptedAt: a.accepted_at,
        })),
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/policies GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load policies" }, { status: 500 });
  }
}

// ===========================================================================
// POST /api/employee/policies { user_id, policy_id } — H3 · Employee
// acceptances, the WRITE leg. The registry (cms_policy_acceptances) had
// readers only; this records the staff member's acceptance of the
// policy's current version (groomers ride the same crm_staff identity —
// is_groomer resolves their audience in the admin registry). The staff
// check is the GET's: the caller must hold a crm_staff row in the
// tenant. Version resolution + idempotency live in
// lib/policies/acceptances.
// ===========================================================================
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}));
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(
    (typeof b.user_id === "string" && b.user_id) || searchParams.get("user_id"),
  );
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const policyId = typeof b.policy_id === "string" ? b.policy_id.trim() : "";
  if (!policyId) {
    return NextResponse.json({ error: "policy_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const s = await client.query(
        `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
        [tenant, userId],
      );
      if (!s.rows[0]) {
        return NextResponse.json({ error: "not_staff" }, { status: 403 });
      }
      const res = await recordAcceptance(client, tenant, { userId }, policyId);
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
      return NextResponse.json(
        { acceptance: res.acceptance, already: res.already },
        { status: res.already ? 200 : 201 },
      );
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/policies POST]", e.message);
    return NextResponse.json({ error: e.message || "Failed to record acceptance" }, { status: 500 });
  }
}

