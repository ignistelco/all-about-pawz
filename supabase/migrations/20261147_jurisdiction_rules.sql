-- 20261147: jurisdiction_rules — the per-(type, jurisdiction) rule table
-- the onboarding FSM guards read (owner spec 2026-10-18).
--
-- Generalizes the live state_rules (telemedicine_vcpr_allowed per
-- jurisdiction) WITHOUT breaking its existing readers (referral
-- delivery, engine branch, telemed track): state_rules stays intact and
-- jurisdiction_rules is seeded FROM it. Each row adds the FSM guard
-- inputs for one applicant type in one jurisdiction: age of majority,
-- telemedicine eligibility (veterinarian), required documents, and an
-- eligibility bag for type-specific guard facts.
--
-- Age of majority values verified 2026-10-18 against Cornell Law
-- Institute (LII) Wex, "age of majority"
-- (https://www.law.cornell.edu/wex/age_of_majority): 18 in most states;
-- Alabama 19, Nebraska 19 (Neb. Rev. Stat. § 43-2101), Mississippi 21
-- (Miss. Code § 1-3-27). The source rides on every row.
--
-- Applied live via the Supabase Management API; this file is the record.
-- Idempotent.

create table if not exists public.jurisdiction_rules (
  type text not null,
  jurisdiction text not null,
  age_of_majority integer not null default 18,
  telemedicine_eligible boolean,
  required_documents jsonb not null default '[]'::jsonb,
  eligibility jsonb not null default '{}'::jsonb,
  majority_source_url text,
  source_url text,
  effective_date date,
  checked_at timestamptz,
  primary key (type, jurisdiction)
);

comment on table public.jurisdiction_rules is
  'Per-(applicant type, jurisdiction) rules the onboarding FSM guards read: age of majority, telemedicine eligibility, required documents. Seeded from state_rules (kept intact for its existing readers).';

insert into public.jurisdiction_rules
  (type, jurisdiction, age_of_majority, telemedicine_eligible,
   required_documents, eligibility, majority_source_url, source_url,
   effective_date, checked_at)
select
  t.type,
  sr.jurisdiction,
  case sr.jurisdiction
    when 'AL' then 19
    when 'NE' then 19
    when 'MS' then 21
    else 18
  end,
  case when t.type = 'veterinarian' then sr.telemedicine_vcpr_allowed else null end,
  case t.type
    when 'veterinarian' then '["veterinary_license"]'::jsonb
    when 'pharmacy' then '["pharmacy_license"]'::jsonb
    else '[]'::jsonb
  end,
  case t.type
    when 'veterinarian' then jsonb_build_object('telemedicine_eligible', sr.telemedicine_vcpr_allowed)
    when 'groomer' then '{"local_license_required": false}'::jsonb
    else '{}'::jsonb
  end,
  'https://www.law.cornell.edu/wex/age_of_majority',
  sr.source_url,
  sr.effective_date,
  sr.checked_at
from public.state_rules sr
cross join (values
  ('individual_seller'), ('business_seller'), ('groomer'), ('pharmacy'),
  ('veterinarian'), ('manufacturer'), ('franchise')
) as t(type)
on conflict (type, jurisdiction) do nothing;
