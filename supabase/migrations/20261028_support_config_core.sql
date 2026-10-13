-- 20261028_support_config_core.sql
-- Support Desk enterprise schema, build-order STEP 1 (part B) —
-- spec §10 configuration core + §0 inheritance columns.
--
-- Configuration tables carry: scope ('master'|'tenant'), tenant_id
-- (NULL iff scope='master'), inherits_from_id (config inheritance:
-- tenant override rows point at the master row they refine;
-- resolution = tenant override, else master default), locked_by_master,
-- row_version. Personal/operational tables (signatures, drafts,
-- notification prefs) carry tenant_id only — they are not inheritable
-- configuration.
--
-- support_categories is the desk's department registry. Its `code` is
-- GLOBALLY unique in v1 — that is what makes the tickets.category
-- foreign key enforceable (a tenant-scoped code namespace cannot be an
-- FK target). Registry rows are seeded at master scope; per-tenant
-- category *configuration* beyond the registry is a rewire-phase call,
-- recorded here rather than silently designed away.

-- Business hours first: SLA policies and holidays reference it.
CREATE TABLE IF NOT EXISTS public.support_business_hours (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_business_hours(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  name             text NOT NULL,
  timezone         text NOT NULL DEFAULT 'UTC',
  schedule         jsonb NOT NULL DEFAULT '{}'::jsonb,  -- {mon:[[9,17]],...} local intervals
  is_default       boolean NOT NULL DEFAULT false,
  is_active        boolean NOT NULL DEFAULT true,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_business_hours_tenant_idx
  ON public.support_business_hours (tenant_id);

CREATE TABLE IF NOT EXISTS public.support_holidays (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_holidays(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  business_hours_id uuid REFERENCES public.support_business_hours(id) ON DELETE CASCADE,
  holiday_date     date NOT NULL,
  name             text NOT NULL,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_holidays_tenant_idx
  ON public.support_holidays (tenant_id);
CREATE INDEX IF NOT EXISTS support_holidays_hours_idx
  ON public.support_holidays (business_hours_id, holiday_date);

CREATE TABLE IF NOT EXISTS public.support_sla_policies (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope                 text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id             uuid,
  inherits_from_id      uuid REFERENCES public.support_sla_policies(id) ON DELETE SET NULL,
  locked_by_master      boolean NOT NULL DEFAULT false,
  name                  text NOT NULL,
  first_response_minutes integer CHECK (first_response_minutes IS NULL OR first_response_minutes >= 0),
  next_reply_minutes     integer CHECK (next_reply_minutes IS NULL OR next_reply_minutes >= 0),
  resolution_minutes     integer CHECK (resolution_minutes IS NULL OR resolution_minutes >= 0),
  uses_business_hours    boolean NOT NULL DEFAULT true,
  business_hours_id      uuid REFERENCES public.support_business_hours(id) ON DELETE SET NULL,
  is_default             boolean NOT NULL DEFAULT false,
  is_active              boolean NOT NULL DEFAULT true,
  row_version            integer NOT NULL DEFAULT 1,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_sla_policies_tenant_idx
  ON public.support_sla_policies (tenant_id);

CREATE TABLE IF NOT EXISTS public.support_teams (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_teams(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  code             text NOT NULL,
  name             text NOT NULL,
  description      text,
  is_active        boolean NOT NULL DEFAULT true,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS support_teams_scope_code_uidx
  ON public.support_teams (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
CREATE INDEX IF NOT EXISTS support_teams_tenant_idx
  ON public.support_teams (tenant_id);

CREATE TABLE IF NOT EXISTS public.support_team_members (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  team_id        uuid NOT NULL REFERENCES public.support_teams(id) ON DELETE CASCADE,
  staff_id       uuid NOT NULL REFERENCES public.crm_staff(id) ON DELETE CASCADE,
  role           text,
  max_concurrent integer CHECK (max_concurrent IS NULL OR max_concurrent >= 0),
  is_available   boolean NOT NULL DEFAULT true,
  row_version    integer NOT NULL DEFAULT 1,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, staff_id)
);
CREATE INDEX IF NOT EXISTS support_team_members_tenant_idx
  ON public.support_team_members (tenant_id);
CREATE INDEX IF NOT EXISTS support_team_members_staff_idx
  ON public.support_team_members (staff_id);

CREATE TABLE IF NOT EXISTS public.support_staff_skills (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  staff_id    uuid NOT NULL REFERENCES public.crm_staff(id) ON DELETE CASCADE,
  skill_code  text NOT NULL,
  level       integer NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5),
  row_version integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, skill_code)
);
CREATE INDEX IF NOT EXISTS support_staff_skills_tenant_idx
  ON public.support_staff_skills (tenant_id);

-- Category registry (see header note on global code uniqueness).
CREATE TABLE IF NOT EXISTS public.support_categories (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  text NOT NULL UNIQUE,
  scope                 text NOT NULL DEFAULT 'master' CHECK (scope IN ('master','tenant')),
  tenant_id             uuid,
  inherits_from_code    text REFERENCES public.support_categories(code) ON DELETE SET NULL,
  locked_by_master      boolean NOT NULL DEFAULT false,
  name                  text NOT NULL,
  parent_code           text REFERENCES public.support_categories(code) ON DELETE SET NULL,
  default_team_id       uuid REFERENCES public.support_teams(id) ON DELETE SET NULL,
  default_sla_policy_id uuid REFERENCES public.support_sla_policies(id) ON DELETE SET NULL,
  regulated             boolean NOT NULL DEFAULT false,
  is_active             boolean NOT NULL DEFAULT true,
  sort_order            integer NOT NULL DEFAULT 0,
  row_version           integer NOT NULL DEFAULT 1,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);

INSERT INTO public.support_categories (code, name, regulated, sort_order) VALUES
  ('general',          'General',          false, 10),
  ('billing',          'Billing',          false, 20),
  ('technical',        'Technical',        false, 30),
  ('seller_support',   'Seller Support',   false, 40),
  ('payments',         'Payments',         false, 50),
  ('chargeback',       'Chargebacks',      false, 60),
  ('dmca',             'DMCA',             true,  70),
  ('privacy_request',  'Privacy Requests', true,  80),
  ('trust_safety',     'Trust & Safety',   true,  90),
  ('legal',            'Legal',            true,  100),
  ('law_enforcement',  'Law Enforcement',  true,  110)
ON CONFLICT (code) DO NOTHING;

-- tickets.category: CHECK -> FK to the registry. Values are unchanged
-- text codes, so shipped desk reads/writes are unaffected; the six
-- shipped codes are all seeded above and the table holds 0 rows.
ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_category_check;
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_category_fk
  FOREIGN KEY (category) REFERENCES public.support_categories(code) ON UPDATE CASCADE;

-- Channels: per-channel intake configuration. reopen_window_days is
-- the §2 conversation rule: a requester writing on a resolved/closed
-- ticket within the window reopens THAT ticket (reopened_count /
-- reopened_at stamped, 'reopened' event); after the window the desk
-- opens a new ticket with follow_up_of_id set and a NEW
-- conversation_id. Default 14 days per spec.
CREATE TABLE IF NOT EXISTS public.support_channels (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL DEFAULT 'tenant' CHECK (scope IN ('master','tenant')),
  tenant_id        uuid,
  inherits_from_id uuid REFERENCES public.support_channels(id) ON DELETE SET NULL,
  locked_by_master boolean NOT NULL DEFAULT false,
  code             text NOT NULL CHECK (code IN ('email','web_form','in_app','api','chat','phone','sms')),
  name             text NOT NULL,
  is_active        boolean NOT NULL DEFAULT true,
  sending_domain   text,
  allow_list       jsonb NOT NULL DEFAULT '[]'::jsonb,
  block_list       jsonb NOT NULL DEFAULT '[]'::jsonb,
  spam_quarantine  boolean NOT NULL DEFAULT true,
  reopen_window_days integer NOT NULL DEFAULT 14 CHECK (reopen_window_days >= 0),
  max_attachment_bytes       bigint CHECK (max_attachment_bytes IS NULL OR max_attachment_bytes > 0),
  max_ticket_attachment_bytes bigint CHECK (max_ticket_attachment_bytes IS NULL OR max_ticket_attachment_bytes > 0),
  blocked_extensions text[] NOT NULL DEFAULT '{exe,bat,cmd,sh,js,jar,msi,dll,scr,com,vbs,ps1}'::text[],
  config           jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'master' AND tenant_id IS NULL) OR (scope = 'tenant' AND tenant_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS support_channels_scope_code_uidx
  ON public.support_channels (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), code);
CREATE INDEX IF NOT EXISTS support_channels_tenant_idx
  ON public.support_channels (tenant_id);

-- Personal/operational (not inheritable configuration).
CREATE TABLE IF NOT EXISTS public.support_signatures (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  staff_id    uuid NOT NULL REFERENCES public.crm_staff(id) ON DELETE CASCADE,
  team_id     uuid REFERENCES public.support_teams(id) ON DELETE SET NULL,
  body        text NOT NULL,
  is_default  boolean NOT NULL DEFAULT false,
  row_version integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_signatures_tenant_idx
  ON public.support_signatures (tenant_id);
CREATE INDEX IF NOT EXISTS support_signatures_staff_idx
  ON public.support_signatures (staff_id);

CREATE TABLE IF NOT EXISTS public.support_drafts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  ticket_id   uuid REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  staff_id    uuid NOT NULL REFERENCES public.crm_staff(id) ON DELETE CASCADE,
  body        text NOT NULL DEFAULT '',
  metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_version integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_drafts_tenant_idx
  ON public.support_drafts (tenant_id);
CREATE INDEX IF NOT EXISTS support_drafts_ticket_idx
  ON public.support_drafts (ticket_id);

CREATE TABLE IF NOT EXISTS public.support_notification_prefs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  staff_id    uuid NOT NULL REFERENCES public.crm_staff(id) ON DELETE CASCADE,
  event_kind  text NOT NULL,
  channel     text NOT NULL CHECK (channel IN ('in_app','email','push')),
  enabled     boolean NOT NULL DEFAULT true,
  digest      boolean NOT NULL DEFAULT false,
  row_version integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, staff_id, event_kind, channel)
);
CREATE INDEX IF NOT EXISTS support_notification_prefs_tenant_idx
  ON public.support_notification_prefs (tenant_id);
