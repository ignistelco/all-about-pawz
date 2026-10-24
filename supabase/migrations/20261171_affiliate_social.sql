-- 20261171 — Affiliate social publishing (owner directive 2026-10-23:
-- affiliates publish to their own social accounts from the portal,
-- tracked alongside their links and commissions).
--
-- The seller social module (20261127) keys everything to
-- public.sellers — an affiliate is not a seller, so the affiliate
-- surface gets its own account/post tables and REUSES the module's
-- platform layer unchanged: the same operator keys
-- (social_platform_apps), the same OAuth helpers, the same adapters,
-- the same AES-GCM token vault (social_oauth_tokens, keyed by this
-- table's account ids). OAuth state is affiliate-scoped here because
-- social_oauth_states.seller_id is NOT NULL with no affiliate home.
--
-- Posture per the standing schema rule: FKs where a relationship
-- exists, RLS enabled (zero policies = backend-only, the house
-- pattern), B-Tree indexes on the FK columns.

create table if not exists public.affiliate_social_oauth_states (
  state text primary key,
  tenant_id uuid not null,
  affiliate_id uuid not null references public.affiliate_profiles(id),
  platform public.social_platform not null,
  pkce_verifier text,
  shop text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.affiliate_social_oauth_states enable row level security;
create index if not exists affiliate_social_oauth_states_affiliate_idx
  on public.affiliate_social_oauth_states (affiliate_id);

create table if not exists public.affiliate_social_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  affiliate_id uuid not null references public.affiliate_profiles(id),
  platform public.social_platform not null,
  platform_account_id text not null,
  display_name text,
  handle text,
  avatar_url text,
  status text not null default 'connected',
  access_status text not null default 'approved',
  scopes text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, affiliate_id, platform, platform_account_id)
);
alter table public.affiliate_social_accounts enable row level security;
create index if not exists affiliate_social_accounts_affiliate_idx
  on public.affiliate_social_accounts (affiliate_id);
create index if not exists affiliate_social_accounts_tenant_idx
  on public.affiliate_social_accounts (tenant_id);

create table if not exists public.affiliate_social_posts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  affiliate_id uuid not null references public.affiliate_profiles(id),
  account_id uuid not null references public.affiliate_social_accounts(id),
  body text not null,
  link_url text,
  media_url text,
  media_mime text,
  status text not null default 'publishing'
    check (status in ('publishing', 'published', 'failed', 'unknown')),
  platform_post_id text,
  platform_url text,
  error text,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  published_at timestamptz
);
alter table public.affiliate_social_posts enable row level security;
create index if not exists affiliate_social_posts_affiliate_idx
  on public.affiliate_social_posts (affiliate_id);
create index if not exists affiliate_social_posts_account_idx
  on public.affiliate_social_posts (account_id);
create index if not exists affiliate_social_posts_tenant_idx
  on public.affiliate_social_posts (tenant_id);
