-- ===========================================================================
-- M5 — One door, one switcher (DOCX §7.6 / §2.5 / §4.3)
--
-- Additive only: no table dropped, no row deleted, no code path removed.
--   1. platform.impersonate: the capability the K1 impersonation legs
--      are gated on (src/lib/capabilities/roles.ts, ALL_CAPABILITY_CODES
--      119 → 120; the /api/capabilities proof endpoint diffs this list
--      against this table, so the row and the code list land together).
--      The capability needs a platform_objects row: 'platform' (the
--      platform itself, canonical table platform_admins). scope_mode
--      is 'tenant', not 'platform': the K1 act has always been bounded
--      to the actor's tenant (the record is tenant-scoped), and a
--      'platform' scope_mode would newly deny every salon admin by
--      construction (guards.ts: non-platform-admins never hold platform
--      scope). The platform admin holds it via ALL codes; the salon
--      hats hold it via SALON_CAPABILITIES.
--   2. Affiliate grant backfill: every ACTIVE affiliate_profiles row
--      that already has a user_id gets its affiliate identity_grants
--      row (the door the M5 switcher renders). Guarded by NOT EXISTS
--      so re-running this migration writes nothing new. Profiles with
--      no user_id yet get their grant from the resolver's affiliate
--      adjoin once the affiliate dashboard binds user_id at sign-in.
--   3. Index for that adjoin: affiliate_profiles(user_id).
-- Teach gets NO row here: teach rides the vet grant with a teach lens
-- (see lib/pawz-auth.ts door header) — no teach scope is invented.
-- Franchise gets NO scope here either: franchise is a tenant/website
-- mode, not a grant scope (same header) — nothing to backfill.
-- ===========================================================================

INSERT INTO public.platform_objects (tenant_id, object_code, display_name, canonical_table, state_machine, owner_module)
VALUES (NULL, 'platform', 'Platform', 'platform_admins', '{}'::jsonb, 'platform')
ON CONFLICT (object_code) DO NOTHING;

-- The verb/risk columns are CHECK-constrained to the DOCX verb vocabulary
-- (no 'impersonate', no 'high'): the CODE is platform.impersonate (what
-- guards check), the stored verb is 'enforce' (assuming another identity
-- is an enforcement act) and the risk is 'irreversible' (a minted session
-- cannot be un-minted, only ended). Guards look up scope_mode by code
-- only, so this mapping changes nothing about the gate.
INSERT INTO public.platform_capabilities (tenant_id, capability_code, object_code, verb, scope_mode, risk, requires, reversible, audit)
VALUES (NULL, 'platform.impersonate', 'platform', 'enforce', 'tenant', 'irreversible', '{}', true, 'always')
ON CONFLICT (capability_code) DO NOTHING;

CREATE INDEX IF NOT EXISTS affiliate_profiles_user_id_idx
  ON public.affiliate_profiles USING btree (user_id);

INSERT INTO public.identity_grants
  (user_id, scope, role, membership_role, tenant_id, display_name, status, source)
SELECT p.user_id, 'affiliate', 'affiliate', 'affiliate', p.tenant_id, p.display_name, 'active', 'affiliate_profiles'
  FROM public.affiliate_profiles p
 WHERE p.status = 'active'
   AND p.user_id IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM public.identity_grants g
      WHERE g.user_id = p.user_id AND g.scope = 'affiliate' AND g.status = 'active'
   );
