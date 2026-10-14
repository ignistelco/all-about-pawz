-- 20261060 — Brand opt-outs: the rights-holder block list above seller
-- brand authorizations.
--
-- Proposed by the Admin B4 (Brand Registry) crew and APPROVED BY SUNNY
-- 2026-10-14: "we need a brand opt list so a brand can reach a public
-- page and documentation to block any of their products to be sold on
-- the platform either by approval or ever." Two strengths, the brand's
-- choice: 'by_approval' (nothing of theirs sells without the brand's
-- approval) or 'ever' (hard opt-out, never sold). An APPLIED opt-out
-- sits ABOVE seller_brand_authorizations — a seller's approved
-- authorization never overrides it.
--
-- APPLIED LIVE BY THE PARENT AGENT on 2026-10-14, the same day as the
-- approval, ahead of this file: this migration is the ship's repo
-- record of the DDL exactly as applied (reconstructed from the live
-- catalog). The lifecycle around the table: a claim is filed publicly
-- (no account — the DMCA-page pattern) into the Support Desk
-- (claim_ticket_ref links the case), an admin verifies it, and the
-- block applies when status reaches 'applied'. The seller brand gate
-- (src/lib/sellers/brand-gate.ts) reads exactly one thing:
--   SELECT strength FROM brand_opt_outs
--    WHERE tenant_id = $1 AND brand_id = $2 AND status = 'applied'
-- For 'by_approval', the brand's per-seller approvals ride the
-- existing seller_brand_authorizations store (Sunny's ruling on the
-- proposal) — an approved authorization is the only key that opens a
-- by-approval brand.
--
-- At most one APPLIED opt-out per (tenant, brand): partial unique
-- index. RLS is enabled with zero policies (deny-all to the PostgREST
-- roles; the app reads via the owner-role pool with the tenant
-- predicate in every statement). No triggers reference this table.

create table public.brand_opt_outs (
  id uuid not null default gen_random_uuid(),
  tenant_id uuid not null,
  brand_id uuid not null,
  strength text not null,
  status text not null default 'filed',
  claimant_name text not null,
  claimant_email text not null,
  claimant_phone text null,
  claimant_company text null,
  is_agent boolean not null default false,
  represented_owner text null,
  trademark_registration text null,
  attestation_authority boolean not null default false,
  attestation_accuracy boolean not null default false,
  signature_text text null,
  signed_at timestamp with time zone null,
  claim_ticket_ref text null,
  details text null,
  verified_by text null,
  verified_at timestamp with time zone null,
  applied_at timestamp with time zone null,
  decision_reason text null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint brand_opt_outs_pkey primary key (id),
  constraint brand_opt_outs_tenant_id_fkey
    foreign key (tenant_id) references public.tenants (id),
  constraint brand_opt_outs_brand_id_fkey
    foreign key (brand_id) references public.brands (id),
  constraint brand_opt_outs_strength_check
    check (strength in ('by_approval', 'ever')),
  constraint brand_opt_outs_status_check
    check (status in ('filed', 'verified', 'applied', 'rejected', 'withdrawn'))
);

create unique index brand_opt_outs_one_applied_per_brand
  on public.brand_opt_outs (tenant_id, brand_id)
  where status = 'applied';

create index brand_opt_outs_brand_idx
  on public.brand_opt_outs (brand_id);

alter table public.brand_opt_outs enable row level security;
