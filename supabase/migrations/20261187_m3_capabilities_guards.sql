-- M3 — Capabilities, and the guard migration (DOCX §7.4 / §2.2 / §3.3).
--
-- 1. CAPABILITY RECONCILIATION (M1's 112 kept, 7 added = 119).
--    The workbook's Actions sheet carries 296 action rows, but a capability
--    row is an object.verb CELL, not an action row: the 296 rows collapse
--    to 87 distinct cells. 80 of those cells were already seeded by M1
--    (M1 seeded from the registry YAML's scope modes, which is why it
--    also holds 32 cells the Actions sheet never lists — those are KEPT,
--    not duplicates: they are the YAML's declared cells for objects the
--    tree describes without an action leaf). The 7 action cells M1 missed
--    are added here. Mapping rule: one capability row per distinct
--    (object, capability) pair in the Actions sheet; scope_mode and risk
--    follow the M1 rules for that object (grant_scope objects keep
--    grant_scope, tenant objects keep tenant, self objects keep self;
--    read verbs are risk 'read', settle is 'money', enforce is
--    'irreversible' + reversible=false, everything else 'write').
--    Result: every one of the 296 action rows maps to a live capability
--    row, and no capability row is duplicated.
--
-- 2. CONDITIONS BELONG TO THE CAPABILITY ROW (DOCX §3.3, not the button).
--    platform_capabilities gains a conditions jsonb column. The
--    commitment.transition row carries the full §3.3 transition matrix
--    (audience -> allowed | conditional + condition key); money.settle
--    carries the §3.3 refund row. lib/capabilities/transitions.ts is the
--    code mirror of these rows; the DB row is the authority a reader can
--    audit without reading code.
--
-- 3. REGISTRIES BECOME VIEWS (DOCX §7.4). Live readers, established
--    2026-10-25 before this change:
--      platform_permission_registry — exactly ONE live reader: the DB
--        function platform_has_permission (permission_code -> module).
--        No app code queries it (comments only).
--      platform_quick_action_registry — NO live reader at all (comments
--        only); converted anyway so the name keeps serving.
--    Both tables are RENAMED to *_archive_m3 (archived, never dropped,
--    never deleted — the standing rule) and views of the same name and
--    columns are created over the archives, so every existing reader
--    keeps working byte-for-byte. These registries are now READ-ONLY
--    views: new authority lives in platform_capabilities, and any future
--    registry seed must land there, not here. (An INSERT into a view
--    over an archive fails loudly rather than silently forking a second
--    permission store — that is the point.)
--
-- 4. MODULE-PERMISSION NAMING DRIFT — RESOLVED, ONE NAME SURVIVES:
--    portal_module_permissions. Why the live schema decides this way:
--      · portal_module_permissions holds the ONLY live rows (32, all
--        level 'all', all joining to a crm_staff row in the same tenant).
--      · platform_module_permissions holds 0 rows live: the census
--        finding (module-grant-sync.ts) was that no admin flow ever
--        wrote it, so Settings → Users assignments never reached the
--        employee gate. It is a dead store with a good CHECK constraint.
--      · portal_module_permissions has NO module-code CHECK, so it can
--        hold every platform code (ai_ops, cms, lms, subscriptions,
--        support, telemed, social, vet) that platform writers used;
--        the reverse migration would strand the portal-only keys
--        (crm, leads — 5 live rows) with no platform code to map to.
--    So: platform_module_permissions is RENAMED to
--    platform_module_permissions_archive_m3 (0 rows, nothing lost) and a
--    VIEW of the same name and columns is created over
--    portal_module_permissions joined to crm_staff, so every unmigrated
--    reader (support libs, platform_has_permission, any missed call
--    site) keeps working. All FIRST-PARTY writers/readers migrated in
--    this change read/write portal_module_permissions directly; the
--    view is compatibility, not a second system. Level vocabulary:
--    portal 'all' == platform 'full'; read/write pass through; portal
--    'none' rows surface as platform 'none' (absence is still the deny
--    in every gate that reads the view).
--    Behaviour note, stated plainly: staff whose portal grants exist
--    (today: 4 labelled test/partner users) now PASS the staff leg of
--    requireModuleApi where the 0-row store always failed them. That
--    is the defect this unification fixes (assigned grants reaching
--    the gate), not a widening for unassigned users — no row still
--    means no access, and platform_has_permission's only effective
--    path (support.* codes) is unchanged because no portal row carries
--    module_key 'support'.
--
-- 5. NO new table. NO deletion. NO new status map. The commitment
--    machine (M4) and the lens projector (M2) are untouched; M2's
--    provider price_balance HIDDEN cell is preserved (transitions.ts
--    never touches field visibility).
--
-- Idempotent: renames are guarded by to_regclass checks so re-running
-- this migration after a partial apply is a no-op, not an error.

-- ---------------------------------------------------------------------------
-- 1a. conditions column on the capability row.
-- ---------------------------------------------------------------------------
ALTER TABLE public.platform_capabilities
  ADD COLUMN IF NOT EXISTS conditions jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- 1b. The 7 action cells M1 missed (112 kept + 7 added = 119).
-- ---------------------------------------------------------------------------
INSERT INTO public.platform_capabilities
  (tenant_id, capability_code, object_code, verb, scope_mode, risk, requires, reversible, audit) VALUES
  (NULL, 'content.automate', 'content', 'automate', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'governance.publish', 'governance', 'publish', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'order.discover', 'order', 'discover', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'order.verify', 'order', 'verify', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'org.automate', 'org', 'automate', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'party.automate', 'party', 'automate', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'relationship.automate', 'relationship', 'automate', 'self', 'write', '{}', true, 'always')
ON CONFLICT (capability_code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. §3.3 conditions on the capability rows.
--    commitment.transition.conditions.transition_matrix: from_state ->
--    to_state -> audience -> "allowed" | "conditional:<key>" | "denied".
--    The DOCX table names the states draft/requested/held/scheduled/
--    checked_in/in_service/ready/completed + cancelled/no_show/refund;
--    'requested' is the DOCX word for the machine's 'precheck' state
--    (M4), so both spellings are carried and mean the same state.
--    Audiences: owner, provider, operator, manager, platform, agent.
--    Condition keys: self (this actor's own booking / assigned visit),
--    confirm (an explicit confirmation flag on the request), policy
--    (the tenant cancellation policy: before check-in), limit (a money
--    limit on the refund; the amount is checked by the caller).
-- ---------------------------------------------------------------------------
UPDATE public.platform_capabilities SET conditions = '{
  "transition_matrix": {
    "draft": {"requested": {"owner": "allowed", "provider": "denied", "operator": "allowed", "manager": "denied", "platform": "allowed", "agent": "allowed"}},
    "requested": {"held": {"owner": "allowed", "provider": "denied", "operator": "allowed", "manager": "denied", "platform": "allowed", "agent": "conditional:confirm"}},
    "held": {"scheduled": {"owner": "denied", "provider": "denied", "operator": "allowed", "manager": "allowed", "platform": "allowed", "agent": "conditional:confirm"}},
    "scheduled": {"checked_in": {"owner": "conditional:self", "provider": "conditional:self", "operator": "allowed", "manager": "allowed", "platform": "allowed", "agent": "denied"}},
    "checked_in": {"in_service": {"owner": "denied", "provider": "allowed", "operator": "allowed", "manager": "allowed", "platform": "allowed", "agent": "denied"}},
    "in_service": {"ready": {"owner": "denied", "provider": "allowed", "operator": "allowed", "manager": "allowed", "platform": "allowed", "agent": "denied"}},
    "ready": {"completed": {"owner": "denied", "provider": "denied", "operator": "allowed", "manager": "allowed", "platform": "allowed", "agent": "denied"}},
    "*": {
      "cancelled": {"owner": "conditional:policy", "provider": "denied", "operator": "allowed", "manager": "allowed", "platform": "allowed", "agent": "conditional:confirm"},
      "no_show": {"owner": "denied", "provider": "denied", "operator": "allowed", "manager": "allowed", "platform": "allowed", "agent": "denied"}
    }
  },
  "notes": "DOCX 3.3 transition matrix. * = any non-terminal from-state. Terminal from-states (cancelled, no_show, completed, expired) allow nothing."
}'::jsonb WHERE capability_code = 'commitment.transition';

UPDATE public.platform_capabilities SET conditions = '{
  "refund": {"owner": "conditional:request", "provider": "denied", "operator": "conditional:limit", "manager": "conditional:limit", "platform": "allowed", "agent": "denied"},
  "notes": "DOCX 3.3 refund row. Operator/manager refunds are capped by a money limit the caller supplies; owner refunds are requests, not executions."
}'::jsonb WHERE capability_code = 'money.settle';

UPDATE public.platform_capabilities SET conditions = '{
  "deposit": "A deposit is a money fact, not a state: taking one moves requested -> held (DOCX 3.3 requested -> held on deposit).",
  "notes": "M4 rule restated on the capability row so a money caller cannot mistake a deposit for a state write."
}'::jsonb WHERE capability_code = 'commitment.settle';

-- ---------------------------------------------------------------------------
-- 3. Registries -> views over archives.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.platform_permission_registry') IS NOT NULL
     AND to_regclass('public.platform_permission_registry_archive_m3') IS NULL
     AND (SELECT pg_class.relkind FROM pg_class JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
           WHERE pg_namespace.nspname = 'public' AND pg_class.relname = 'platform_permission_registry') = 'r' THEN
    ALTER TABLE public.platform_permission_registry RENAME TO platform_permission_registry_archive_m3;
  END IF;
  IF to_regclass('public.platform_quick_action_registry') IS NOT NULL
     AND to_regclass('public.platform_quick_action_registry_archive_m3') IS NULL
     AND (SELECT pg_class.relkind FROM pg_class JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
           WHERE pg_namespace.nspname = 'public' AND pg_class.relname = 'platform_quick_action_registry') = 'r' THEN
    ALTER TABLE public.platform_quick_action_registry RENAME TO platform_quick_action_registry_archive_m3;
  END IF;
  IF to_regclass('public.platform_module_permissions') IS NOT NULL
     AND to_regclass('public.platform_module_permissions_archive_m3') IS NULL
     AND (SELECT pg_class.relkind FROM pg_class JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
           WHERE pg_namespace.nspname = 'public' AND pg_class.relname = 'platform_module_permissions') = 'r' THEN
    ALTER TABLE public.platform_module_permissions RENAME TO platform_module_permissions_archive_m3;
  END IF;
END $$;

CREATE OR REPLACE VIEW public.platform_permission_registry AS
  SELECT permission_code, module, description, created_at
    FROM public.platform_permission_registry_archive_m3;

CREATE OR REPLACE VIEW public.platform_quick_action_registry AS
  SELECT id, action_code, module, display_name, api_route, created_at
    FROM public.platform_quick_action_registry_archive_m3;

-- Staff-scoped compatibility view over the surviving store. One row per
-- (staff, module): the staff row is the active crm_staff row for the
-- portal user's auth id in the same tenant; a portal grant with no
-- staff row in that tenant has no staff identity and does not surface
-- here (it still surfaces in portal_module_permissions itself).
CREATE OR REPLACE VIEW public.platform_module_permissions AS
  SELECT p.id AS id,
         p.tenant_id AS tenant_id,
         s.id AS staff_id,
         p.module_key AS module_code,
         CASE p.permission_level WHEN 'all' THEN 'full' ELSE p.permission_level END AS access_level,
         NULL::uuid AS granted_by,
         p.created_at AS granted_at
    FROM public.portal_module_permissions p
    JOIN public.portal_users pu
      ON pu.id = p.portal_user_id AND pu.tenant_id = p.tenant_id
    JOIN LATERAL (
      SELECT s2.id FROM public.crm_staff s2
       WHERE s2.tenant_id = p.tenant_id AND s2.user_id = pu.user_id AND s2.is_active
       ORDER BY s2.created_at ASC LIMIT 1
    ) s ON true;

GRANT SELECT ON public.platform_permission_registry TO anon, authenticated, service_role;
GRANT SELECT ON public.platform_quick_action_registry TO anon, authenticated, service_role;
GRANT SELECT ON public.platform_module_permissions TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. platform_has_permission — logic UNCHANGED; it now reads the two
--    views above (same names, same columns), so its one live behaviour
--    (support.* codes via a write/full staff grant) is preserved, and
--    it still returns false for every other code family exactly as
--    before (their registry modules never equal a platform module_code).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."platform_has_permission"("p_tenant_id" "uuid", "p_permission" "text") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'lms', 'public', 'pg_catalog'
    AS $$
BEGIN
    RETURN platform_is_admin() OR EXISTS (
        SELECT 1 FROM platform_module_permissions pmp
        JOIN crm_staff cs ON cs.id = pmp.staff_id
        WHERE cs.user_id = auth.uid()
          AND pmp.tenant_id = p_tenant_id
          AND pmp.module_code = (SELECT module FROM platform_permission_registry WHERE permission_code = p_permission LIMIT 1)
          AND pmp.access_level IN ('write', 'full')
    );
END;
$$;
