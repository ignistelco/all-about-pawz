-- 20261027_support_counters_parties.sql
-- Support Desk enterprise schema, build-order STEP 1 (part A) —
-- spec: support-desk-enterprise-tree.md §0 conventions + §1 parties.
--
-- ticket_ref generation moves from the single global sequence
-- (support_ticket_ref_seq) to PER-TENANT counters (§2 Δ): a
-- row-locked counter row per tenant. COMPAT SHIM: the shipped desk
-- code inserts tickets WITHOUT ticket_ref and reads the generated ref
-- back via RETURNING — so generation moves into a BEFORE INSERT
-- trigger behind the same column. The old column DEFAULT is dropped;
-- any insert that supplies ticket_ref explicitly keeps it. Refs stay
-- 'SUP-' + zero-padded (min 4 digits), unique (tenant_id, ticket_ref)
-- by the shipped unique constraint.
--
-- The master tenant's counter is seeded from the global sequence's
-- current value so counter-minted refs never re-issue a ref that a
-- (cleaned) probe ticket once carried. Other tenants start at 0 —
-- per-tenant namespaces are independent by design.

CREATE TABLE IF NOT EXISTS public.support_ticket_counters (
  tenant_id  uuid PRIMARY KEY,
  last_ref   bigint NOT NULL DEFAULT 0 CHECK (last_ref >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Row-locked increment: the UPDATE takes the counter row's lock, so
-- concurrent ticket creates for one tenant serialize on it.
-- SECURITY DEFINER so ref generation works for any caller role
-- (the counter table itself stays RLS-guarded; see the RLS slice).
CREATE OR REPLACE FUNCTION public.support_next_ticket_ref(p_tenant_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $$
DECLARE
  v_next bigint;
BEGIN
  INSERT INTO public.support_ticket_counters (tenant_id, last_ref)
  VALUES (p_tenant_id, 0)
  ON CONFLICT (tenant_id) DO NOTHING;
  UPDATE public.support_ticket_counters
     SET last_ref = last_ref + 1, updated_at = now()
   WHERE tenant_id = p_tenant_id
  RETURNING last_ref INTO v_next;
  RETURN 'SUP-' || lpad(v_next::text, 4, '0');
END
$$;

CREATE OR REPLACE FUNCTION public.support_tickets_assign_ref()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.ticket_ref IS NULL THEN
    NEW.ticket_ref := public.support_next_ticket_ref(NEW.tenant_id);
  END IF;
  RETURN NEW;
END
$$;

ALTER TABLE public.support_tickets
  ALTER COLUMN ticket_ref DROP DEFAULT;

DROP TRIGGER IF EXISTS support_tickets_assign_ref ON public.support_tickets;
CREATE TRIGGER support_tickets_assign_ref
  BEFORE INSERT ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.support_tickets_assign_ref();

-- Seed the master tenant's counter from the legacy sequence position.
INSERT INTO public.support_ticket_counters (tenant_id, last_ref)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid,
       (SELECT last_value FROM public.support_ticket_ref_seq)
WHERE EXISTS (
  SELECT 1 FROM public.tenants
   WHERE id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid
)
ON CONFLICT (tenant_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- §1 PARTIES
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.support_organizations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  org_type    text NOT NULL
    CHECK (org_type IN ('pharmacy','franchise','vet_practice','seller_business','other')),
  name        text NOT NULL,
  email       text,
  phone       text,
  metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_version integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_organizations_tenant_idx
  ON public.support_organizations (tenant_id);

CREATE TABLE IF NOT EXISTS public.support_contacts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL,
  display_name      text,
  email_normalized  text,
  phone_normalized  text,
  locale            text,
  timezone          text,
  is_blocked        boolean NOT NULL DEFAULT false,
  abuse_score       numeric NOT NULL DEFAULT 0,
  is_vip            boolean NOT NULL DEFAULT false,
  customer_id       uuid REFERENCES public.crm_customers(id) ON DELETE SET NULL,
  staff_id          uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  seller_id         uuid REFERENCES public.sellers(id) ON DELETE SET NULL,
  merged_into_id    uuid REFERENCES public.support_contacts(id) ON DELETE SET NULL,
  metadata          jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_version       integer NOT NULL DEFAULT 1,
  deleted_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (merged_into_id IS NULL OR merged_into_id <> id)
);
CREATE INDEX IF NOT EXISTS support_contacts_tenant_idx
  ON public.support_contacts (tenant_id);
-- Identity lookups only among live, unmerged contacts: a merged-away
-- or soft-deleted contact must not block a fresh identity.
CREATE UNIQUE INDEX IF NOT EXISTS support_contacts_tenant_email_uidx
  ON public.support_contacts (tenant_id, email_normalized)
  WHERE email_normalized IS NOT NULL AND merged_into_id IS NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS support_contacts_tenant_phone_uidx
  ON public.support_contacts (tenant_id, phone_normalized)
  WHERE phone_normalized IS NOT NULL AND merged_into_id IS NULL AND deleted_at IS NULL;

-- Identity merge must not chain: a contact that is itself merged away
-- can never be a merge target (same guard pattern as ticket merges).
CREATE OR REPLACE FUNCTION public.support_contacts_merge_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_target_merged uuid;
BEGIN
  IF NEW.merged_into_id IS NOT NULL THEN
    SELECT merged_into_id INTO v_target_merged
      FROM public.support_contacts WHERE id = NEW.merged_into_id;
    IF v_target_merged IS NOT NULL THEN
      RAISE EXCEPTION 'support_contacts: merge target % is itself merged (chains are not allowed)', NEW.merged_into_id;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS support_contacts_merge_guard ON public.support_contacts;
CREATE TRIGGER support_contacts_merge_guard
  BEFORE INSERT OR UPDATE OF merged_into_id ON public.support_contacts
  FOR EACH ROW EXECUTE FUNCTION public.support_contacts_merge_guard();

CREATE TABLE IF NOT EXISTS public.support_contact_orgs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  contact_id      uuid NOT NULL REFERENCES public.support_contacts(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.support_organizations(id) ON DELETE CASCADE,
  role            text,
  row_version     integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contact_id, organization_id)
);
CREATE INDEX IF NOT EXISTS support_contact_orgs_tenant_idx
  ON public.support_contact_orgs (tenant_id);
CREATE INDEX IF NOT EXISTS support_contact_orgs_contact_idx
  ON public.support_contact_orgs (contact_id);
CREATE INDEX IF NOT EXISTS support_contact_orgs_org_idx
  ON public.support_contact_orgs (organization_id);

-- Internal account notes: agents only, never requester-visible.
CREATE TABLE IF NOT EXISTS public.support_contact_notes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  contact_id     uuid NOT NULL REFERENCES public.support_contacts(id) ON DELETE CASCADE,
  author_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  body           text NOT NULL,
  row_version    integer NOT NULL DEFAULT 1,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_contact_notes_tenant_idx
  ON public.support_contact_notes (tenant_id);
CREATE INDEX IF NOT EXISTS support_contact_notes_contact_idx
  ON public.support_contact_notes (contact_id, created_at);
