-- M1 — Platform registries (DOCX §7.2 / MD §2.7), translated to live-schema
-- conventions. INERT: nothing reads these tables yet; no behaviour change.
--
-- Translation notes (the §7.2 sketches are NOT shippable as written):
--   * tenant_id added (NULL = platform-wide) with a B-Tree index on every
--     table; FKs enforced; B-Tree indexes on every FK column.
--   * RLS enabled on every new table with NO permissive policies (deny by
--     default). Readers get policies when M2/M3 wire surfaces; until then
--     the tables are inert. (The 2026-10-18 sweep left zero RLS-off tables.)
--   * owner_module seeds as 'platform' for all 18 objects: registry v2's
--     Modules sheet maps modules to scopes, not objects, so per-object
--     owners would be invented precision. Module owners land with M2.
--   * state_machine: only commitment carries its §3.2 machine; the other
--     17 objects seed '{}' — their machines are defined by later milestones.
--   * capability scope_mode rule: 'grant_scope' when the object's YAML
--     scope_modes include it, else the object's first listed scope.
--     risk from the YAML verb default_risk; enforce rows are the only
--     reversible=false rows (restrict/remove is irreversible).
--   * identity_grants DDL below matches the LIVE introspection of
--     2026-10-25 exactly (columns, defaults, PK, partial index, RLS on).
--     The two §2.7 columns are the only additive change to that table.
--   * platform_role_values is the archive home for §4.2 verdicts (archives,
--     never deletions). The seller rows are gate-computed by the DO block
--     at the end: they flip to retired only when the backfill gate is 0.
--   * front_desk is untouched everywhere (open owner decision). The
--     SELLER_ROLES array is untouched (byte-identical per owner ruling
--     2026-10-25: the duplicate 'seller' literal is residue, noted in
--     platform_role_values only, not collapsed).
--   * Every statement is idempotent (IF NOT EXISTS / ON CONFLICT) so this
--     migration is safe to re-apply; re-application also re-evaluates the
--     seller gate, which is how the archive flip happens after backfill.

-- ---------------------------------------------------------------------------
-- 1. platform_objects
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_objects (
  tenant_id uuid,
  object_code text PRIMARY KEY,
  display_name text NOT NULL,
  canonical_table text NOT NULL,
  state_machine jsonb NOT NULL,
  owner_module text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_objects_tenant_id_idx
  ON public.platform_objects USING btree (tenant_id);
ALTER TABLE public.platform_objects ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. platform_capabilities
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_capabilities (
  tenant_id uuid,
  capability_code text PRIMARY KEY,
  object_code text NOT NULL REFERENCES public.platform_objects (object_code),
  verb text NOT NULL CHECK (verb IN
    ('discover','inspect','draft','amend','transition','settle','converse',
     'publish','verify','enforce','measure','automate')),
  scope_mode text NOT NULL CHECK (scope_mode IN ('self','grant_scope','tenant','platform')),
  risk text NOT NULL CHECK (risk IN ('read','write','money','irreversible')),
  requires text[] NOT NULL DEFAULT '{}',
  reversible boolean NOT NULL DEFAULT true,
  audit text NOT NULL DEFAULT 'always',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_capabilities_tenant_id_idx
  ON public.platform_capabilities USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS platform_capabilities_object_code_idx
  ON public.platform_capabilities USING btree (object_code);
ALTER TABLE public.platform_capabilities ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. platform_lenses
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_lenses (
  tenant_id uuid,
  lens_code text PRIMARY KEY,
  object_code text NOT NULL REFERENCES public.platform_objects (object_code),
  audience text NOT NULL CHECK (audience IN
    ('owner','provider','operator','manager','platform','partner','agent')),
  surface_default text,
  transitions text[] NOT NULL DEFAULT '{}',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_lenses_tenant_id_idx
  ON public.platform_lenses USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS platform_lenses_object_code_idx
  ON public.platform_lenses USING btree (object_code);
ALTER TABLE public.platform_lenses ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 4. platform_lens_fields
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_lens_fields (
  tenant_id uuid,
  lens_code text NOT NULL REFERENCES public.platform_lenses (lens_code) ON DELETE CASCADE,
  field_path text NOT NULL,
  visibility text NOT NULL CHECK (visibility IN ('shown','hidden','masked')),
  label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (lens_code, field_path)
);
CREATE INDEX IF NOT EXISTS platform_lens_fields_tenant_id_idx
  ON public.platform_lens_fields USING btree (tenant_id);
ALTER TABLE public.platform_lens_fields ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 5. platform_lens_labels
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_lens_labels (
  tenant_id uuid,
  lens_code text NOT NULL REFERENCES public.platform_lenses (lens_code) ON DELETE CASCADE,
  state text NOT NULL,
  label text NOT NULL,
  tone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (lens_code, state)
);
CREATE INDEX IF NOT EXISTS platform_lens_labels_tenant_id_idx
  ON public.platform_lens_labels USING btree (tenant_id);
ALTER TABLE public.platform_lens_labels ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 6. identity_grants — DDL committed to the repo (live-only until now).
--    Shape matches the live introspection of 2026-10-25 exactly; the table
--    already exists live, so the CREATE is a no-op there. The two ALTERs
--    are the §2.7 sixth registry item (additive only — no reshape).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.identity_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  scope text NOT NULL,
  role text,
  membership_role text,
  tenant_id uuid,
  display_name text,
  station_name text,
  status text NOT NULL DEFAULT 'active',
  source text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS identity_grants_user_active
  ON public.identity_grants USING btree (user_id) WHERE status = 'active';
ALTER TABLE public.identity_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_grants
  ADD COLUMN IF NOT EXISTS location_ids uuid[] DEFAULT '{}';
ALTER TABLE public.identity_grants
  ADD COLUMN IF NOT EXISTS capabilities text[] DEFAULT '{}';

-- ---------------------------------------------------------------------------
-- 7. platform_role_values — archive home for §4.2 verdicts + role
--    vocabulary notes. Archives, never deletions: a value leaves a live
--    comparison only by a row here saying so, with the reason attached.
--    retire_after holds 'backfill' while a row is gated on the backfill
--    gate, otherwise an ISO date or NULL.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_role_values (
  tenant_id uuid,
  value text NOT NULL,
  source text NOT NULL,
  status text NOT NULL CHECK (status IN ('active','aliased','retired')),
  canonical text,
  reason text NOT NULL,
  retire_after text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (value, source)
);
CREATE INDEX IF NOT EXISTS platform_role_values_tenant_id_idx
  ON public.platform_role_values USING btree (tenant_id);
ALTER TABLE public.platform_role_values ENABLE ROW LEVEL SECURITY;

INSERT INTO public.platform_objects (tenant_id, object_code, display_name, canonical_table, state_machine, owner_module) VALUES
  (NULL, 'party', 'Party', 'crm_customers', '{}'::jsonb, 'platform'),
  (NULL, 'pet', 'Pet', 'crm_pets', '{}'::jsonb, 'platform'),
  (NULL, 'offering', 'Offering', 'crm_services', '{}'::jsonb, 'platform'),
  (NULL, 'commitment', 'Commitment', 'crm_appointments', '{"states":["draft","requested","held","scheduled","checked_in","in_service","ready","completed"],"terminals":["cancelled","no_show","expired"]}'::jsonb, 'platform'),
  (NULL, 'order', 'Order', 'commerce_sales', '{}'::jsonb, 'platform'),
  (NULL, 'fulfillment', 'Fulfillment', 'crm_grooming_records', '{}'::jsonb, 'platform'),
  (NULL, 'money', 'Money', 'commerce_payments', '{}'::jsonb, 'platform'),
  (NULL, 'evidence', 'Evidence', 'crm_documents', '{}'::jsonb, 'platform'),
  (NULL, 'communication', 'Communication', 'notification_center', '{}'::jsonb, 'platform'),
  (NULL, 'governance', 'Governance', 'policies', '{}'::jsonb, 'platform'),
  (NULL, 'insight', 'Insight', 'kpi_snapshots', '{}'::jsonb, 'platform'),
  (NULL, 'supply', 'Supply', 'erp_inventory_balances', '{}'::jsonb, 'platform'),
  (NULL, 'content', 'Content', 'cms_pages', '{}'::jsonb, 'platform'),
  (NULL, 'agreement', 'Agreement', 'cms_policy_acceptances', '{}'::jsonb, 'platform'),
  (NULL, 'relationship', 'Relationship', 'identity_grants', '{}'::jsonb, 'platform'),
  (NULL, 'workflow', 'Workflow', 'sync_jobs', '{}'::jsonb, 'platform'),
  (NULL, 'ai_system', 'AI system', 'ai_prompts', '{}'::jsonb, 'platform'),
  (NULL, 'org', 'Org', 'tenants', '{}'::jsonb, 'platform')
ON CONFLICT (object_code) DO NOTHING;

INSERT INTO public.platform_capabilities (tenant_id, capability_code, object_code, verb, scope_mode, risk, requires, reversible, audit) VALUES
  (NULL, 'party.amend', 'party', 'amend', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'party.converse', 'party', 'converse', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'party.discover', 'party', 'discover', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'party.draft', 'party', 'draft', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'party.inspect', 'party', 'inspect', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'party.measure', 'party', 'measure', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'pet.amend', 'pet', 'amend', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'pet.draft', 'pet', 'draft', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'pet.inspect', 'pet', 'inspect', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'offering.amend', 'offering', 'amend', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'offering.automate', 'offering', 'automate', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'offering.converse', 'offering', 'converse', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'offering.discover', 'offering', 'discover', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'offering.draft', 'offering', 'draft', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'offering.inspect', 'offering', 'inspect', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'offering.measure', 'offering', 'measure', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'offering.publish', 'offering', 'publish', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'offering.verify', 'offering', 'verify', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'commitment.amend', 'commitment', 'amend', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'commitment.automate', 'commitment', 'automate', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'commitment.converse', 'commitment', 'converse', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'commitment.discover', 'commitment', 'discover', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'commitment.draft', 'commitment', 'draft', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'commitment.inspect', 'commitment', 'inspect', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'commitment.measure', 'commitment', 'measure', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'commitment.settle', 'commitment', 'settle', 'grant_scope', 'money', '{}', true, 'always'),
  (NULL, 'commitment.transition', 'commitment', 'transition', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'order.amend', 'order', 'amend', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'order.automate', 'order', 'automate', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'order.converse', 'order', 'converse', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'order.draft', 'order', 'draft', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'order.enforce', 'order', 'enforce', 'grant_scope', 'irreversible', '{}', false, 'always'),
  (NULL, 'order.inspect', 'order', 'inspect', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'order.measure', 'order', 'measure', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'order.publish', 'order', 'publish', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'order.settle', 'order', 'settle', 'grant_scope', 'money', '{}', true, 'always'),
  (NULL, 'order.transition', 'order', 'transition', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'fulfillment.amend', 'fulfillment', 'amend', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'fulfillment.automate', 'fulfillment', 'automate', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'fulfillment.converse', 'fulfillment', 'converse', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'fulfillment.discover', 'fulfillment', 'discover', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'fulfillment.draft', 'fulfillment', 'draft', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'fulfillment.inspect', 'fulfillment', 'inspect', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'fulfillment.measure', 'fulfillment', 'measure', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'fulfillment.publish', 'fulfillment', 'publish', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'fulfillment.transition', 'fulfillment', 'transition', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'fulfillment.verify', 'fulfillment', 'verify', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'money.amend', 'money', 'amend', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'money.automate', 'money', 'automate', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'money.converse', 'money', 'converse', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'money.discover', 'money', 'discover', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'money.draft', 'money', 'draft', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'money.enforce', 'money', 'enforce', 'grant_scope', 'irreversible', '{}', false, 'always'),
  (NULL, 'money.inspect', 'money', 'inspect', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'money.measure', 'money', 'measure', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'money.publish', 'money', 'publish', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'money.settle', 'money', 'settle', 'grant_scope', 'money', '{}', true, 'always'),
  (NULL, 'money.transition', 'money', 'transition', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'money.verify', 'money', 'verify', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'evidence.amend', 'evidence', 'amend', 'self', 'write', '{}', true, 'always'),
  (NULL, 'evidence.discover', 'evidence', 'discover', 'self', 'read', '{}', true, 'always'),
  (NULL, 'evidence.draft', 'evidence', 'draft', 'self', 'write', '{}', true, 'always'),
  (NULL, 'evidence.enforce', 'evidence', 'enforce', 'self', 'irreversible', '{}', false, 'always'),
  (NULL, 'evidence.inspect', 'evidence', 'inspect', 'self', 'read', '{}', true, 'always'),
  (NULL, 'evidence.measure', 'evidence', 'measure', 'self', 'read', '{}', true, 'always'),
  (NULL, 'communication.amend', 'communication', 'amend', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'communication.automate', 'communication', 'automate', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'communication.converse', 'communication', 'converse', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'communication.discover', 'communication', 'discover', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'communication.draft', 'communication', 'draft', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'communication.inspect', 'communication', 'inspect', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'communication.measure', 'communication', 'measure', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'communication.verify', 'communication', 'verify', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'governance.automate', 'governance', 'automate', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'governance.draft', 'governance', 'draft', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'governance.inspect', 'governance', 'inspect', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'governance.measure', 'governance', 'measure', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'insight.amend', 'insight', 'amend', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'insight.discover', 'insight', 'discover', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'insight.measure', 'insight', 'measure', 'grant_scope', 'read', '{}', true, 'always'),
  (NULL, 'insight.publish', 'insight', 'publish', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'insight.transition', 'insight', 'transition', 'grant_scope', 'write', '{}', true, 'always'),
  (NULL, 'supply.draft', 'supply', 'draft', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'supply.inspect', 'supply', 'inspect', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'supply.measure', 'supply', 'measure', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'supply.publish', 'supply', 'publish', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'content.amend', 'content', 'amend', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'content.converse', 'content', 'converse', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'content.draft', 'content', 'draft', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'content.inspect', 'content', 'inspect', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'agreement.amend', 'agreement', 'amend', 'self', 'write', '{}', true, 'always'),
  (NULL, 'agreement.draft', 'agreement', 'draft', 'self', 'write', '{}', true, 'always'),
  (NULL, 'agreement.inspect', 'agreement', 'inspect', 'self', 'read', '{}', true, 'always'),
  (NULL, 'agreement.verify', 'agreement', 'verify', 'self', 'write', '{}', true, 'always'),
  (NULL, 'relationship.amend', 'relationship', 'amend', 'self', 'write', '{}', true, 'always'),
  (NULL, 'relationship.converse', 'relationship', 'converse', 'self', 'write', '{}', true, 'always'),
  (NULL, 'relationship.discover', 'relationship', 'discover', 'self', 'read', '{}', true, 'always'),
  (NULL, 'relationship.draft', 'relationship', 'draft', 'self', 'write', '{}', true, 'always'),
  (NULL, 'relationship.inspect', 'relationship', 'inspect', 'self', 'read', '{}', true, 'always'),
  (NULL, 'workflow.amend', 'workflow', 'amend', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'workflow.transition', 'workflow', 'transition', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'workflow.verify', 'workflow', 'verify', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'ai_system.amend', 'ai_system', 'amend', 'platform', 'write', '{}', true, 'always'),
  (NULL, 'ai_system.draft', 'ai_system', 'draft', 'platform', 'write', '{}', true, 'always'),
  (NULL, 'ai_system.inspect', 'ai_system', 'inspect', 'platform', 'read', '{}', true, 'always'),
  (NULL, 'org.amend', 'org', 'amend', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'org.converse', 'org', 'converse', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'org.discover', 'org', 'discover', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'org.draft', 'org', 'draft', 'tenant', 'write', '{}', true, 'always'),
  (NULL, 'org.inspect', 'org', 'inspect', 'tenant', 'read', '{}', true, 'always'),
  (NULL, 'org.settle', 'org', 'settle', 'tenant', 'money', '{}', true, 'always'),
  (NULL, 'org.transition', 'org', 'transition', 'tenant', 'write', '{}', true, 'always')
ON CONFLICT (capability_code) DO NOTHING;
-- ---------------------------------------------------------------------------
-- Seeds: seven commitment lenses, by hand (§7.8). Surface defaults from the
-- YAML audiences block; transitions stay empty until M3 wires capabilities.
-- The operator note records the owner correction of 2026-10-25: salon
-- admin and salon operator are one audience (the salon owner) with two
-- hats (lenses), not two audiences or identities. The manager lens
-- (accountable) is a separate lens and is NOT merged into that identity;
-- the accountant stays separate (see platform_role_values below).
-- ---------------------------------------------------------------------------
INSERT INTO public.platform_lenses (tenant_id, lens_code, object_code, audience, surface_default, transitions, notes) VALUES
  (NULL, 'commitment.owner', 'commitment', 'owner', 'record', '{}', 'the object is about them; relation subject'),
  (NULL, 'commitment.provider', 'commitment', 'provider', 'board', '{}', 'they do the work; relation provider'),
  (NULL, 'commitment.operator', 'commitment', 'operator', 'workspace', '{}', 'they run the day on someone else behalf; relation coordinator. Hat of the salon owner (same people as the salon-admin hat); operator runs today. Per owner correction 2026-10-25.'),
  (NULL, 'commitment.manager', 'commitment', 'manager', 'report', '{}', 'they answer for the location; relation accountable'),
  (NULL, 'commitment.platform', 'commitment', 'platform', 'index', '{}', 'they answer for the whole platform; relation operator_platform'),
  (NULL, 'commitment.partner', 'commitment', 'partner', 'index', '{}', 'part of the object is commercially theirs; relation third_party_interest'),
  (NULL, 'commitment.agent', 'commitment', 'agent', 'inherited', '{}', 'acting for one of the above, non-human; relation agent')
ON CONFLICT (lens_code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Seeds: the four ready labels (§7.3 acceptance, one booking, four labels).
-- Dash normalised to a colon per the standing plain-language copy rule
-- (no em dashes in visitor-facing copy); the words are the spec's own.
-- The platform row carries the raw state itself, as the spec requires.
-- ---------------------------------------------------------------------------
INSERT INTO public.platform_lens_labels (tenant_id, lens_code, state, label, tone) VALUES
  (NULL, 'commitment.owner', 'ready', 'Ready for pickup', 'positive'),
  (NULL, 'commitment.provider', 'ready', 'Done: note + photo', 'neutral'),
  (NULL, 'commitment.operator', 'ready', 'Ready: call owner', 'attention'),
  (NULL, 'commitment.platform', 'ready', 'ready', 'neutral')
ON CONFLICT (lens_code, state) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Seeds: §4.2 verdict rows (archives, never deletions) + role vocabulary
-- notes. Contradictory WORDING leaves a comparison by a row here; no code
-- is deleted for these verdicts — the old wording stays visible in
-- archived comments at the comparison sites.
-- ---------------------------------------------------------------------------
INSERT INTO public.platform_role_values (tenant_id, value, source, status, canonical, reason, retire_after) VALUES
  (NULL, 'reception', 'staff', 'aliased', 'staff', 'Not a defined role; mapped to staff on read in pawz-auth.ts staff resolution (no row rewrites). Team invites already normalise to staff. Per DOCX §4.2.', NULL),
  (NULL, 'platform_admin', 'tenant_memberships', 'retired', 'platform_admin', 'Excluded from the membership comparison only (per-source split in pawz-auth.ts); platform_admin is never a tenant_memberships CHECK value. The audited platform_admins route and the staff comparison are unchanged. Per DOCX §4.2.', NULL),
  (NULL, 'platform_admin', 'staff', 'active', 'platform_admin', 'Staff comparison unchanged (pawz-auth.ts staff resolution keeps platform_admin). Per DOCX §4.2.', NULL),
  (NULL, 'stylist', 'tenant_memberships', 'retired', 'stylist', 'No longer compared to membership (membership groomer comparison drops stylist); remains a live staff.role value. Per DOCX §4.2.', NULL),
  (NULL, 'stylist', 'staff', 'active', 'stylist', 'Live in unconstrained staff tables; not a membership value. Per DOCX §4.2.', NULL),
  (NULL, 'bather', 'tenant_memberships', 'retired', 'bather', 'No longer compared to membership (membership groomer comparison drops bather); remains a live staff.role value. Per DOCX §4.2.', NULL),
  (NULL, 'bather', 'staff', 'active', 'bather', 'Live in unconstrained staff tables; not a membership value. Per DOCX §4.2.', NULL),
  (NULL, 'salon admin', 'role vocabulary', 'active', 'salon admin', 'Same people as salon operator: one audience (the salon owner), two hats (lenses). Admin hat runs the whole salon. Not a separate people group. Per owner correction 2026-10-25.', NULL),
  (NULL, 'salon operator', 'role vocabulary', 'active', 'salon operator', 'Same people as salon admin: one audience (the salon owner), two hats (lenses). Operator hat runs today (check-in, till, payments, register). Not a separate people group. Per owner correction 2026-10-25.', NULL),
  (NULL, 'accountant', 'role vocabulary', 'active', 'accountant', 'Separate people group; the salon admin/operator identity is NOT extended to accountant. Per owner correction 2026-10-25.', NULL),
  (NULL, 'seller', 'code literal (SELLER_ROLES)', 'active', 'seller', 'Duplicate literal in SELLER_ROLES is residue, not contradictory language (seller is a defined role and stays seller); left byte-identical per owner ruling 2026-10-25. Noted here only, not collapsed. The array''s reception element is unreachable after the staff read-map but likewise retained byte-identical.', NULL)
ON CONFLICT (value, source) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Seller archive gate (§4.2). NOTE on the column: the doc's gate query
-- spells g.account_id, but the live identity_grants table has no such
-- column — its user link is user_id (confirmed by introspection
-- 2026-10-25 and by pawz-auth.ts, which selects .eq("user_id", ...)).
-- The gate below is the doc's gate with the live column name; the
-- semantics are identical. It flips the seller rows to retired ONLY when
-- the count is 0; otherwise they stay live marked retire_after_backfill.
-- Re-application re-evaluates the gate, which is how the flip happens
-- after backfill completes.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  gate_count int;
BEGIN
  SELECT count(*) INTO gate_count
  FROM auth.users u
  WHERE NOT EXISTS (
    SELECT 1 FROM public.identity_grants g
    WHERE g.user_id = u.id
      AND g.scope IN ('seller', 'employee')
      AND g.status <> 'revoked'
  );
  INSERT INTO public.platform_role_values (tenant_id, value, source, status, canonical, reason, retire_after) VALUES
    (NULL, 'seller', 'portal_users',
     CASE WHEN gate_count = 0 THEN 'retired' ELSE 'active' END,
     'seller',
     'Reachable via portal_users routing, door validation, and grant shaping; archive flips to retired only after the backfill gate returns 0. Seller is a defined role and stays seller (no rename). Per DOCX §4.2.',
     CASE WHEN gate_count = 0 THEN NULL ELSE 'backfill' END),
    (NULL, 'seller', 'staff',
     CASE WHEN gate_count = 0 THEN 'retired' ELSE 'active' END,
     'seller',
     'Reachable via staff rows through routing, door validation, and grant shaping; archive flips to retired only after the backfill gate returns 0. Seller is a defined role and stays seller (no rename). Per DOCX §4.2.',
     CASE WHEN gate_count = 0 THEN NULL ELSE 'backfill' END)
  ON CONFLICT (value, source) DO UPDATE SET
    status = EXCLUDED.status,
    retire_after = EXCLUDED.retire_after,
    reason = EXCLUDED.reason,
    changed_at = now();
END $$;
