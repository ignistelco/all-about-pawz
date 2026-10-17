-- 20261141_seller_login_activity.sql
-- RECORD ONLY — applied live via the Supabase Management API
-- (2026-10-17) and verified against the catalog after applying.
--
-- public.seller_login_activity — the last-login context store behind
-- the seller new-login security notification (src/lib/sellers/
-- login-security.ts, wired from the three session-issuing auth
-- routes). Each seller sign-in appends one row (ip_address,
-- user_agent); the alert decision compares the newest row's context
-- against the previous one — a first-ever login records silently, a
-- same-context login records without an alert, a changed context
-- fires the `security` notification (which ignores preference
-- toggles by design).
--
-- Append-only audit shape: no updated_at, so no touch_updated_at
-- trigger is attached (the function is never created or replaced
-- here regardless).
--
-- House style: tenant_id + seller_id scoping in every statement;
-- seller_id is an FK to public.sellers(id) (seller-owned store);
-- RLS ENABLED with ZERO policies, NOT forced; B-Tree index on the
-- read path (latest login per seller). Idempotent — safe to re-run.

create table if not exists public.seller_login_activity (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists seller_login_activity_tenant_seller_created_idx
  on public.seller_login_activity (tenant_id, seller_id, created_at desc);
alter table public.seller_login_activity enable row level security;
