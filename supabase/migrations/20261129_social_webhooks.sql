-- ==========================================================================
-- 20261129 — Social publishing: module webhook tables (SCHEMA GAP RECORD).
--
-- src/lib/social/publish/webhooks.ts (deliverPostWebhooks, called from the
-- publish engine's rollup on terminal post states) reads
-- public.social_webhook_endpoints and writes public.social_webhook_deliveries.
-- Neither table exists in the live catalog (verified 2026-10-16): Sunny's
-- 20261127_social_module.sql deliberately left module-level webhooks
-- optional, and the engine currently swallows the failure, so post
-- webhooks silently never deliver. This record closes the gap in the
-- module's own shape so the ported code works as written.
--
-- RECORD ONLY — not applied by the import branch. Apply live via the
-- Management API on the owner's go, like 20261127/20261128.
-- Idempotent throughout; additive only; ZERO DROP TABLE.
-- House posture (20261127 pattern): RLS enabled, ZERO policies; all access
-- is server-side with tenant scoping enforced in code.
-- ==========================================================================

create table if not exists public.social_webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid references public.sellers(id) on delete restrict,
  url text not null check (char_length(url) <= 2048),
  secret_ciphertext text not null,           -- vault envelope JSON (X-Pawz-Signature HMAC key)
  status text not null default 'active' check (status in ('active','paused','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists social_webhook_endpoints_tenant_idx
  on public.social_webhook_endpoints (tenant_id, status);
alter table public.social_webhook_endpoints enable row level security;

create table if not exists public.social_webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  endpoint_id uuid not null references public.social_webhook_endpoints(id) on delete restrict,
  tenant_id uuid not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','delivered','failed')),
  response_status int,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists social_webhook_deliveries_endpoint_idx
  on public.social_webhook_deliveries (endpoint_id, created_at desc);
alter table public.social_webhook_deliveries enable row level security;
