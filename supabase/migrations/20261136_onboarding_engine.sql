-- 20261136_onboarding_engine.sql
-- ONE onboarding engine for every third-party type (owner production
-- guidance, 2026-10-17 — ONBOARDING_ENGINE_SPEC.md): a single case state
-- machine, a configurable gate list per applicant type (G0..G14 shared
-- building blocks), typed deterministic question blocks, and per-state
-- capability records for vets. NOT per-type state machines.
--
-- House style, matching the seller/social tables:
--   * tenant_id scoping on the case (child rows carry tenancy transitively
--     through case_id, exactly as the engine contract specifies them);
--     all access is server-side via the pg data layer (src/lib/onboarding)
--     with tenant checks in code.
--   * RLS ENABLED with ZERO policies on every table — the house pattern.
--     Status columns are writable only by backend code (the engine lib)
--     or vendor webhooks; RLS does not enforce the workflow (§7).
--   * B-Tree indexes on every foreign key (standing platform mandate:
--     marketplace/onboarding queries must never seq-scan).
--   * touch_updated_at is NEVER created or replaced here; the trigger is
--     attached only to tables with updated_at and only if the host
--     function already exists (the 20261127 pattern).
--   * Idempotent: IF NOT EXISTS / DO-guards throughout — safe to re-run.
--
-- SSN / bank details / ID images are NEVER stored by this schema: vendors
-- (Stripe Connect / Persona pattern) hold them; gates store only
-- evidence_ref tokens + results (§7).

-- Cases ---------------------------------------------------------------------
create table if not exists public.onboarding_cases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid,
  applicant_email text not null,
  type text not null check (type in (
    'individual_seller','business_seller','groomer','pharmacy',
    'veterinarian','manufacturer','franchise')),
  state text not null default 'DRAFT' check (state in (
    'DRAFT','CLASSIFIED','AGE_CLEARED','ACCOUNT_VERIFIED','IN_GATES',
    'READY_FOR_REVIEW','UNDER_REVIEW','NEEDS_INFO','BLOCKED_PENDING',
    'APPROVED','ACTIVE','RESTRICTED','SUSPENDED','OFFBOARDED','REJECTED')),
  config_version integer not null default 1,
  -- metadata.determinations[] holds platform determination records
  -- (e.g. V31 employment classification: {kind, determination, basis,
  -- decided_by, at}) — determinations are recorded BY the platform,
  -- never captured as applicant acknowledgment checkboxes (§7).
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists onboarding_cases_tenant_state_idx
  on public.onboarding_cases (tenant_id, state);
create index if not exists onboarding_cases_tenant_type_idx
  on public.onboarding_cases (tenant_id, type);
create index if not exists onboarding_cases_user_idx
  on public.onboarding_cases (user_id) where user_id is not null;
create index if not exists onboarding_cases_email_idx
  on public.onboarding_cases (tenant_id, applicant_email);
alter table public.onboarding_cases enable row level security;

-- Gates (one row per case per gate key; instantiated from the type's
-- configured gate list at case creation — see src/lib/onboarding) ---------
create table if not exists public.onboarding_gates (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.onboarding_cases(id) on delete cascade,
  gate_key text not null check (gate_key in (
    'G0','G1','G2','G3','G4','G5','G6','G7','G8',
    'G9','G10','G11','G12','G13','G14')),
  status text not null default 'pending' check (status in (
    'pending','in_progress','passed','failed','blocked','needs_info',
    'waived','not_applicable','pending_vendor')),
  attempts integer not null default 0,
  evidence_ref text,
  decided_by text,
  data jsonb not null default '{}'::jsonb,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, gate_key)
);
create index if not exists onboarding_gates_case_idx
  on public.onboarding_gates (case_id);
create index if not exists onboarding_gates_status_idx
  on public.onboarding_gates (status) where status in ('pending','in_progress','pending_vendor','blocked','needs_info');
create index if not exists onboarding_gates_expires_idx
  on public.onboarding_gates (expires_at) where expires_at is not null;
alter table public.onboarding_gates enable row level security;

-- Events (append-only audit log; one row per transition, written in the
-- same transaction as the state change by the engine lib) -----------------
create table if not exists public.onboarding_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.onboarding_cases(id) on delete cascade,
  from_state text,
  to_state text not null,
  actor text not null,
  reason text,
  evidence_ref text,
  created_at timestamptz not null default now()
);
create index if not exists onboarding_events_case_idx
  on public.onboarding_events (case_id, created_at);
alter table public.onboarding_events enable row level security;

-- Capabilities (per-state for vets, §4: status lifecycle UNVERIFIED →
-- LICENSE_PENDING → VERIFIED → ACTIVE_TELEMEDICINE / ACTIVE_REFERRAL_ONLY,
-- ACTIVE_* → LAPSED → VERIFIED on renewal. Matching reads only
-- ACTIVE_TELEMEDICINE rows. Generic by design: other types record their
-- own capability names/statuses here.) --------------------------------------
create table if not exists public.capabilities (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.onboarding_cases(id) on delete cascade,
  capability text not null,
  jurisdiction text not null,
  status text not null default 'UNVERIFIED',
  license_no text,
  expires_at timestamptz,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, capability, jurisdiction)
);
create index if not exists capabilities_case_idx
  on public.capabilities (case_id);
create index if not exists capabilities_lookup_idx
  on public.capabilities (capability, jurisdiction, status);
create index if not exists capabilities_expires_idx
  on public.capabilities (expires_at) where expires_at is not null;
alter table public.capabilities enable row level security;

-- State rules (reference data for the vet state-eligibility branch, §4:
-- looked up per state from V1 BEFORE V2 onward. Seeded/maintained by
-- ops tooling, never by applicants.) ---------------------------------------
create table if not exists public.state_rules (
  id uuid primary key default gen_random_uuid(),
  jurisdiction text not null,
  telemedicine_vcpr_allowed boolean not null,
  effective_date date,
  source_url text,
  checked_at timestamptz,
  unique (jurisdiction)
);
alter table public.state_rules enable row level security;

-- updated_at triggers (host touch_updated_at, only if it exists) -----------
do $$
declare t text;
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'touch_updated_at') then
    foreach t in array array['onboarding_cases','onboarding_gates','capabilities'] loop
      execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
      execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
    end loop;
  end if;
end $$;
