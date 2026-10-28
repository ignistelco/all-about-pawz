-- 20261202 — vet-of-record capture + prescription authorization chain
-- (Sunny, 2026-10-28).
--
-- The flow this migration carries:
--   1. A customer uploads a prescription written by THEIR OWN vet (a vet
--      outside this platform), or uploads their pet's document history.
--      Either way the system notates who that vet is:
--      clinical.external_vets is the registry of off-platform vets, and
--      crm_pets gains the vet's email + a link to the registry row (the
--      name/phone columns already exist on crm_pets).
--   2. The upload fires an authorization request to that vet:
--      - vet ON the platform (matched to clinical.veterinarians) → an
--        in-platform notification (public.vet_notifications) + a request
--        row with channel 'platform';
--      - vet NOT on the platform → the request goes out by email and/or
--        SMS with a tokenized response link (channel 'email'/'sms'),
--        AND the warm-welcome outreach starts (vet_welcome_sends is the
--        send log; external_vets.welcome_status tracks the lifecycle).
--   3. The prescription sits in the customer's inbox
--      (clinical.uploaded_prescriptions). The customer clicks Fill →
--      the chosen pharmacy partner is notified through its queue, and
--      the partner can read the full authorization chain (who the vet
--      is, how the request was sent, when, and the response) before
--      dispensing. getAuthorizationChain composes it from these tables.
--
-- Uploaded prescriptions are their own table on purpose:
-- clinical.prescriptions is keyed to a consultation session (a platform
-- vet authored it under a VCPR). An outside vet's paper Rx has no
-- session and no VCPR here; forcing one would fake the clinical record.
-- The two kinds meet at the pharmacy, not in the table shape.
--
-- Written and read by src/lib/telemedicine/vet-authorization.ts.

CREATE TABLE IF NOT EXISTS clinical.external_vets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  clinic_name text,
  email text,
  phone text,
  source text NOT NULL DEFAULT 'prescription_upload'
    CHECK (source IN ('prescription_upload', 'document_upload', 'pet_profile', 'manual')),
  matched_veterinarian_id uuid REFERENCES clinical.veterinarians (id) ON DELETE SET NULL,
  welcome_status text NOT NULL DEFAULT 'none'
    CHECK (welcome_status IN ('none', 'welcomed', 'engaged', 'joined', 'opted_out')),
  welcomed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS external_vets_email_idx
  ON clinical.external_vets (tenant_id, lower(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS external_vets_phone_idx
  ON clinical.external_vets (tenant_id, phone) WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS external_vets_name_idx
  ON clinical.external_vets (tenant_id, lower(name), lower(coalesce(clinic_name, '')));

CREATE TABLE IF NOT EXISTS clinical.uploaded_prescriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  client_id uuid NOT NULL,               -- crm customer id (telemed identity)
  pet_id uuid REFERENCES public.crm_pets (id) ON DELETE SET NULL,
  pet_name text,
  medication_name text NOT NULL,
  notes text,
  storage_bucket text NOT NULL DEFAULT 'customer-documents',
  storage_path text,
  external_vet_id uuid REFERENCES clinical.external_vets (id) ON DELETE SET NULL,
  authorization_status text NOT NULL DEFAULT 'not_requested'
    CHECK (authorization_status IN ('not_requested', 'pending', 'approved', 'denied', 'needs_vet_contact')),
  pharmacy_status text NOT NULL DEFAULT 'not_routed'
    CHECK (pharmacy_status IN ('not_routed', 'fill_requested', 'accepted', 'shipped', 'delivered', 'cancelled')),
  pharmacy_partner_id uuid REFERENCES clinical.pharmacy_profiles (id) ON DELETE SET NULL,
  pharmacy_partner_name text,
  fill_requested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS uploaded_prescriptions_client_idx
  ON clinical.uploaded_prescriptions (tenant_id, client_id, created_at DESC);

CREATE TABLE IF NOT EXISTS clinical.vet_authorization_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  uploaded_prescription_id uuid REFERENCES clinical.uploaded_prescriptions (id) ON DELETE CASCADE,
  platform_prescription_id uuid REFERENCES clinical.prescriptions (id) ON DELETE CASCADE,
  external_vet_id uuid REFERENCES clinical.external_vets (id) ON DELETE SET NULL,
  veterinarian_id uuid REFERENCES clinical.veterinarians (id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('platform', 'email', 'sms')),
  status text NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'viewed', 'approved', 'denied', 'expired', 'no_contact')),
  token_hash text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  response_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One OPEN request per uploaded prescription: re-firing the trigger is
-- a no-op, never a second ask to the vet.
CREATE UNIQUE INDEX IF NOT EXISTS vet_auth_requests_open_rx_idx
  ON clinical.vet_authorization_requests (uploaded_prescription_id)
  WHERE uploaded_prescription_id IS NOT NULL AND status IN ('sent', 'viewed');

CREATE TABLE IF NOT EXISTS clinical.vet_welcome_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  external_vet_id uuid NOT NULL REFERENCES clinical.external_vets (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('welcome', 'authorization')),
  channel text NOT NULL CHECK (channel IN ('email', 'sms')),
  provider_message_id text,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vet_welcome_sends_vet_idx
  ON clinical.vet_welcome_sends (external_vet_id, sent_at DESC);

ALTER TABLE public.crm_pets
  ADD COLUMN IF NOT EXISTS veterinarian_email text;
ALTER TABLE public.crm_pets
  ADD COLUMN IF NOT EXISTS external_vet_id uuid;

ALTER TABLE clinical.external_vets ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.uploaded_prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.vet_authorization_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.vet_welcome_sends ENABLE ROW LEVEL SECURITY;
