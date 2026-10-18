-- 20261143_site_templates.sql
-- RECORD ONLY — applied live via the Supabase Management API
-- (2026-10-17) and verified against the catalog after applying.
--
-- Template Builder substrate (Franchise Management Portal, owner spec
-- 2026-10-17). Until now website templates were CODE: a two-entry
-- registry in src/lib/site-templates.ts ('house', 'salon') that only a
-- developer could extend. The admin is supposed to CREATE templates in
-- the Franchise Management Portal and franchise owners apply them.
--
--   public.site_templates — admin-authored templates as DATA: a name,
--     a description, and an ordered blocks array (jsonb) composed from
--     the site's existing section vocabulary (hero, services,
--     difference, testimonial, pawzsly, gallery, booking, contact,
--     cta), each block optionally carrying heading/eyebrow/body content
--     overrides in the house CMS idiom. status 'draft' templates are
--     invisible to tenants; 'published' ones join the code registry in
--     every template list (master assignment + My Website) and render
--     through the generic composition renderer. The two code templates
--     keep their bespoke compositions and are NOT rows here.
--
--   tenants.website_mode — HOW a tenant's website is provided:
--     'template' (a platform template renders their domain, the
--     default) or 'wordpress' (their site is their connected
--     WordPress; see 20261144). The franchise tier offers exactly these
--     two ways (owner, 2026-10-17).
--
-- House style: RLS ENABLED with ZERO policies (service-role access
-- only); B-Tree index on the read path (status).

CREATE TABLE IF NOT EXISTS public.site_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.site_templates ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS site_templates_status_idx ON public.site_templates (status);

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS website_mode text NOT NULL DEFAULT 'template';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tenants_website_mode_check'
  ) THEN
    ALTER TABLE public.tenants
      ADD CONSTRAINT tenants_website_mode_check
      CHECK (website_mode IN ('template', 'wordpress'));
  END IF;
END $$;
