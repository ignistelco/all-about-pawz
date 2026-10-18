-- 20261148: the onboarding question-flow FSM storage (owner spec
-- 2026-10-18). Flows as DATA: one row per transition in fsm_transitions;
-- a new state is an inserted row, no deploy. The backend advance()
-- function (src/lib/onboarding/fsm.ts) is the only writer of case FSM
-- state; every transition it fires appends an onboarding_events row
-- (reason = 'fsm:<event>') — the existing append-only event log.
--
-- Applied live via the Supabase Management API; this file is the record.
-- Idempotent.

-- One row per transition: δ(type, from_state, event, guard) = to_state.
-- guard is a key from the engine's closed guard vocabulary (fsm-defs.ts
-- GuardKey), evaluated against jurisdiction_rules + case facts — never
-- arbitrary code. NULL guard = the transition is unconditional.
create table if not exists public.fsm_transitions (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  from_state text not null,
  event text not null,
  guard text,
  to_state text not null,
  note text,
  created_at timestamptz not null default now(),
  unique (type, from_state, event, guard)
);

create index if not exists fsm_transitions_lookup_idx
  on public.fsm_transitions (type, from_state, event);

comment on table public.fsm_transitions is
  'Onboarding question-flow FSM transitions as data (owner spec 2026-10-18). type is an applicant type, ''*'' for shared rows, or ''franchise_location'' for the per-location child machine. to_state ''RETURN'' resolves to the case''s stored fsm_return_state.';

-- Child FSM instances (franchise locations): one row per location of a
-- franchise case; each child carries its own current state so one
-- location's failure never rolls back the others.
create table if not exists public.fsm_child_instances (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.onboarding_cases(id) on delete cascade,
  child_key text not null,
  machine text not null,
  current_state text not null,
  return_state text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, child_key)
);

create index if not exists fsm_child_instances_case_idx
  on public.fsm_child_instances (case_id);

-- The case carries its FSM position: exactly one active state, the
-- return state while NEEDS_INFO / MANUAL_REVIEW is raised, and the
-- jurisdiction the guards evaluate against.
alter table public.onboarding_cases
  add column if not exists current_fsm_state text;
alter table public.onboarding_cases
  add column if not exists fsm_return_state text;
alter table public.onboarding_cases
  add column if not exists fsm_jurisdiction text;
