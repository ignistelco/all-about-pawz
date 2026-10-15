-- 20261045_support_visibility_level_policy.sql
-- Support Desk enterprise schema — STEP 6 GATE FIX 3 (§18 visibility_level).
-- Spec §2 confidentiality model + §18 ("visibility_level policy"):
--   visibility_level — standard | restricted | confidential
--   restricted   — visible only to restricted_team_id and 'support.confidential'
--   confidential — the step-6 suite (S4) proved the gap: with no policy
--   term at all, a confidential ticket was readable by ANY tenant member
--   and by view-grant holders.
--
-- Model enforced here, via one SECURITY DEFINER helper in the style of
-- support_ticket_tenant_id / support_grant_access:
--   standard     -> the §0 archetype decides (member / grant / admin)
--   restricted   -> + caller is on restricted_team_id (support_team_members
--                   via crm_staff.user_id) OR holds 'support.confidential'
--                   OR is a platform admin
--   confidential -> holder of 'support.confidential' OR platform admin
-- Access GRANTS never override visibility (S4 pins grant-holder denial);
-- the term therefore ANDs onto the tickets policies AND onto every
-- ticket-child policy, so a confidential ticket's events, attachments,
-- participants, links, relations, actions, notifications and §6 case
-- rows do not leak around the ticket's own gate. Write policies on the
-- child tables carry the same term: you cannot write into a ticket you
-- cannot see (20261043's ticket-tenant tie and 20261044's §18 permission
-- terms are preserved in the composed text below).
-- Deliberate non-goal: crm_messages — conversations are the shared CRM
-- store (they predate and outlive individual tickets); requester-side
-- exposure of a conversation is the §16 view/app-layer contract and
-- belongs to the desk rewire, not this gate fix.

CREATE OR REPLACE FUNCTION public.support_ticket_visibility_ok(p_ticket_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.support_tickets AS t
    WHERE t.id = p_ticket_id
      AND (
        t.visibility_level = 'standard'
        OR public.platform_is_admin()
        OR public.platform_has_permission(t.tenant_id, 'support.confidential')
        OR (
          t.visibility_level = 'restricted'
          AND t.restricted_team_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.support_team_members AS tm
            JOIN public.crm_staff AS cs ON cs.id = tm.staff_id
            WHERE tm.team_id = t.restricted_team_id
              AND tm.tenant_id = t.tenant_id
              AND cs.user_id = auth.uid()
          )
        )
      )
  )
$$;

-- ── support_tickets ─────────────────────────────────────────────────
DROP POLICY IF EXISTS support_tickets_select ON public.support_tickets;
CREATE POLICY support_tickets_select ON public.support_tickets
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(id, 'view'))
    AND public.support_ticket_visibility_ok(id)
  );
DROP POLICY IF EXISTS support_tickets_update ON public.support_tickets;
CREATE POLICY support_tickets_update ON public.support_tickets
  FOR UPDATE TO public
  USING (
    (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(id, 'collaborate'))
    AND public.support_ticket_visibility_ok(id)
  )
  WITH CHECK (
    (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(id, 'collaborate'))
    AND public.support_ticket_visibility_ok(id)
  );
DROP POLICY IF EXISTS support_tickets_delete ON public.support_tickets;
CREATE POLICY support_tickets_delete ON public.support_tickets
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(id)
  );

-- ── support_ticket_events (append-only: select + insert) ───────────
DROP POLICY IF EXISTS support_ticket_events_select ON public.support_ticket_events;
CREATE POLICY support_ticket_events_select ON public.support_ticket_events
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_ticket_events_insert ON public.support_ticket_events;
CREATE POLICY support_ticket_events_insert ON public.support_ticket_events
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
  );

-- ── support_attachments ─────────────────────────────────────────────
DROP POLICY IF EXISTS support_attachments_select ON public.support_attachments;
CREATE POLICY support_attachments_select ON public.support_attachments
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_attachments_insert ON public.support_attachments;
CREATE POLICY support_attachments_insert ON public.support_attachments
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_attachments_update ON public.support_attachments;
CREATE POLICY support_attachments_update ON public.support_attachments
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_attachments_delete ON public.support_attachments;
CREATE POLICY support_attachments_delete ON public.support_attachments
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  );

-- ── support_ticket_participants ─────────────────────────────────────
DROP POLICY IF EXISTS support_ticket_participants_select ON public.support_ticket_participants;
CREATE POLICY support_ticket_participants_select ON public.support_ticket_participants
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_ticket_participants_insert ON public.support_ticket_participants;
CREATE POLICY support_ticket_participants_insert ON public.support_ticket_participants
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_ticket_participants_update ON public.support_ticket_participants;
CREATE POLICY support_ticket_participants_update ON public.support_ticket_participants
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_ticket_participants_delete ON public.support_ticket_participants;
CREATE POLICY support_ticket_participants_delete ON public.support_ticket_participants
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  );

-- ── support_links ───────────────────────────────────────────────────
DROP POLICY IF EXISTS support_links_select ON public.support_links;
CREATE POLICY support_links_select ON public.support_links
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_links_insert ON public.support_links;
CREATE POLICY support_links_insert ON public.support_links
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_links_update ON public.support_links;
CREATE POLICY support_links_update ON public.support_links
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_links_delete ON public.support_links;
CREATE POLICY support_links_delete ON public.support_links
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  );

-- ── support_ticket_relations (both ends must be visible) ───────────
DROP POLICY IF EXISTS support_ticket_relations_select ON public.support_ticket_relations;
CREATE POLICY support_ticket_relations_select ON public.support_ticket_relations
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id)
      OR public.support_grant_access(ticket_id, 'view')
      OR public.support_grant_access(related_ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
    AND public.support_ticket_visibility_ok(related_ticket_id)
  );
DROP POLICY IF EXISTS support_ticket_relations_insert ON public.support_ticket_relations;
CREATE POLICY support_ticket_relations_insert ON public.support_ticket_relations
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
    AND public.support_ticket_visibility_ok(related_ticket_id)
  );
DROP POLICY IF EXISTS support_ticket_relations_update ON public.support_ticket_relations;
CREATE POLICY support_ticket_relations_update ON public.support_ticket_relations
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
    AND public.support_ticket_visibility_ok(related_ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
    AND public.support_ticket_visibility_ok(related_ticket_id)
  );
DROP POLICY IF EXISTS support_ticket_relations_delete ON public.support_ticket_relations;
CREATE POLICY support_ticket_relations_delete ON public.support_ticket_relations
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
    AND public.support_ticket_visibility_ok(related_ticket_id)
  );

-- ── support_actions + support_notifications (SELECT: the leak path) ─
DROP POLICY IF EXISTS support_actions_select ON public.support_actions;
CREATE POLICY support_actions_select ON public.support_actions
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_notifications_select ON public.support_notifications;
CREATE POLICY support_notifications_select ON public.support_notifications
  FOR SELECT TO public USING (
    (public.support_grant_access(ticket_id, 'view') OR public.platform_is_tenant_member(tenant_id))
    AND (ticket_id IS NULL OR public.support_ticket_visibility_ok(ticket_id))
  );

-- ── §6 case tables: 20261044 gate terms + visibility term ──────────
DROP POLICY IF EXISTS dmca_details_select ON public.dmca_details;
CREATE POLICY dmca_details_select ON public.dmca_details
  FOR SELECT TO public USING (
    (public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
      OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_details_insert ON public.dmca_details;
CREATE POLICY dmca_details_insert ON public.dmca_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    AND public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
    AND tenant_id = public.support_ticket_tenant_id(ticket_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_details_update ON public.dmca_details;
CREATE POLICY dmca_details_update ON public.dmca_details
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    AND public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    AND public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
    AND tenant_id = public.support_ticket_tenant_id(ticket_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_details_delete ON public.dmca_details;
CREATE POLICY dmca_details_delete ON public.dmca_details
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    AND public.platform_has_permission(public.support_ticket_tenant_id(ticket_id), 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  );

DROP POLICY IF EXISTS dmca_counter_notices_select ON public.dmca_counter_notices;
CREATE POLICY dmca_counter_notices_select ON public.dmca_counter_notices
  FOR SELECT TO public USING (
    (public.platform_has_permission(tenant_id, 'support.dmca')
      OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_counter_notices_insert ON public.dmca_counter_notices;
CREATE POLICY dmca_counter_notices_insert ON public.dmca_counter_notices
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_counter_notices_update ON public.dmca_counter_notices;
CREATE POLICY dmca_counter_notices_update ON public.dmca_counter_notices
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_counter_notices_delete ON public.dmca_counter_notices;
CREATE POLICY dmca_counter_notices_delete ON public.dmca_counter_notices
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  );

DROP POLICY IF EXISTS dmca_strikes_select ON public.dmca_strikes;
CREATE POLICY dmca_strikes_select ON public.dmca_strikes
  FOR SELECT TO public USING (
    (public.platform_has_permission(tenant_id, 'support.dmca')
      OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_strikes_insert ON public.dmca_strikes;
CREATE POLICY dmca_strikes_insert ON public.dmca_strikes
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_strikes_update ON public.dmca_strikes;
CREATE POLICY dmca_strikes_update ON public.dmca_strikes
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_strikes_delete ON public.dmca_strikes;
CREATE POLICY dmca_strikes_delete ON public.dmca_strikes
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_visibility_ok(ticket_id)
  );

DROP POLICY IF EXISTS dmca_takedown_log_select ON public.dmca_takedown_log;
CREATE POLICY dmca_takedown_log_select ON public.dmca_takedown_log
  FOR SELECT TO public USING (
    (public.platform_has_permission(tenant_id, 'support.dmca')
      OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS dmca_takedown_log_insert ON public.dmca_takedown_log;
CREATE POLICY dmca_takedown_log_insert ON public.dmca_takedown_log
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.dmca')
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
  );

DROP POLICY IF EXISTS privacy_request_details_select ON public.privacy_request_details;
CREATE POLICY privacy_request_details_select ON public.privacy_request_details
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id)
      OR public.support_grant_access(ticket_id, 'view')
      OR public.platform_has_permission(tenant_id, 'support.privacy'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS privacy_request_details_insert ON public.privacy_request_details;
CREATE POLICY privacy_request_details_insert ON public.privacy_request_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS privacy_request_details_update ON public.privacy_request_details;
CREATE POLICY privacy_request_details_update ON public.privacy_request_details
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS privacy_request_details_delete ON public.privacy_request_details;
CREATE POLICY privacy_request_details_delete ON public.privacy_request_details
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  );

DROP POLICY IF EXISTS chargeback_details_select ON public.chargeback_details;
CREATE POLICY chargeback_details_select ON public.chargeback_details
  FOR SELECT TO public USING (
    (public.platform_is_tenant_member(tenant_id)
      OR public.support_grant_access(ticket_id, 'view')
      OR public.platform_has_permission(tenant_id, 'support.privacy'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS chargeback_details_insert ON public.chargeback_details;
CREATE POLICY chargeback_details_insert ON public.chargeback_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS chargeback_details_update ON public.chargeback_details;
CREATE POLICY chargeback_details_update ON public.chargeback_details
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS chargeback_details_delete ON public.chargeback_details;
CREATE POLICY chargeback_details_delete ON public.chargeback_details
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  );

DROP POLICY IF EXISTS support_case_details_select ON public.support_case_details;
CREATE POLICY support_case_details_select ON public.support_case_details
  FOR SELECT TO public USING (
    (public.platform_has_permission(tenant_id, 'support.privacy')
      OR public.support_grant_access(ticket_id, 'view'))
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_case_details_insert ON public.support_case_details;
CREATE POLICY support_case_details_insert ON public.support_case_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_case_details_update ON public.support_case_details;
CREATE POLICY support_case_details_update ON public.support_case_details
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
DROP POLICY IF EXISTS support_case_details_delete ON public.support_case_details;
CREATE POLICY support_case_details_delete ON public.support_case_details
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.platform_has_permission(tenant_id, 'support.privacy')
    AND public.support_ticket_visibility_ok(ticket_id)
  );
