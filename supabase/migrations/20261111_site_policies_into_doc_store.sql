-- 20261095 — S1: site policies move into the Document Center doc store.
-- Additive only: copies public.policies rows into public.doc_articles
-- (content_type='policy', Legal Policies domain, master/each owning tenant,
-- published, version 1 minted). public.policies is NOT dropped and is NOT
-- written by this migration — it stays until the parent verifies the
-- repointed readers tie out (owner's duplicate-table decision).
-- Idempotent: doc_articles has UNIQUE (tenant_id, slug); the copy uses
-- ON CONFLICT DO NOTHING, and version 1 is minted only where none exists.

INSERT INTO public.doc_articles
  (tenant_id, section_id, title, slug, audience_slug, content_type, status,
   body, sort, published_at, created_at, updated_at)
SELECT
  p.tenant_id,
  (SELECT s.id
     FROM public.doc_sections s
     JOIN public.doc_domains d
       ON d.id = s.domain_id AND d.tenant_id = s.tenant_id
    WHERE s.tenant_id = p.tenant_id AND d.slug = 'legal'
    ORDER BY s.sort ASC NULLS LAST, s.number ASC
    LIMIT 1),
  p.title,
  NULLIF(
    regexp_replace(
      regexp_replace(lower(p.title), '[''’]', '', 'g'),
      '[^a-z0-9]+', '-', 'g'),
    ''),
  'buyer',
  'policy',
  'published',
  p.body,
  COALESCE(p."order", 0),
  COALESCE(p."updatedAt", now()),
  COALESCE(p."createdAt", now()),
  COALESCE(p."updatedAt", now())
FROM public.policies p
WHERE p.title IS NOT NULL AND btrim(p.title) <> ''
  AND NULLIF(
    regexp_replace(
      regexp_replace(lower(p.title), '[''’]', '', 'g'),
      '[^a-z0-9]+', '-', 'g'),
    '') IS NOT NULL
ON CONFLICT (tenant_id, slug) DO NOTHING;

-- Mint version 1 for every copied policy article that has no versions yet,
-- so the publish/version flow owns them from day one.
INSERT INTO public.doc_article_versions
  (tenant_id, article_id, version_number, title, body, change_note, published_by, published_at)
SELECT a.tenant_id, a.id, 1, a.title, a.body,
       'Migrated from public.policies (S1 consolidation, 20261095)', NULL, COALESCE(a.published_at, now())
  FROM public.doc_articles a
 WHERE a.content_type = 'policy'
   AND a.status = 'published'
   AND NOT EXISTS (
     SELECT 1 FROM public.doc_article_versions v
      WHERE v.tenant_id = a.tenant_id AND v.article_id = a.id)
ON CONFLICT (tenant_id, article_id, version_number) DO NOTHING;
