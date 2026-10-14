-- 20261041_telemed_foundation_tables.sql
-- Telemedicine foundation (Master Tree B.12 + B.13) — the missing tables.
--
-- WHAT ALREADY EXISTS (verified live 2026-10-14 via information_schema —
-- do NOT recreate): veterinarians (registry + credential_status),
-- veterinarian_licenses, vet_profiles, vet_shifts, vet_referrals
-- (external practice DIRECTORY, 69 rows), virtual_vcprs,
-- consultation_sessions (SOAP, consents, VCPR link, video/chat refs),
-- consultation_payments, prescriptions (pharmacy partner/order/status),
-- triage_sessions, triage_rate_limits, vet_knowledge_base (8 rows),
-- state_vcpr_rules (51 rows), pharmacy_profiles,
-- pharmacy_partner_applications, pharmacy_audit_log, vet_leads,
-- vet_partner_applications. The legacy camelCase `consultations` table
-- is the salon's B.1 consultation intake — NOT telemedicine; untouched.
--
-- WHAT THIS MIGRATION ADDS — the five data needs with no store:
--   telemed_referrals          case referrals out (B.12 referrals;
--                              data graph "Referrals -> M11")
--   telemed_insurance_claims   pet-insurance claims (B.12 insurance;
--                              data graph "Insurance claims -> M11, M3")
--   telemed_incidents          clinical incident reports (data graph
--                              "Incident reports -> M11", admin reviews)
--   telemed_session_assignments  queue assignment trail (data graph
--                              "Queue assignments <- M11 Admin")
--   telemed_quality_flags      clinical quality / prescription-compliance
--                              flags (data graph "Clinical quality flags",
--                              "Prescription compliance <- M11 Admin")
-- Plus the platform-convention tenant_id on the two legacy telemed
-- tables that lack it (veterinarian_licenses, vet_shifts — both 0 rows,
-- both keyed to veterinarians, which carries tenant_id).
--
-- Conventions mirror the platform: uuid PK, tenant_id on every table,
-- created_at/updated_at, status vocabularies as CHECKs in the same
-- style as consultation_sessions / prescriptions. RLS + policies land
-- in 20261042_telemed_rls.sql (archetype: platform_is_tenant_member).

-- ── Case referrals ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.telemed_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  session_id uuid REFERENCES public.consultation_sessions(id) ON DELETE SET NULL,
  vcpr_id uuid REFERENCES public.virtual_vcprs(id) ON DELETE SET NULL,
  pet_id uuid,
  client_id uuid,
  referring_vet_id uuid REFERENCES public.veterinarians(id) ON DELETE SET NULL,
  practice_id uuid REFERENCES public.vet_referrals(id) ON DELETE SET NULL,
  external_practice_name text,
  specialty text,
  reason text,
  urgency text NOT NULL DEFAULT 'ROUTINE'
    CHECK (urgency = ANY (ARRAY['EMERGENCY','URGENT','ROUTINE','INFO'])),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status = ANY (ARRAY['draft','sent','accepted','declined','completed','cancelled'])),
  sent_at timestamptz,
  completed_at timestamptz,
  outcome_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS telemed_referrals_tenant_status_idx
  ON public.telemed_referrals (tenant_id, status);
CREATE INDEX IF NOT EXISTS telemed_referrals_session_idx
  ON public.telemed_referrals (session_id);

-- ── Insurance claims ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.telemed_insurance_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  session_id uuid REFERENCES public.consultation_sessions(id) ON DELETE SET NULL,
  pet_id uuid,
  client_id uuid,
  insurer_name text,
  policy_number text,
  claim_number text,
  amount_claimed_cents integer CHECK (amount_claimed_cents IS NULL OR amount_claimed_cents >= 0),
  amount_approved_cents integer CHECK (amount_approved_cents IS NULL OR amount_approved_cents >= 0),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status = ANY (ARRAY['draft','submitted','under_review','approved','partially_approved','denied','paid','cancelled'])),
  submitted_at timestamptz,
  decided_at timestamptz,
  denial_reason text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS telemed_insurance_claims_tenant_status_idx
  ON public.telemed_insurance_claims (tenant_id, status);
CREATE INDEX IF NOT EXISTS telemed_insurance_claims_session_idx
  ON public.telemed_insurance_claims (session_id);

-- ── Incident reports ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.telemed_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  session_id uuid REFERENCES public.consultation_sessions(id) ON DELETE SET NULL,
  prescription_id uuid REFERENCES public.prescriptions(id) ON DELETE SET NULL,
  reporter_type text NOT NULL DEFAULT 'vet'
    CHECK (reporter_type = ANY (ARRAY['vet','pharmacy','customer','staff','system'])),
  reporter_vet_id uuid REFERENCES public.veterinarians(id) ON DELETE SET NULL,
  reporter_user_id uuid,
  incident_type text NOT NULL,
  severity text NOT NULL DEFAULT 'medium'
    CHECK (severity = ANY (ARRAY['low','medium','high','critical'])),
  description text NOT NULL,
  contains_phi boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'open'
    CHECK (status = ANY (ARRAY['open','under_review','resolved','closed'])),
  reviewed_by uuid,
  reviewed_at timestamptz,
  resolution_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS telemed_incidents_tenant_status_idx
  ON public.telemed_incidents (tenant_id, status);
CREATE INDEX IF NOT EXISTS telemed_incidents_session_idx
  ON public.telemed_incidents (session_id);

-- ── Queue assignment trail ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.telemed_session_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  session_id uuid NOT NULL REFERENCES public.consultation_sessions(id),
  from_vet_id uuid REFERENCES public.veterinarians(id) ON DELETE SET NULL,
  to_vet_id uuid NOT NULL REFERENCES public.veterinarians(id),
  assigned_by uuid,
  assignment_type text NOT NULL DEFAULT 'initial'
    CHECK (assignment_type = ANY (ARRAY['initial','reassignment','queue_claim'])),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status = ANY (ARRAY['pending','accepted','declined','superseded','completed'])),
  reason text,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS telemed_session_assignments_tenant_status_idx
  ON public.telemed_session_assignments (tenant_id, status);
CREATE INDEX IF NOT EXISTS telemed_session_assignments_session_idx
  ON public.telemed_session_assignments (session_id);
CREATE INDEX IF NOT EXISTS telemed_session_assignments_to_vet_idx
  ON public.telemed_session_assignments (to_vet_id);

-- ── Clinical quality / compliance flags ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.telemed_quality_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  target_type text NOT NULL
    CHECK (target_type = ANY (ARRAY['vet','session','prescription','pharmacy'])),
  target_id uuid NOT NULL,
  vet_id uuid REFERENCES public.veterinarians(id) ON DELETE SET NULL,
  flag_type text NOT NULL,
  severity text NOT NULL DEFAULT 'warning'
    CHECK (severity = ANY (ARRAY['info','warning','serious','critical'])),
  status text NOT NULL DEFAULT 'open'
    CHECK (status = ANY (ARRAY['open','acknowledged','resolved','dismissed'])),
  raised_by uuid,
  notes text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS telemed_quality_flags_tenant_status_idx
  ON public.telemed_quality_flags (tenant_id, status);
CREATE INDEX IF NOT EXISTS telemed_quality_flags_target_idx
  ON public.telemed_quality_flags (target_type, target_id);

-- ── tenant_id completion on the two legacy tables that lack it ─────
ALTER TABLE public.veterinarian_licenses ADD COLUMN IF NOT EXISTS tenant_id uuid;
ALTER TABLE public.vet_shifts ADD COLUMN IF NOT EXISTS tenant_id uuid;
CREATE INDEX IF NOT EXISTS veterinarian_licenses_tenant_idx
  ON public.veterinarian_licenses (tenant_id);
CREATE INDEX IF NOT EXISTS vet_shifts_tenant_idx
  ON public.vet_shifts (tenant_id);
