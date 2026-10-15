-- 20261069 · Telemedicine FILE CABINET (Sunny's rulings, 2026-10-14
-- ~19:10–19:14 CDT) — the consult documents store behind its own gate.
--
-- RECORD ONLY — this file is kept on the branch as the record of the DDL.
-- The schema itself was applied DIRECTLY against the live Supabase database
-- (Management API) on 2026-10-14, per Sunny's ruling: schema lives in
-- Supabase; migration files never push schema live.
--
-- Why these stores exist: the telemedicine tree's consult produces
-- documents (uploads from the visit, shared records, files around the
-- encounter). Zoom is transport, NEVER the doc store (Sunny: "if zoom is
-- not storing the docs and we're storing the docs, we need that extra
-- level of security"). crm_documents is the CRM customer-documents store
-- (customer + document-type + e-signature workflow; no consult link, no
-- scan state) and is not a clinical file seat, so the cabinet is its own
-- family:
--   * telemed_cabinet_grants      — the SEPARATE PRIVILEGE. Portal access
--     is not file access (Sunny, verbatim). platform_module_permissions
--     cannot seat it: its subject FK is (tenant_id, staff_id) →
--     crm_staff, and vets (veterinarians) / pet owners (crm_customers)
--     are not staff. This store mirrors that table's shape (module_code
--     'telemed_cabinet', access_level read|write|full, granted_by/at) for
--     telemed actors, administered through admin routes + audited.
--   * telemed_cabinet_credentials — per-user gate secrets: the 4-digit
--     PIN's scrypt hash (the register-pin.ts format — never plaintext,
--     never returned) + failed-attempt/lockout state, and the TOTP
--     authenticator secret (enrollment: pending → confirmed).
--   * telemed_cabinet_devices     — devices a user has completed an
--     unlock from (the new-device authenticator challenge keys on it).
--   * telemed_cabinet_unlocks     — minted cabinet unlocks (token stored
--     as its SHA-256 hash; 30-minute life; revocable = re-lock).
--   * telemed_cabinet_challenges  — the pending new-device TOTP
--     challenges an unlock step-1 issues (5-minute life, single-use).
--   * telemed_cabinet_files       — the file records (consult + pet
--     linked, uploader recorded, scan_status born 'pending' — the B3
--     attachments discipline), objects in the PRIVATE bucket below.
-- RLS ENABLED with zero policies on every table (the telemed discipline:
-- the app reaches them through the owner-role pool only). Every gate
-- event is written to telemed_audit_log by the cabinet lib (HIPAA
-- standard: actor ID-tagged; details carry IDs only — never a PIN, a
-- hash, a secret, a code, or a signed URL).

INSERT INTO storage.buckets (id, name, public)
VALUES ('telemed-files', 'telemed-files', false)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.telemed_cabinet_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('vet','pet_owner')),
  actor_id uuid NOT NULL,
  module_code text NOT NULL DEFAULT 'telemed_cabinet' CHECK (module_code = 'telemed_cabinet'),
  access_level text NOT NULL CHECK (access_level IN ('read','write','full')),
  granted_by uuid,
  granted_by_email text,
  granted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, auth_user_id)
);
CREATE TABLE public.telemed_cabinet_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('vet','pet_owner')),
  actor_id uuid NOT NULL,
  pin_hash text,
  pin_updated_at timestamptz,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  totp_pending_secret text,
  totp_secret text,
  totp_enrolled_at timestamptz,
  last_totp_step bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, auth_user_id)
);
CREATE TABLE public.telemed_cabinet_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL,
  device_id text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  first_unlock_at timestamptz,
  last_unlock_at timestamptz,
  totp_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, auth_user_id, device_id)
);
CREATE TABLE public.telemed_cabinet_unlocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL,
  device_id text,
  token_hash text NOT NULL,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.telemed_cabinet_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL,
  device_id text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('new_device_unlock')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.telemed_cabinet_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.consultation_sessions(id),
  pet_id uuid,
  uploader_actor_type text NOT NULL CHECK (uploader_actor_type IN ('vet','pet_owner')),
  uploader_actor_id uuid NOT NULL,
  uploader_auth_user_id uuid NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  size_bytes bigint NOT NULL,
  storage_path text NOT NULL,
  scan_status text NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','clear','flagged')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX telemed_cabinet_files_session_idx
  ON public.telemed_cabinet_files (tenant_id, session_id);
CREATE INDEX telemed_cabinet_unlocks_token_idx
  ON public.telemed_cabinet_unlocks (token_hash);
ALTER TABLE public.telemed_cabinet_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemed_cabinet_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemed_cabinet_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemed_cabinet_unlocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemed_cabinet_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemed_cabinet_files ENABLE ROW LEVEL SECURITY;
