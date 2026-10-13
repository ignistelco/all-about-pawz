-- 20261029_support_config_rules.sql
-- Support Desk enterprise schema, build-order STEP 1 (part C) —
-- spec §10: escalation rules, routing rules, saved queues, macros,
-- canned replies, templates, automations. All inheritable
-- configuration (§0 scope/inherits/locked columns). These tables are
-- CONFIGURATION ONLY in this pass — engines that evaluate them are
-- application-phase (§20 step 5).

CREATE TABLE IF NOT EXISTS public.support_escalation_rules (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_escalation_rules(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  name             text NOT NULL,
  trigger_type     text NOT NULL CHECK (trigger_type IN ('sla_warning','breached','unassigned_age','reopened_n')),
  condition        jsonb NOT NULL DEFAULT '{}'::jsonb,
  action           text NOT NULL CHECK (action IN ('notify','reassign','raise_priority','add_watcher')),
  action_config    jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active        boolean NOT NULL DEFAULT true,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_escalation_rules_tenant_idx
  ON public.support_escalation_rules (tenant_id);

CREATE TABLE IF NOT EXISTS public.support_routing_rules (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_routing_rules(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  name             text NOT NULL,
  rule_order       integer NOT NULL DEFAULT 0,   -- rules evaluate in ascending order
  conditions       jsonb NOT NULL DEFAULT '{}'::jsonb,
  strategy         text NOT NULL DEFAULT 'manual'
    CHECK (strategy IN ('round_robin','least_loaded','skills_based','manual')),
  target_team_id   uuid REFERENCES public.support_teams(id) ON DELETE SET NULL,
  target_staff_id  uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  set_priority     text CHECK (set_priority IS NULL OR set_priority IN ('low','normal','high','urgent')),
  set_tags         text[] NOT NULL DEFAULT '{}'::text[],
  sla_policy_id    uuid REFERENCES public.support_sla_policies(id) ON DELETE SET NULL,
  is_active        boolean NOT NULL DEFAULT true,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_routing_rules_tenant_idx
  ON public.support_routing_rules (tenant_id, rule_order);

-- Saved queue views: personal | team | global.
CREATE TABLE IF NOT EXISTS public.support_queues (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_queues(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  name             text NOT NULL,
  owner_type       text NOT NULL DEFAULT 'global' CHECK (owner_type IN ('personal','team','global')),
  owner_staff_id   uuid REFERENCES public.crm_staff(id) ON DELETE CASCADE,
  owner_team_id    uuid REFERENCES public.support_teams(id) ON DELETE CASCADE,
  filter           jsonb NOT NULL DEFAULT '{}'::jsonb,  -- the saved view definition (facets/sort)
  is_shared        boolean NOT NULL DEFAULT false,
  sort_order       integer NOT NULL DEFAULT 0,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL)),
  CHECK ((owner_type = 'personal' AND owner_staff_id IS NOT NULL)
      OR (owner_type = 'team' AND owner_team_id IS NOT NULL)
      OR (owner_type = 'global'))
);
CREATE INDEX IF NOT EXISTS support_queues_tenant_idx
  ON public.support_queues (tenant_id);

CREATE TABLE IF NOT EXISTS public.support_macros (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_macros(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  name             text NOT NULL,
  description      text,
  actions          jsonb NOT NULL DEFAULT '[]'::jsonb,  -- ordered field/reply actions
  is_active        boolean NOT NULL DEFAULT true,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_macros_tenant_idx
  ON public.support_macros (tenant_id);

CREATE TABLE IF NOT EXISTS public.support_canned_replies (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_canned_replies(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  title            text NOT NULL,
  body             text NOT NULL,
  category_code    text REFERENCES public.support_categories(code) ON DELETE SET NULL,
  locale           text NOT NULL DEFAULT 'en-US',
  is_active        boolean NOT NULL DEFAULT true,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_canned_replies_tenant_idx
  ON public.support_canned_replies (tenant_id);

-- Message templates (locale fallback chain lives in the app phase;
-- regulated templates — DMCA/legal — ship locked so tenant edits
-- cannot weaken statutory wording).
CREATE TABLE IF NOT EXISTS public.support_templates (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_templates(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  code             text NOT NULL,
  name             text NOT NULL,
  channel          text NOT NULL DEFAULT 'email' CHECK (channel IN ('email','sms','in_app')),
  subject          text,
  body             text NOT NULL,
  locale           text NOT NULL DEFAULT 'en-US',
  locked           boolean NOT NULL DEFAULT false,
  is_active        boolean NOT NULL DEFAULT true,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS support_templates_scope_code_locale_uidx
  ON public.support_templates (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), code, locale);
CREATE INDEX IF NOT EXISTS support_templates_tenant_idx
  ON public.support_templates (tenant_id);

-- Automations: trigger/condition/action definitions. Loop guard,
-- dry-run and the per-tenant kill switch are columns NOW so the
-- step-5 engine inherits them; run history lands in
-- support_ticket_events as 'automation_fired'.
CREATE TABLE IF NOT EXISTS public.support_automations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_automations(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  name             text NOT NULL,
  trigger_event    text NOT NULL CHECK (trigger_event IN ('ticket_created','ticket_updated','message_received','time_based')),
  conditions       jsonb NOT NULL DEFAULT '{}'::jsonb,
  actions          jsonb NOT NULL DEFAULT '[]'::jsonb,
  dry_run          boolean NOT NULL DEFAULT false,
  kill_switch      boolean NOT NULL DEFAULT false,
  is_active        boolean NOT NULL DEFAULT true,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_automations_tenant_idx
  ON public.support_automations (tenant_id);
