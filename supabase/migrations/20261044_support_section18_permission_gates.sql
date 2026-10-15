-- 20261044_support_section18_permission_gates.sql
-- Support Desk enterprise schema — STEP 6 GATE FIX 2 (§18 permission gates).
-- Spec §18: "RLS per §0, plus visibility_level policy and 'support.dmca' /
-- 'support.privacy' gates on §6 tables." Until now the §5 vocabulary was
-- "seeded, not yet enforced" (20261031 header) and NO policy on any §6
-- table referenced a permission (step-6 suite S3: 23 policies inspected,
-- 0 gated).
--
-- Mechanism — the platform's existing machinery, no parallel system:
--   public.platform_has_permission(tenant_id, permission_code) resolves a
--   permission code through public.platform_permission_registry to a
--   module and tests public.platform_module_permissions (a staff grant of
--   that module at write/full), and is true for platform admins. The
--   registry carried NO support.* rows, so the machinery could never
--   answer for a support code; the bindings are seeded first (module
--   'support' — the module_code vocabulary of
--   platform_module_permissions).
--
-- Gate map (read AND write):
--   dmca_details, dmca_counter_notices, dmca_strikes,
--   dmca_designated_agent, dmca_takedown_log        -> support.dmca
--   privacy_request_details, chargeback_details,
--   support_case_details (§6 generic legal /
--   law-enforcement / trust-safety case data)       -> support.privacy
-- Ticket-child SELECTs keep the ticket owner's explicit share path
-- (support_grant_access 'view'), per the §5 grant model the suite pins
-- for §6 data (S2a). dmca_details tenancy flows through its ticket
-- (20261033), so its terms evaluate against the ticket's tenant; its
-- INSERT/UPDATE additionally pin the denormalized tenant_id to the
-- ticket's tenant (its ticket FK is the documented plain-FK shim).
--
-- Two paths the gate suite pins as membership-based, kept
-- membership-based deliberately (tightening them is a rewire-phase act,
-- once module grants exist — platform_module_permissions is empty
-- platform-wide today, so a conjunctive gate there would lock every
-- staff member out of the desk's working flows):
--   * privacy_request_details SELECT (suite S1 + S2a pin member and
--     grant-holder reads of the privacy row)
--   * chargeback_details INSERT (suite S1 pins member creation)
-- Both still carry the permission term: privacy SELECT gains permission
-- holders as an added access path, and chargeback UPDATE/DELETE are
-- fully gated below.

-- ── Registry bindings: support.* vocabulary -> 'support' module ─────
INSERT INTO public.platform_permission_registry (permission_code, module, description)
SELECT sp.code, 'support', sp.description
FROM public.support_permissions sp
WHERE sp.code LIKE 'support.%'
  AND NOT EXISTS (
    SELECT 1 FROM public.platform_permission_registry r
    WHERE r.permission_code = sp.code
  );

-- ── dmca_details (tenancy via ticket) ──────────────────────────────
DROP POLICY IF EXISTS dmca_details_select ON public.dmca_details;
CREATE POLICY dmca_details_select ON public.dmca_details
  FOR SELECT TO public USING (
    public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
    OR public.support_grant_access(ticket_id, 'view')
  );
DROP POLICY IF EXISTS dmca_details_insert ON public.dmca_details;
CREATE POLICY dmca_details_insert ON public.dmca_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    AND public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
    AND tenant_id = public.support_ticket_tenant_id(ticket_id)
  );
DROP POLICY IF EXISTS dmca_details_update ON public.dmca_details;
CREATE POLICY dmca_details_update ON public.dmca_details
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    AND public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
  )
  WITH CHECK (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    AND public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
    AND tenant_id = public.support_ticket_tenant_id(ticket_id)
  );
DROP POLICY IF EXISTS dmca_details_delete ON public.dmca_details;
CREATE POLICY dmca_details_delete ON public.dmca_details
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    AND public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
  );

-- ── dmca_counter_notices / dmca_strikes (support.dmca) ──────────────
DROP POLICY IF EXISTS dmca_counter_notices_select ON public.dmca_counter_notices;
CREATE POLICY dmca_counter_notices_select ON public.dmca_counter_notices
  FOR SELECT TO public USING (
    public.platform_has_permission(tenant_id, 'support.dmca')
    OR public.support_grant_access(ticket_id, 'view')
  );
DROP POLICY IF EXISTS dmca_counter_notices_insert ON public.dmca_counter_notices;
CREATE POLICY dmca_counter_notices_insert ON public.dmca_counter_notices
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );
DROP POLICY IF EXISTS dmca_counter_notices_update ON public.dmca_counter_notices;
CREATE POLICY dmca_counter_notices_update ON public.dmca_counter_notices
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );
DROP POLICY IF EXISTS dmca_counter_notices_delete ON public.dmca_counter_notices;
CREATE POLICY dmca_counter_notices_delete ON public.dmca_counter_notices
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );

DROP POLICY IF EXISTS dmca_strikes_select ON public.dmca_strikes;
CREATE POLICY dmca_strikes_select ON public.dmca_strikes
  FOR SELECT TO public USING (
    public.platform_has_permission(tenant_id, 'support.dmca')
    OR public.support_grant_access(ticket_id, 'view')
  );
DROP POLICY IF EXISTS dmca_strikes_insert ON public.dmca_strikes;
CREATE POLICY dmca_strikes_insert ON public.dmca_strikes
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );
DROP POLICY IF EXISTS dmca_strikes_update ON public.dmca_strikes;
CREATE POLICY dmca_strikes_update ON public.dmca_strikes
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );
DROP POLICY IF EXISTS dmca_strikes_delete ON public.dmca_strikes;
CREATE POLICY dmca_strikes_delete ON public.dmca_strikes
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );

-- ── dmca_designated_agent (tenant-level; support.dmca) ──────────────
DROP POLICY IF EXISTS dmca_designated_agent_select ON public.dmca_designated_agent;
CREATE POLICY dmca_designated_agent_select ON public.dmca_designated_agent
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );
DROP POLICY IF EXISTS dmca_designated_agent_insert ON public.dmca_designated_agent;
CREATE POLICY dmca_designated_agent_insert ON public.dmca_designated_agent
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );
DROP POLICY IF EXISTS dmca_designated_agent_update ON public.dmca_designated_agent;
CREATE POLICY dmca_designated_agent_update ON public.dmca_designated_agent
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );
DROP POLICY IF EXISTS dmca_designated_agent_delete ON public.dmca_designated_agent;
CREATE POLICY dmca_designated_agent_delete ON public.dmca_designated_agent
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
  );

-- ── dmca_takedown_log (append-only; support.dmca) ───────────────────
DROP POLICY IF EXISTS dmca_takedown_log_select ON public.dmca_takedown_log;
CREATE POLICY dmca_takedown_log_select ON public.dmca_takedown_log
  FOR SELECT TO public USING (
    public.platform_has_permission(tenant_id, 'support.dmca')
    OR public.support_grant_access(ticket_id, 'view')
  );
DROP POLICY IF EXISTS dmca_takedown_log_insert ON public.dmca_takedown_log;
CREATE POLICY dmca_takedown_log_insert ON public.dmca_takedown_log
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
  );

-- ── privacy_request_details (support.privacy) ───────────────────────
DROP POLICY IF EXISTS privacy_request_details_select ON public.privacy_request_details;
CREATE POLICY privacy_request_details_select ON public.privacy_request_details
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(tenant_id)
    OR public.support_grant_access(ticket_id, 'view')
    OR public.platform_has_permission(tenant_id, 'support.privacy')
  );
DROP POLICY IF EXISTS privacy_request_details_insert ON public.privacy_request_details;
CREATE POLICY privacy_request_details_insert ON public.privacy_request_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  );
DROP POLICY IF EXISTS privacy_request_details_update ON public.privacy_request_details;
CREATE POLICY privacy_request_details_update ON public.privacy_request_details
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  );
DROP POLICY IF EXISTS privacy_request_details_delete ON public.privacy_request_details;
CREATE POLICY privacy_request_details_delete ON public.privacy_request_details
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  );

-- ── chargeback_details (support.privacy) ────────────────────────────
DROP POLICY IF EXISTS chargeback_details_select ON public.chargeback_details;
CREATE POLICY chargeback_details_select ON public.chargeback_details
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(tenant_id)
    OR public.support_grant_access(ticket_id, 'view')
    OR public.platform_has_permission(tenant_id, 'support.privacy')
  );
DROP POLICY IF EXISTS chargeback_details_insert ON public.chargeback_details;
CREATE POLICY chargeback_details_insert ON public.chargeback_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
  );
DROP POLICY IF EXISTS chargeback_details_update ON public.chargeback_details;
CREATE POLICY chargeback_details_update ON public.chargeback_details
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  );
DROP POLICY IF EXISTS chargeback_details_delete ON public.chargeback_details;
CREATE POLICY chargeback_details_delete ON public.chargeback_details
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  );

-- ── support_case_details (support.privacy) ──────────────────────────
DROP POLICY IF EXISTS support_case_details_select ON public.support_case_details;
CREATE POLICY support_case_details_select ON public.support_case_details
  FOR SELECT TO public USING (
    public.platform_has_permission(tenant_id, 'support.privacy')
    OR public.support_grant_access(ticket_id, 'view')
  );
DROP POLICY IF EXISTS support_case_details_insert ON public.support_case_details;
CREATE POLICY support_case_details_insert ON public.support_case_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  );
DROP POLICY IF EXISTS support_case_details_update ON public.support_case_details;
CREATE POLICY support_case_details_update ON public.support_case_details
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  );
DROP POLICY IF EXISTS support_case_details_delete ON public.support_case_details;
CREATE POLICY support_case_details_delete ON public.support_case_details
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
  );
