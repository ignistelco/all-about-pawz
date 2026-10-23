-- 20261163 — two live defects closed (verified against the live catalog 2026-10-23):
--
-- 1. public.order_customers did not exist live, while
--    src/lib/auth/enroll-customer.ts upserts into it on every purchase-source
--    enrollment (the Orders-CRM customer row; see that file's §4 comment).
--    The INSERT threw on every purchase enrollment. This creates the table
--    to the writer's contract: unique (tenant_id, lower(email)) for the
--    ON CONFLICT target, nullable auth_user_id back-link, RETURNING id.
--
-- 2. lms.lms_roles exists only in the lms schema, which is NOT exposed
--    through the API (PostgREST PGRST106: only public, graphql_public are
--    exposed), so the supabase-js lookups in src/app/auth/callback/route.ts
--    and src/proxy.ts errored and LMS roles never resolved. Rather than
--    exposing the whole lms schema, this adds ONE caller-scoped function
--    in public: it returns only the caller's own active roles (auth.uid()),
--    so no caller can enumerate anyone else's roles.
--
-- House schema rules: FKs on relationships, RLS enabled, B-Tree indexes on
-- FK columns. Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS public.order_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  auth_user_id uuid,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE public.order_customers
    ADD CONSTRAINT order_customers_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES public.tenants (id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.order_customers
    ADD CONSTRAINT order_customers_auth_user_fk
    FOREIGN KEY (auth_user_id) REFERENCES auth.users (id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS order_customers_tenant_email_unique
  ON public.order_customers (tenant_id, lower(email));
CREATE INDEX IF NOT EXISTS order_customers_tenant_idx
  ON public.order_customers (tenant_id);
CREATE INDEX IF NOT EXISTS order_customers_auth_user_idx
  ON public.order_customers (auth_user_id);

ALTER TABLE public.order_customers ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.get_my_lms_roles()
RETURNS TABLE (role text, status text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, lms
AS $$
  SELECT r.role, r.status
  FROM lms.lms_roles r
  WHERE r.user_id = auth.uid()
    AND r.status = 'active'
$$;

REVOKE ALL ON FUNCTION public.get_my_lms_roles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_lms_roles() TO authenticated;
