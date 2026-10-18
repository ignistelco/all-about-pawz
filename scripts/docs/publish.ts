// Publish the rewritten library into the app's document stores.
//
// Run:  bun scripts/docs/publish.ts [--dry-run]
// Env:  SUPABASE_ACCESS_TOKEN (the Management API token) and
//       SUPABASE_PROJECT_REF (or SUPABASE_URL, from which the ref is read).
//
// What it does, mirroring the app's own publish semantics
// (POST /api/admin/docs/publish and /api/admin/policies/marketplace):
//   1. Resolves the master tenant the way the app does
//      (tenants.slug = 'all-about-pawz').
//   2. Upserts doc_domains / doc_audiences / doc_sections (sections keyed
//      by their UNIQUE (tenant_id, number); an existing section's slug is
//      preserved so live /docs URLs never move).
//   3. Upserts every payload article into doc_articles as
//      status='published' with published_at set, then snapshots a new
//      doc_article_versions row whenever the body differs from the latest
//      stored version (exactly the app's version-on-publish behavior, and
//      what makes re-runs idempotent).
//   4. Upserts the §2.3 seller set into seller_policies as
//      status='published', review_state='signed_off', current_version set,
//      with a seller_policy_versions snapshot on body change.
// Prints row counts before and after. No credentials are read from disk
// here and none are printed.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DRY = process.argv.includes("--dry-run");

const TOKEN =
  process.env.SUPABASE_ACCESS_TOKEN || process.env.SUBABASE_ACCESS_TOKEN || "";
const REF =
  process.env.SUPABASE_PROJECT_REF ||
  (process.env.SUPABASE_URL || "").match(/https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1] ||
  "";
if (!TOKEN || !REF) {
  console.error("SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF (or SUPABASE_URL) are required.");
  process.exit(2);
}

const payload = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "publish", "payload.json"), "utf8"),
) as {
  domains: { number: string; slug: string; title: string; description: string; sort: number }[];
  audiences: { slug: string; label: string; sort: number }[];
  sections: { domainSlug: string; number: string; slug: string; title: string; sort: number }[];
  articles: {
    number: string; slug: string; title: string; audience: string;
    contentType: string; domainSlug: string; sectionSlug: string; sort: number; body: string;
  }[];
  sellerPolicies: { slug: string; title: string; layer: string; category: string; sort: number; body: string }[];
};

async function sql(query: string): Promise<any> {
  if (DRY) return [];
  let last: unknown = null;
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      return JSON.parse(text);
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw new Error(`Management API query failed after retries: ${last}`);
}

const q = (s: string) => `'${String(s).replace(/'/g, "''")}'`;
const DQ = "$aapwz$";
const dq = (s: string) => {
  if (s.includes(DQ)) throw new Error("body contains the dollar-quote tag");
  return `${DQ}${s}${DQ}`;
};

const sectionNumberBySlug = new Map(payload.sections.map((s) => [s.slug, s.number]));

async function main() {
  const tenantRows = await sql(
    `SELECT id::text AS id FROM public.tenants WHERE slug = 'all-about-pawz' LIMIT 1`,
  );
  const tenant = DRY ? "00000000-0000-0000-0000-000000000000" : tenantRows?.[0]?.id;
  if (!tenant) throw new Error("master tenant (slug 'all-about-pawz') not found");
  const T = q(tenant);
  console.log(`Tenant: ${tenant}${DRY ? " (dry run)" : ""}`);

  const counts = async (label: string) => {
    const rows = await sql(
      `SELECT (SELECT count(*) FROM public.doc_articles WHERE tenant_id = ${T}) AS articles,
              (SELECT count(*) FROM public.doc_articles WHERE tenant_id = ${T} AND status = 'published') AS articles_published,
              (SELECT count(*) FROM public.doc_article_versions WHERE tenant_id = ${T}) AS versions,
              (SELECT count(*) FROM public.seller_policies WHERE tenant_id = ${T}) AS seller_policies,
              (SELECT count(*) FROM public.seller_policies WHERE tenant_id = ${T} AND status = 'published') AS seller_policies_published`,
    );
    console.log(label, JSON.stringify(rows?.[0] ?? {}));
    return rows?.[0];
  };
  const before = await counts("BEFORE:");

  // --- Structure: domains, audiences, sections ------------------------------
  const domainValues = payload.domains
    .map((d) => `(${T}, ${q(d.number)}, ${q(d.slug)}, ${q(d.title)}, ${q(d.description)}, ${d.sort})`)
    .join(",\n");
  await sql(
    `INSERT INTO public.doc_domains (tenant_id, number, slug, title, description, sort)
     VALUES ${domainValues}
     ON CONFLICT (tenant_id, slug) DO UPDATE SET number = EXCLUDED.number, title = EXCLUDED.title,
       description = EXCLUDED.description, sort = EXCLUDED.sort`,
  );
  const audienceValues = payload.audiences
    .map((a) => `(${T}, ${q(a.slug)}, ${q(a.label)}, ${a.sort})`)
    .join(",\n");
  await sql(
    `INSERT INTO public.doc_audiences (tenant_id, slug, label, sort)
     VALUES ${audienceValues}
     ON CONFLICT (tenant_id, slug) DO UPDATE SET label = EXCLUDED.label, sort = EXCLUDED.sort`,
  );
  const sectionValues = payload.sections
    .map(
      (s) =>
        `(${T}, (SELECT id FROM public.doc_domains WHERE tenant_id = ${T} AND slug = ${q(s.domainSlug)}), ${q(s.number)}, ${q(s.slug)}, ${q(s.title)}, ${s.sort})`,
    )
    .join(",\n");
  await sql(
    `INSERT INTO public.doc_sections (tenant_id, domain_id, number, slug, title, sort)
     VALUES ${sectionValues}
     ON CONFLICT (tenant_id, number) DO UPDATE SET domain_id = EXCLUDED.domain_id,
       title = EXCLUDED.title, sort = EXCLUDED.sort`,
  );
  console.log("Structure upserted: domains, audiences, sections.");

  // --- Articles, batched by section ------------------------------------------
  const bySection = new Map<string, typeof payload.articles>();
  for (const a of payload.articles) {
    const list = bySection.get(a.sectionSlug) ?? [];
    list.push(a);
    bySection.set(a.sectionSlug, list);
  }
  let done = 0;
  for (const [sectionSlug, articles] of bySection) {
    const sectionNumber = sectionNumberBySlug.get(sectionSlug);
    if (!sectionNumber) throw new Error(`unknown section slug ${sectionSlug}`);
    const values = articles
      .map(
        (a) =>
          `(${T}, (SELECT id FROM public.doc_sections WHERE tenant_id = ${T} AND number = ${q(sectionNumber)}), ` +
          `${q(a.number)}, ${q(a.title)}, ${q(a.slug)}, ${q(a.audience)}, ${q(a.contentType)}, ${dq(a.body)}, ${a.sort}, 'published', now())`,
      )
      .join(",\n");
    await sql(
      `INSERT INTO public.doc_articles
         (tenant_id, section_id, number, title, slug, audience_slug, content_type, body, sort, status, published_at)
       VALUES ${values}
       ON CONFLICT (tenant_id, slug) DO UPDATE SET section_id = EXCLUDED.section_id,
         number = EXCLUDED.number, title = EXCLUDED.title, audience_slug = EXCLUDED.audience_slug,
         content_type = EXCLUDED.content_type, body = EXCLUDED.body, sort = EXCLUDED.sort,
         status = 'published', published_at = now(), updated_at = now()`,
    );
    const slugs = articles.map((a) => q(a.slug)).join(", ");
    await sql(
      `INSERT INTO public.doc_article_versions (tenant_id, article_id, version_number, title, body, change_note, published_by)
       SELECT ${T}, a.id,
              COALESCE((SELECT MAX(v.version_number) FROM public.doc_article_versions v WHERE v.article_id = a.id), 0) + 1,
              a.title, a.body, 'Library publication (document library program)', 'document-library'
         FROM public.doc_articles a
        WHERE a.tenant_id = ${T} AND a.slug IN (${slugs})
          AND NOT EXISTS (
            SELECT 1 FROM public.doc_article_versions v
             WHERE v.article_id = a.id AND v.body = a.body
          )`,
    );
    done += articles.length;
    console.log(`Articles published: ${done}/${payload.articles.length} (section ${sectionNumber})`);
  }

  // --- Seller policies ---------------------------------------------------------
  for (const p of payload.sellerPolicies) {
    await sql(
      `WITH existing AS (
         SELECT id FROM public.seller_policies WHERE tenant_id = ${T} AND slug = ${q(p.slug)}
       ), updated AS (
         UPDATE public.seller_policies sp SET title = ${q(p.title)}, layer = ${q(p.layer)},
           category = ${q(p.category)}, body = ${dq(p.body)}, status = 'published',
           review_state = 'signed_off', updated_at = now()
          WHERE sp.tenant_id = ${T} AND sp.slug = ${q(p.slug)}
          RETURNING sp.id
       ), inserted AS (
         INSERT INTO public.seller_policies (tenant_id, title, slug, layer, category, body, status, review_state, current_version)
         SELECT ${T}, ${q(p.title)}, ${q(p.slug)}, ${q(p.layer)}, ${q(p.category)}, ${dq(p.body)}, 'published', 'signed_off', 1
          WHERE NOT EXISTS (SELECT 1 FROM existing)
          RETURNING id
       )
       SELECT id FROM updated UNION ALL SELECT id FROM inserted`,
    );
    await sql(
      `UPDATE public.seller_policies sp
          SET current_version = COALESCE(sp.current_version, 1)
        WHERE sp.tenant_id = ${T} AND sp.slug = ${q(p.slug)} AND sp.current_version IS NULL`,
    );
    await sql(
      `INSERT INTO public.seller_policy_versions (tenant_id, policy_id, version, body, change_notes)
       SELECT ${T}, sp.id, sp.current_version, sp.body, 'Library publication (document library program)'
         FROM public.seller_policies sp
        WHERE sp.tenant_id = ${T} AND sp.slug = ${q(p.slug)}
          AND NOT EXISTS (
            SELECT 1 FROM public.seller_policy_versions v
             WHERE v.policy_id = sp.id AND v.body = sp.body
          )`,
    );
  }
  console.log(`Seller policies published: ${payload.sellerPolicies.length}`);

  const after = await counts("AFTER:");
  console.log("DONE.", JSON.stringify({ before, after }));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
