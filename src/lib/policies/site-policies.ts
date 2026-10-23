// Site policies — the single-store layer (S1, franchise-authoring spec).
//
// Site policies live in the Document Center doc store as
// doc_articles(content_type='policy', Legal Policies domain). This module is
// the pg-side reader/writer every former public.policies consumer now uses:
//   - /api/admin/policies (admin CRUD compatibility surface)
//   - /api/admin/cms/actions upsertPolicy (CMS Quick Actions)
//   - /api/employee/policies (staff read leg)
// Public rendering goes through repo.list("policies"), which reads the same
// doc store over PostgREST (see src/lib/repo.ts).
// public.policies is retired as a write target; it is never read or written
// here. No DROP — the table stays until the owner verifies and decides.

type PgClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
};

export function slugifyPolicyTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export interface SitePolicy {
  id: string;
  title: string;
  body: string | null;
  order: number | null;
  slug: string;
  status: string;
  createdAt: string | null;
  updatedAt: string | null;
  tenant_id: string;
}

export function mapDocPolicy(row: any): SitePolicy {
  return {
    id: String(row.id),
    title: row.title,
    body: row.body ?? null,
    order: row.sort ?? null,
    slug: row.slug,
    status: row.status,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
    tenant_id: row.tenant_id,
  };
}

const POLICY_COLS = `id, tenant_id, title, slug, body, sort, status, created_at, updated_at`;

/** First Legal Policies section for the tenant, or null (section_id is nullable). */
export async function legalSectionId(c: PgClient, tenant: string): Promise<string | null> {
  const { rows } = await c.query(
    `SELECT s.id FROM public.doc_sections s
       JOIN public.doc_domains d ON d.id = s.domain_id AND d.tenant_id = s.tenant_id
      WHERE s.tenant_id = $1 AND d.slug = 'legal'
      ORDER BY s.sort ASC NULLS LAST, s.number ASC LIMIT 1`,
    [tenant],
  );
  return rows[0]?.id ?? null;
}

/** All policy articles for a tenant (any status — admin view). */
export async function listDocPolicies(c: PgClient, tenant: string): Promise<SitePolicy[]> {
  const { rows } = await c.query(
    `SELECT ${POLICY_COLS} FROM public.doc_articles
      WHERE tenant_id = $1 AND content_type = 'policy'
      ORDER BY sort ASC NULLS LAST, title ASC`,
    [tenant],
  );
  return rows.map(mapDocPolicy);
}

/** Published policy articles only — the public / employee read contract. */
export async function listPublishedDocPolicies(c: PgClient, tenant: string): Promise<SitePolicy[]> {
  const { rows } = await c.query(
    `SELECT ${POLICY_COLS} FROM public.doc_articles
      WHERE tenant_id = $1 AND content_type = 'policy' AND status = 'published'
      ORDER BY sort ASC NULLS LAST, title ASC`,
    [tenant],
  );
  return rows.map(mapDocPolicy);
}

export async function getDocPolicy(c: PgClient, tenant: string, id: string): Promise<SitePolicy | null> {
  const { rows } = await c.query(
    `SELECT ${POLICY_COLS} FROM public.doc_articles
      WHERE tenant_id = $1 AND content_type = 'policy' AND id::text = $2 LIMIT 1`,
    [tenant, id],
  );
  return rows[0] ? mapDocPolicy(rows[0]) : null;
}

async function mintNextVersion(c: PgClient, tenant: string, article: any, changeNote: string): Promise<void> {
  await c.query(
    `INSERT INTO public.doc_article_versions
       (tenant_id, article_id, version_number, title, body, change_note)
     SELECT $1, $2::uuid, COALESCE(MAX(version_number), 0) + 1, $3, $4, $5
       FROM public.doc_article_versions
      WHERE tenant_id = $1 AND article_id = $2::uuid`,
    [tenant, article.id, article.title, article.body, changeNote],
  );
}

/** Create a published policy article + version 1 (legacy live-on-save semantics). */
export async function createDocPolicy(
  c: PgClient, tenant: string, title: string, body: string,
): Promise<SitePolicy> {
  const slug = slugifyPolicyTitle(title);
  const sectionId = await legalSectionId(c, tenant);
  const { rows } = await c.query(
    `INSERT INTO public.doc_articles
       (tenant_id, section_id, title, slug, audience_slug, content_type, status, body, sort, published_at)
     VALUES ($1, $2::uuid, $3, $4, 'buyer', 'policy', 'published', $5,
             COALESCE((SELECT MAX(sort) FROM public.doc_articles WHERE tenant_id = $1 AND content_type = 'policy'), 0) + 1,
             now())
     RETURNING ${POLICY_COLS}`,
    [tenant, sectionId, title, slug, body],
  );
  const article = rows[0];
  await mintNextVersion(c, tenant, article, "Created via site-policy writer (doc store)");
  return mapDocPolicy(article);
}

/** Update title/body; a published article gets a fresh version row. */
export async function updateDocPolicy(
  c: PgClient, tenant: string, id: string, title: string, body: string,
): Promise<SitePolicy | null> {
  const slug = slugifyPolicyTitle(title);
  const { rows } = await c.query(
    `UPDATE public.doc_articles
        SET title = $3, body = $4, slug = $5, updated_at = now()
      WHERE tenant_id = $1 AND content_type = 'policy' AND id::text = $2
      RETURNING ${POLICY_COLS}`,
    [tenant, id, title, body, slug],
  );
  if (!rows[0]) return null;
  if (rows[0].status === "published") {
    await mintNextVersion(c, tenant, rows[0], "Edited via site-policy writer (doc store)");
  }
  return mapDocPolicy(rows[0]);
}

/** Find-or-create/update by slugified title — the CMS Quick Action contract. */
export async function upsertDocPolicy(
  c: PgClient, tenant: string, title: string, body: string | null,
): Promise<{ policy: SitePolicy; created: boolean }> {
  const slug = slugifyPolicyTitle(title);
  const { rows: existing } = await c.query(
    `SELECT ${POLICY_COLS} FROM public.doc_articles
      WHERE tenant_id = $1 AND content_type = 'policy' AND slug = $2 LIMIT 1`,
    [tenant, slug],
  );
  if (existing[0]) {
    const { rows } = await c.query(
      `UPDATE public.doc_articles
          SET title = $3, body = COALESCE($4, body), updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid
        RETURNING ${POLICY_COLS}`,
      [tenant, existing[0].id, title, body],
    );
    const updated = rows[0];
    if (updated?.status === "published" && body !== null && body !== existing[0].body) {
      await mintNextVersion(c, tenant, updated, "Edited via CMS Quick Action (doc store)");
    }
    return { policy: mapDocPolicy(updated), created: false };
  }
  const created = await createDocPolicy(c, tenant, title, body ?? "");
  return { policy: created, created: true };
}

/**
 * H1 publish propagation — the marketplace policy desk
 * (/api/admin/policies/marketplace) publishes into seller_policies, but
 * the customer / employee / telemed / public policy surfaces read THIS
 * doc store. Publishing a marketplace policy therefore mirrors it here:
 * find-or-create the doc policy of the same title, set its body to the
 * published text, and set its status to match (published ↔ draft), so a
 * publish — or an unpublish — actually reaches the surfaces that read
 * policies. A body change on a published article mints the next
 * doc_article_versions row, like every doc-store write. Keyed by the
 * slugified title, the same key the CMS upsert contract uses.
 */
export async function syncMarketplacePolicyToDocStore(
  c: PgClient,
  tenant: string,
  input: { title: string; body: string | null; published: boolean },
): Promise<{ docPolicyId: string; created: boolean }> {
  const slug = slugifyPolicyTitle(input.title);
  const { rows: existing } = await c.query(
    `SELECT ${POLICY_COLS} FROM public.doc_articles
      WHERE tenant_id = $1 AND content_type = 'policy' AND slug = $2 LIMIT 1`,
    [tenant, slug],
  );
  if (!existing[0]) {
    if (!input.published) return { docPolicyId: "", created: false };
    const created = await createDocPolicy(c, tenant, input.title, input.body ?? "");
    return { docPolicyId: created.id, created: true };
  }
  const before = existing[0];
  const { rows } = await c.query(
    `UPDATE public.doc_articles
        SET title = $3, body = COALESCE($4, body),
            status = $5,
            published_at = CASE WHEN $5 = 'published' THEN COALESCE(published_at, now()) ELSE published_at END,
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid
      RETURNING ${POLICY_COLS}`,
    [tenant, before.id, input.title, input.body, input.published ? "published" : "draft"],
  );
  const updated = rows[0];
  if (
    updated &&
    input.published &&
    input.body !== null &&
    input.body !== before.body
  ) {
    await mintNextVersion(c, tenant, updated, "Published from the marketplace policy desk (H1 propagation)");
  }
  return { docPolicyId: updated ? String(updated.id) : String(before.id), created: false };
}
