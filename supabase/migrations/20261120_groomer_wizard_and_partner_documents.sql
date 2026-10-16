-- 20261120 — Grooming-partner 10-step wizard + shared partner document store.
-- RECORD ONLY (Sunny ruling: schema applies in Supabase; migration files are
-- records). Numbered after Crew A's 20261119 (wizard draft columns +
-- partner_application_documents). Every statement is IF NOT EXISTS /
-- ADD COLUMN IF NOT EXISTS so this file merges cleanly in either order
-- with 20261119: whichever lands second is a no-op where shapes agree.
--
-- What this adds:
--   1. grooming_partner_applications: the wizard packet columns the
--      10-step groomer wizard writes (draft steps, resume token, entity /
--      tax / bank last-4 facts, policy acceptance, service states,
--      submit + review + activation stamps).
--   2. partner_application_documents: the shared document store for all
--      partner wizards (application_kind 'groomer' | 'seller' | 'vet' |
--      'pharmacy'). Objects live in the private Supabase Storage bucket
--      'partner-documents'; rows carry metadata only.
--   3. The same wizard draft columns on seller_partner_applications and
--      clinical.vet_partner_applications (guarded — 20261119's job; the
--      guards make the overlap harmless).

-- ── 1. Groomer wizard packet ─────────────────────────────────────────
alter table public.grooming_partner_applications
  add column if not exists wizard_steps jsonb not null default '{}'::jsonb,
  add column if not exists current_step integer not null default 1,
  add column if not exists resume_token text,
  add column if not exists entity_type text,
  add column if not exists tax_id_last4 text,
  add column if not exists bank_name text,
  add column if not exists bank_account_last4 text,
  add column if not exists bank_routing_last4 text,
  add column if not exists service_states text,
  add column if not exists policies_accepted_at timestamptz,
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_by text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists activated_tenant_id uuid;

create unique index if not exists idx_grooming_partner_apps_resume_token
  on public.grooming_partner_applications (resume_token)
  where resume_token is not null;

comment on column public.grooming_partner_applications.wizard_steps is
  'Per-step wizard payloads keyed by step number (1..10), written by the draft API; the structured columns are projected from it at finalize.';
comment on column public.grooming_partner_applications.status is
  'draft → submitted → in_review → approved (activated) / rejected; lead_only activation lands on active.';

-- ── 2. Shared partner document store ─────────────────────────────────
create table if not exists public.partner_application_documents (
  id             uuid        primary key default gen_random_uuid(),
  tenant_id      uuid        not null,
  application_kind text      not null check (application_kind in ('groomer', 'seller', 'vet', 'pharmacy')),
  application_id uuid        not null,
  step           integer     not null,
  doc_type       text        not null,
  filename       text        not null,
  mime_type      text,
  size_bytes     integer,
  storage_bucket text        not null default 'partner-documents',
  storage_key    text        not null,
  sha256         text,
  status         text        not null default 'uploaded',
  created_at     timestamptz not null default now()
);

create index if not exists idx_partner_app_docs_application
  on public.partner_application_documents (application_kind, application_id, step);

comment on table public.partner_application_documents is
  'Documents uploaded inside partner onboarding wizards. Objects live in the private partner-documents storage bucket under {tenant}/{kind}/{application}/{doc}.';

-- ── 3. Same draft columns for the sibling wizards (guarded) ─────────
alter table public.seller_partner_applications
  add column if not exists wizard_steps jsonb not null default '{}'::jsonb,
  add column if not exists current_step integer not null default 1,
  add column if not exists resume_token text;

alter table clinical.vet_partner_applications
  add column if not exists wizard_steps jsonb not null default '{}'::jsonb,
  add column if not exists current_step integer not null default 1,
  add column if not exists resume_token text;
