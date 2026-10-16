-- 20261099 — Website template assignment + host-resolution indexes
-- (franchise authoring spec S5/S6).
--
-- WHAT THIS MIGRATION DOES
--   1. tenants.template_key — the website template assignment of record
--      (spec S6: "assignment stored on the tenant"). The registry itself
--      is code (src/lib/site-templates.ts); this column only names which
--      registered template renders the tenant's public site. NULL = the
--      default ("house") template. No FK: template keys are code-side
--      identifiers, validated by the assignment API against the registry.
--   2. Lookup indexes for host → tenant resolution (spec S5):
--      src/lib/site-tenant.ts resolves a request host against
--      tenants.custom_domain / tenants.primary_domain on every site
--      request (60s in-process cache in front). Partial indexes keep the
--      lookup off a sequential scan as the tenant count grows.
--
-- Idempotent: safe to re-run.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS template_key text;

CREATE INDEX IF NOT EXISTS tenants_custom_domain_idx
  ON public.tenants (lower(custom_domain))
  WHERE custom_domain IS NOT NULL;

CREATE INDEX IF NOT EXISTS tenants_primary_domain_idx
  ON public.tenants (lower(primary_domain))
  WHERE primary_domain IS NOT NULL;
