-- 20261150_fsm_schema_hardening.sql
-- RECORD of DDL applied live via the Supabase Management API (2026-10-18).
--
-- The FSM tables created by 20261147 (jurisdiction_rules) and 20261149
-- (fsm_transitions) shipped WITHOUT row-level security and without the
-- foreign key the jurisdiction relationship calls for — every sibling
-- onboarding table (onboarding_cases, onboarding_events, state_rules,
-- capabilities) runs RLS-enabled with zero policies (backend/service
-- access only). This migration brings the two tables to the house
-- standard:
--   * RLS ENABLED on both (not forced, zero policies — same posture as
--     state_rules; the app's pg path and the service role are unaffected,
--     the Data API roles get nothing).
--   * jurisdiction_rules.jurisdiction -> state_rules(jurisdiction) FK
--     (state_rules.jurisdiction is UNIQUE; all 51 jurisdictions matched
--     with zero orphans at apply time), plus a B-Tree index on the FK
--     column per the platform indexing mandate.
-- fsm_transitions carries no FK: it IS the definition table (states and
-- types are defined by its rows, there is no registry table to reference);
-- its integrity is the primary key + UNIQUE (type, from_state, event,
-- guard) + the (type, from_state, event) lookup index from 20261149.

ALTER TABLE public.fsm_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jurisdiction_rules ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jurisdiction_rules_jurisdiction_fk') THEN
    ALTER TABLE public.jurisdiction_rules
      ADD CONSTRAINT jurisdiction_rules_jurisdiction_fk
      FOREIGN KEY (jurisdiction) REFERENCES public.state_rules(jurisdiction);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS jurisdiction_rules_jurisdiction_idx
  ON public.jurisdiction_rules (jurisdiction);
