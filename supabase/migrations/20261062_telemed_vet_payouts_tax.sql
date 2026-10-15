-- 20261062 — telemed §17 PAYOUTS stores: telemed_vet_payouts +
-- telemed_vet_tax_documents.
--
-- RECORD ONLY (Sunny's ruling, refined 2026-10-14): schema applies
-- directly in Supabase; this file is the branch record of the DDL that
-- was executed live via the Management API under this number.
--
-- THE TREE (telemedicine-portal-tree.md, quoted verbatim):
--   "17 · Payouts ★ [5]
--    ├── 17.1 Split payments (client → vet / pharmacy / platform) ⚡ M3  P1
--    ├── 17.2 Commission & fee structure                   ⚡ M3        P1
--    ├── 17.3 Payouts & payout schedule                    ⚡ M3        P1
--    ├── 17.4 Tax handling & 1099 reporting                ⚡ M3,M5     P2
--    └── 17.5 Refunds & chargebacks                        ⚡ M3,M13    P1"
--   "14.6 Earnings dashboard ⚡ M3,M14 P1" rides the payout records.
--
-- EVIDENCE (live information_schema / pg_constraint reads, 2026-10-14,
-- firsthand — the CODIFY RULE: his text is the ruling; a tree-designed
-- store that does not exist is designed from the tree and built):
--   * public.consultation_payments (money bite 1's charge record)
--     carries the §17.1 split and NOTHING payout-shaped: no payout
--     record, no schedule, no freeze state — its status CHECK is
--     pending | succeeded | refunded | failed, one record per consult
--     (UNIQUE session_id). A payout — the vet leg's release after the
--     delay window — has NO store keyed to a vet anywhere:
--     seller_payouts is seller-keyed (seller_id NOT NULL) and
--     acct_payouts is the accounting spine's actor-less ledger (it
--     carries gl_journal_entry_id; GL treatment of telemed money is a
--     spine decision, not taken here). Hence telemed_vet_payouts,
--     designed from the tree + the platform's own payout precedents
--     (seller_payouts' grain, acct_payouts' scheduled/status
--     vocabulary) + the DECIDED Connect model's per-transaction Case
--     lock: ONE payout per charge (UNIQUE payment_id).
--   * The delay vocabulary is Sunny's ruling (3/5/7 days) — encoded
--     as a CHECK. No text sets a VET delay policy or tier: the delay
--     is a RECORDED input on each payout row, never a borrowed seller
--     policy (policy_settings scope payout_delay is seller-tier
--     shaped and is NOT read by the telemed modules).
--   * §17.4: NO vet tax register exists. The platform's designed
--     shape for a payee tax-document register is seller_tax_documents
--     (doc_type, tax_year, document_url, status) — mirrored here,
--     vet-keyed, with the vet FK telemed stores carry
--     (consultation_sessions.vet_id / consultation_payments.session_id
--     precedent). The vet's 1099 form is the NEC (nonemployee
--     compensation — the vet is a contractor the platform pays; the
--     seller register's K form is the payment-settlement instrument).
--   * RLS enabled, zero policies — parity with every telemed store
--     (consultation_payments / consultation_sessions / veterinarians
--     all read relrowsecurity = true, not forced; the app reads via
--     the owner-role pool).
--
-- EXECUTION NOTE: the Management API's known double-execution surfaced
-- as 42P07 ("relation telemed_vet_payouts already exists") on the
-- applying call; the first pass stood and the full constraint set was
-- verified by catalog reads before any code was written against it.

CREATE TABLE public.telemed_vet_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vet_id uuid NOT NULL REFERENCES public.veterinarians(id),
  payment_id uuid NOT NULL REFERENCES public.consultation_payments(id),
  amount_cents integer NOT NULL CHECK (amount_cents >= 0),
  currency character(3) NOT NULL DEFAULT 'USD',
  delay_days integer NOT NULL CHECK (delay_days IN (3, 5, 7)),
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'frozen', 'released', 'reversed', 'cancelled')),
  scheduled_release_at timestamp with time zone NOT NULL,
  frozen_at timestamp with time zone,
  freeze_reason text,
  released_at timestamp with time zone,
  reversed_at timestamp with time zone,
  stripe_payout_id text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (payment_id)
);
CREATE INDEX telemed_vet_payouts_tenant_vet_idx
  ON public.telemed_vet_payouts (tenant_id, vet_id);
CREATE INDEX telemed_vet_payouts_tenant_status_idx
  ON public.telemed_vet_payouts (tenant_id, status);
ALTER TABLE public.telemed_vet_payouts ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.telemed_vet_tax_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vet_id uuid NOT NULL REFERENCES public.veterinarians(id),
  doc_type text NOT NULL,
  tax_year integer,
  document_url text,
  status text DEFAULT 'pending',
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX telemed_vet_tax_documents_tenant_vet_idx
  ON public.telemed_vet_tax_documents (tenant_id, vet_id);
ALTER TABLE public.telemed_vet_tax_documents ENABLE ROW LEVEL SECURITY;
