-- B.1.12–B.1.19 execution: tenant config seeds + tag-assignment integrity
-- + snooze-aware rebooking candidates.
--
-- 1) Lead sources (B.1.14): Sunny's designed 8-value vocabulary as tenant
--    config rows for the master tenant. crm_lead_sources.category carries
--    the snake_case key (CHECK-constrained); name is the display label.
--    crm_customers.lead_source_id FKs here, so without these rows the
--    source picker could never persist a value.
-- 2) Lost reasons (B.1.17): the designed 6-value vocabulary as tenant
--    config rows. crm_appointments.lost_reason_id points here.
-- 3) Tag assignments (B.1.12/B.1.13): the routes use
--    crm_customer_tag_assignments / crm_pet_tag_assignments with
--    ON CONFLICT DO NOTHING, but neither table had a unique constraint —
--    the conflict guard was a no-op and duplicate assignments could pile
--    up. Add the unique keys the routes assume. (The older
--    crm_customer_tags / crm_pet_tags tables are referenced by no code
--    and are left untouched.)
-- 4) Snooze (B.1.19): crm_rebooking_recommendations already stores
--    status='snoozed' + snoozed_until, but the candidate view
--    (crm_needs_rebooking) ignored it. Recreate the view so a customer
--    with an active snooze is not a rebooking candidate until it lapses.

-- 1) Lead sources ------------------------------------------------------------
INSERT INTO public.crm_lead_sources (tenant_id, name, category) VALUES
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'Website', 'website'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'Google', 'google'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'Referral', 'referral'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'Social Media', 'social_media'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'Phone', 'phone'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'Walk-In', 'walk_in'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'Campaign', 'campaign'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'Other', 'other')
ON CONFLICT (tenant_id, name) DO NOTHING;

-- 2) Lost reasons ------------------------------------------------------------
INSERT INTO public.crm_lost_reasons (tenant_id, name)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd', v.name
FROM (VALUES ('Price'), ('Schedule'), ('Location'), ('No Availability'),
             ('Found Another Groomer'), ('Other')) AS v(name)
WHERE NOT EXISTS (
  SELECT 1 FROM public.crm_lost_reasons r
  WHERE r.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd' AND r.name = v.name
);

-- 3) Tag-assignment unique keys ----------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS crm_customer_tag_assignments_uq
  ON public.crm_customer_tag_assignments (tenant_id, customer_id, tag_id);
CREATE UNIQUE INDEX IF NOT EXISTS crm_pet_tag_assignments_uq
  ON public.crm_pet_tag_assignments (tenant_id, pet_id, tag_id);

-- 4) Snooze-aware rebooking candidates ---------------------------------------
CREATE OR REPLACE VIEW public.crm_needs_rebooking AS
 SELECT tenant_id,
    id AS customer_id,
    first_name,
    last_name,
    last_visit_at,
    next_appointment_at,
    average_visit_frequency_days,
    rebook_rate,
    lifecycle_stage
   FROM crm_customers c
  WHERE is_active
    AND next_appointment_at IS NULL
    AND last_visit_at IS NOT NULL
    AND CURRENT_DATE >= ((last_visit_at)::date + make_interval(days => GREATEST((COALESCE(average_visit_frequency_days, (42)::numeric))::integer, 1)))
    AND NOT EXISTS (
      SELECT 1 FROM public.crm_rebooking_recommendations r
      WHERE r.tenant_id = c.tenant_id
        AND r.customer_id = c.id
        AND r.status = 'snoozed'
        AND r.snoozed_until >= CURRENT_DATE
    );
