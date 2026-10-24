-- RECORD ONLY (Sunny's ruling: schema applies directly in Supabase;
-- this file is the bookkeeping record of what was applied live
-- 2026-10-24 during the telemedicine overnight sprint).
-- §22.1 invite-your-pharmacy / invite-your-vet referral codes.
CREATE TABLE IF NOT EXISTS clinical.telemed_partner_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  inviter_user_id uuid NOT NULL,
  inviter_kind text NOT NULL CHECK (inviter_kind IN ('vet','pharmacy')),
  inviter_record_id uuid,
  invitee_kind text NOT NULL CHECK (invitee_kind IN ('vet','pharmacy')),
  invitee_name text,
  invitee_email text,
  code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','accepted','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  accepted_by_user_id uuid
);
ALTER TABLE clinical.telemed_partner_invites ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS telemed_partner_invites_inviter_idx
  ON clinical.telemed_partner_invites (tenant_id, inviter_user_id, created_at DESC);
