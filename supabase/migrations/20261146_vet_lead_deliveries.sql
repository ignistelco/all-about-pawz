-- 20261145 — vet lead deliveries: the referral-path delivery record.
--
-- Until this migration, a pet-owner lead (clinical.vet_leads) could be
-- "routed" to an external directory practice (a vet_referral_id stamp)
-- but was never DELIVERED to anyone: no platform veterinarian ever
-- received a lead, and the onboarding engine's referral-path partners
-- (capabilities.status = 'ACTIVE_REFERRAL_ONLY') were connected to no
-- lead surface at all. This table is the delivery record: one row per
-- (lead, referral vet), carrying the delivery lifecycle the lead row
-- itself cannot hold per-vet:
--
--   sent → viewed → responded   (timestamps at each step)
--
-- vet_id is the clinical.veterinarians roster row (the same identity
-- resolveTelemedVet resolves at sign-in); case_id is the onboarding
-- engine case that carries the vet's ACTIVE_REFERRAL_ONLY capability
-- for the delivery's jurisdiction (provenance — the reason this vet
-- received this lead). Written and read by
-- src/lib/telemedicine/referral-delivery.ts.

CREATE TABLE IF NOT EXISTS clinical.vet_lead_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  lead_id uuid NOT NULL REFERENCES clinical.vet_leads (id) ON DELETE CASCADE,
  vet_id uuid NOT NULL REFERENCES clinical.veterinarians (id) ON DELETE CASCADE,
  case_id uuid,
  jurisdiction text NOT NULL,
  status text NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'viewed', 'responded')),
  response_notes text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  viewed_at timestamptz,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lead_id, vet_id)
);

CREATE INDEX IF NOT EXISTS vet_lead_deliveries_vet_idx
  ON clinical.vet_lead_deliveries (vet_id, status, sent_at DESC);
CREATE INDEX IF NOT EXISTS vet_lead_deliveries_lead_idx
  ON clinical.vet_lead_deliveries (lead_id);

ALTER TABLE clinical.vet_lead_deliveries ENABLE ROW LEVEL SECURITY;
