-- 20261177 — Affiliate §06 Shop Invites + §11 Docs Vault (RECORD ONLY;
-- applied live via Management API 2026-10-24, per the standing rule
-- that migration files are records, never the mechanism).
--
-- Tables: public.affiliate_invites (curated invite + its attribution
-- link), public.affiliate_invite_events (view/click), public
-- .affiliate_documents (vault records; files in the private
-- `affiliate-documents` storage bucket), public
-- .affiliate_document_access_log (download audit).
-- RLS enabled on affiliate_invites + affiliate_documents; the app's
-- API routes read/write through the service connection scoped by the
-- signed-in affiliate's own profile id.

create table if not exists public.affiliate_invites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  affiliate_id uuid not null references public.affiliate_profiles(id),
  link_id uuid references public.affiliate_links(id),
  code text not null unique,
  title text not null,
  message text,
  invite_type text not null default 'curated',
  product_ids uuid[] not null default '{}',
  expires_at timestamptz,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.affiliate_invite_events (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.affiliate_invites(id),
  kind text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.affiliate_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  affiliate_id uuid not null references public.affiliate_profiles(id),
  category text not null default 'business',
  name text not null,
  storage_path text,
  source text not null default 'upload',
  version int not null default 1,
  expires_at timestamptz,
  status text not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.affiliate_document_access_log (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.affiliate_documents(id),
  affiliate_id uuid not null,
  action text not null,
  created_at timestamptz not null default now()
);

alter table public.affiliate_invites enable row level security;
alter table public.affiliate_documents enable row level security;

insert into storage.buckets (id, name, public)
values ('affiliate-documents', 'affiliate-documents', false)
on conflict (id) do nothing;
