// ---------------------------------------------------------------------------
// policies/acceptances.ts — H3 · Acceptance Tracking, the audience legs.
//
// The registry is public.cms_policy_acceptances (page_id → seller_policies,
// page_version, customer_id | user_id, accepted_at). Until now it had
// readers (the admin registry view, the employee read leg) and NO
// writer anywhere: no audience could actually record an acceptance, so
// buyer / groomer / vet acceptances could never exist. This module is
// the write + fan-out leg every audience route shares:
//
//   listAudiencePolicies — the published doc-store policies an audience
//     sees (own tenant's, with the master tenant's filling slugs the
//     tenant has not shadowed — the S4 read pattern the employee leg
//     established), each with its CURRENT version (the store's
//     current_version), its full version history (F4), and
//     the caller's own acceptance state for it.
//   recordAcceptance — validates the policy is in that published set,
//     resolves its current version server-side (the client never names
//     the version it accepted), and records the acceptance idempotently:
//     re-accepting the same version returns the existing record; a
//     policy whose version has moved needs a fresh acceptance, which
//     is exactly the staleness the admin registry reports.
// ---------------------------------------------------------------------------

type PgClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
};

export interface AudienceIdentity {
  customerId?: string | null;
  userId?: string | null;
}

export interface AudiencePolicy {
  id: string;
  title: string;
  body: string | null;
  slug: string;
  currentVersion: number;
  updatedAt: string | null;
  versions: Array<{
    version: number;
    title: string;
    body: string | null;
    changeNote: string | null;
    createdAt: string | null;
  }>;
  acceptance: { id: string; pageVersion: number; acceptedAt: string } | null;
  /** Accepted an older version than the current one — re-acceptance due. */
  stale: boolean;
}

async function masterTenantId(c: PgClient): Promise<string | null> {
  const { rows } = await c
    .query(`SELECT id::text AS id FROM public.tenants WHERE slug = 'all-about-pawz' LIMIT 1`)
    .catch(() => ({ rows: [] as any[] }));
  return rows[0]?.id ?? null;
}

/** Published policies visible to an audience in this tenant (S4 shadow fill).
 *  BL-13 consolidation: the ONE policy store is public.seller_policies;
 *  the audience set is the 'Site policy' category (the same set the
 *  employee read serves), with the master tenant filling slugs the
 *  tenant has not shadowed. Seller-facing marketplace policies are
 *  accepted through seller_policy_acceptances, not this registry. */
export async function visiblePublishedPolicies(c: PgClient, tenant: string) {
  const masterId = await masterTenantId(c);
  const { rows } = await c.query(
    `SELECT id::text AS id, title, body, slug, current_version, updated_at, tenant_id::text AS tenant_id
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
  return rows as Array<Record<string, any>>;
}

export async function listAudiencePolicies(
  c: PgClient,
  tenant: string,
  identity: AudienceIdentity,
): Promise<AudiencePolicy[]> {
  const policies = await visiblePublishedPolicies(c, tenant);
  if (policies.length === 0) return [];
  const ids = policies.map((p) => String(p.id));

  const { rows: versionRows } = await c.query(
    `SELECT sv.policy_id::text AS article_id, sv.version AS version_number, sp.title AS title, sv.body, sv.change_notes AS change_note, sv.created_at
       FROM public.seller_policy_versions sv
       JOIN public.seller_policies sp ON sp.id = sv.policy_id
      WHERE sv.policy_id::text = ANY($1::text[])
      ORDER BY sv.policy_id, sv.version DESC`,
    [ids],
  );
  const versionsByArticle = new Map<string, AudiencePolicy["versions"]>();
  for (const v of versionRows) {
    const list = versionsByArticle.get(String(v.article_id)) ?? [];
    list.push({
      version: Number(v.version_number),
      title: v.title,
      body: v.body ?? null,
      changeNote: v.change_note ?? null,
      createdAt: v.created_at ?? null,
    });
    versionsByArticle.set(String(v.article_id), list);
  }

  const { rows: acceptanceRows } = await c.query(
    `SELECT id::text AS id, page_id::text AS page_id, page_version, accepted_at
       FROM public.cms_policy_acceptances
      WHERE tenant_id = $1
        AND (($2::uuid IS NOT NULL AND customer_id = $2::uuid)
          OR ($3::uuid IS NOT NULL AND user_id = $3::uuid))
      ORDER BY accepted_at DESC`,
    [tenant, identity.customerId ?? null, identity.userId ?? null],
  );
  const latestByPage = new Map<string, { id: string; pageVersion: number; acceptedAt: string }>();
  for (const a of acceptanceRows) {
    const key = String(a.page_id);
    if (!latestByPage.has(key)) {
      latestByPage.set(key, {
        id: String(a.id),
        pageVersion: Number(a.page_version),
        acceptedAt: a.accepted_at,
      });
    }
  }

  return policies.map((p) => {
    const versions = versionsByArticle.get(String(p.id)) ?? [];
    const currentVersion = versions.length ? versions[0].version : 1;
    const acceptance = latestByPage.get(String(p.id)) ?? null;
    return {
      id: String(p.id),
      title: p.title,
      body: p.body ?? null,
      slug: p.slug,
      currentVersion,
      updatedAt: p.updated_at ?? null,
      versions,
      acceptance,
      stale: acceptance !== null && acceptance.pageVersion < currentVersion,
    };
  });
}

/**
 * Record the caller's acceptance of a policy's CURRENT version.
 * Returns the acceptance record, or an error object the route maps to
 * its status. Idempotent per (policy, version, identity).
 */
export async function recordAcceptance(
  c: PgClient,
  tenant: string,
  identity: AudienceIdentity,
  policyId: string,
): Promise<
  | { ok: true; acceptance: { id: string; pageId: string; pageVersion: number; acceptedAt: string }; already: boolean }
  | { ok: false; error: string; status: number }
> {
  if (!identity.customerId && !identity.userId) {
    return { ok: false, error: "no_actor_identity", status: 403 };
  }
  const policies = await visiblePublishedPolicies(c, tenant);
  const policy = policies.find((p) => String(p.id) === policyId);
  if (!policy) {
    return { ok: false, error: "Policy not found among the published policies for this portal", status: 404 };
  }
  // The store carries the current version on the policy row itself
  // (maintained by the policy writer); the client never names it.
  const version = Number(policy.current_version ?? 1) || 1;

  const { rows: existing } = await c.query(
    `SELECT id::text AS id, page_id::text AS page_id, page_version, accepted_at
       FROM public.cms_policy_acceptances
      WHERE tenant_id = $1 AND page_id = $2::uuid AND page_version = $3
        AND (($4::uuid IS NOT NULL AND customer_id = $4::uuid)
          OR ($5::uuid IS NOT NULL AND user_id = $5::uuid))
      LIMIT 1`,
    [tenant, policyId, version, identity.customerId ?? null, identity.userId ?? null],
  );
  if (existing[0]) {
    return {
      ok: true,
      already: true,
      acceptance: {
        id: String(existing[0].id),
        pageId: String(existing[0].page_id),
        pageVersion: Number(existing[0].page_version),
        acceptedAt: existing[0].accepted_at,
      },
    };
  }
  const { rows } = await c.query(
    `INSERT INTO public.cms_policy_acceptances
       (tenant_id, page_id, page_version, customer_id, user_id, accepted_at)
     VALUES ($1, $2::uuid, $3, $4::uuid, $5::uuid, now())
     RETURNING id::text AS id, page_id::text AS page_id, page_version, accepted_at`,
    [tenant, policyId, version, identity.customerId ?? null, identity.userId ?? null],
  );
  return {
    ok: true,
    already: false,
    acceptance: {
      id: String(rows[0].id),
      pageId: String(rows[0].page_id),
      pageVersion: Number(rows[0].page_version),
      acceptedAt: rows[0].accepted_at,
    },
  };
}
