-- 20261139_state_rules_seed.sql
-- Seed the onboarding engine's state_rules (20261136) FROM the
-- platform's existing legal dataset, clinical.state_vcpr_rules
-- (51 rows; 11 with virtual_vcpr_allowed = true at seed time).
--
-- Why: state_vcpr_rules is the platform's own reviewed legal data —
-- since the 2026-10-16 ruling it serves as reference data for the
-- telemedicine intake signup-gate's attestation conversion. The
-- engine's vet state-eligibility branch (spec §4: state_rules lookup
-- after V1, before V2 onward) must NOT start empty, or every state —
-- including the 11 the platform's lawyers already cleared — would
-- default to referral-only on day one. This seed makes engine
-- eligibility work day-one for exactly the jurisdictions the platform
-- has already recorded; any jurisdiction absent after seeding still
-- defaults to NOT eligible (referral-only), the safe default.
--
-- Mapping: state_code (char, space-padded) → jurisdiction (trimmed);
-- virtual_vcpr_allowed → telemedicine_vcpr_allowed; effective_date /
-- checked_at from the source's legal-review timestamps when present.
-- The source table has NO source_url column — source_url is left NULL
-- rather than inventing a citation. The source's richer columns
-- (synchronous-video requirement, day limits, controlled-substance /
-- compounding / extra-label flags) have no home in state_rules and
-- stay on state_vcpr_rules for the surfaces that read them.
--
-- Idempotent: ON CONFLICT (jurisdiction) DO NOTHING — re-running
-- never overwrites a state_rules row ops has since edited, and never
-- duplicates. Runs after 20261136 by migration order.

insert into public.state_rules (jurisdiction, telemedicine_vcpr_allowed, effective_date, source_url, checked_at)
select
  btrim(r.state_code),
  r.virtual_vcpr_allowed,
  coalesce(r.legal_reviewed_at, r.created_at)::date,
  null,
  coalesce(r.legal_reviewed_at, r.updated_at)
from clinical.state_vcpr_rules r
where btrim(r.state_code) <> ''
on conflict (jurisdiction) do nothing;
