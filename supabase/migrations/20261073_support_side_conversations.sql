-- ============================================================================
-- 20261073 — §14 SIDE CONVERSATIONS (support-gaps build, 2026-10-14).
--
-- Designed from the tree's §14 text: "side conversations — linked
-- secondary threads with OWN participants (staff or external email),
-- not visible to the requester; writes ride the ticket events trail."
-- The tree names no column list, so the store is the smallest honest
-- shape that carries the text: a conversation row (subject, status),
-- a participants table (staff by FK, externals by email — the tree's
-- "internal or external participants"), and a messages table (the
-- thread itself; author is staff or an external label). Requester
-- invisibility is structural: requester reads (csat/attachments/
-- thread) never touch these tables — the desk read includes internal
-- notes by flag, side threads by their own surface only.
--
-- FK style mirrors the house (verified firsthand 2026-10-14):
-- staff references are single-column FKs to crm_staff(id) ON DELETE
-- SET NULL (support_tickets' own style); ticket integrity rides the
-- (tenant_id, ticket_id) composite to support_tickets (the
-- support_time_entries style). RLS + the four platform policies copy
-- support_queues/support_jobs verbatim in shape.
--
-- Executed LIVE via the Management API on 2026-10-14; this file is
-- the branch record only (Sunny's migration discipline).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.support_side_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_by_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  row_version integer NOT NULL DEFAULT 1,
  CONSTRAINT support_side_conversations_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT support_side_conversations_ticket_fk
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.support_side_conversation_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  side_conversation_id uuid NOT NULL,
  staff_id uuid REFERENCES public.crm_staff(id) ON DELETE CASCADE,
  email text,
  added_by_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT side_participants_identity_ck CHECK (staff_id IS NOT NULL OR email IS NOT NULL),
  CONSTRAINT side_participants_conversation_fk
    FOREIGN KEY (tenant_id, side_conversation_id)
    REFERENCES public.support_side_conversations (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.support_side_conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  side_conversation_id uuid NOT NULL,
  author_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  author_label text,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT side_messages_conversation_fk
    FOREIGN KEY (tenant_id, side_conversation_id)
    REFERENCES public.support_side_conversations (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS support_side_conversations_ticket_idx
  ON public.support_side_conversations (tenant_id, ticket_id, status);
CREATE INDEX IF NOT EXISTS side_participants_conversation_idx
  ON public.support_side_conversation_participants (tenant_id, side_conversation_id);
CREATE UNIQUE INDEX IF NOT EXISTS side_participants_staff_uq
  ON public.support_side_conversation_participants (tenant_id, side_conversation_id, staff_id)
  WHERE staff_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS side_participants_email_uq
  ON public.support_side_conversation_participants (tenant_id, side_conversation_id, lower(email))
  WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS side_messages_conversation_idx
  ON public.support_side_conversation_messages (tenant_id, side_conversation_id, created_at);

ALTER TABLE public.support_side_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_side_conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_side_conversation_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_side_conversations_select ON public.support_side_conversations;
CREATE POLICY support_side_conversations_select ON public.support_side_conversations
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_side_conversations_insert ON public.support_side_conversations;
CREATE POLICY support_side_conversations_insert ON public.support_side_conversations
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_side_conversations_update ON public.support_side_conversations;
CREATE POLICY support_side_conversations_update ON public.support_side_conversations
  FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_side_conversations_delete ON public.support_side_conversations;
CREATE POLICY support_side_conversations_delete ON public.support_side_conversations
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS side_participants_select ON public.support_side_conversation_participants;
CREATE POLICY side_participants_select ON public.support_side_conversation_participants
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS side_participants_insert ON public.support_side_conversation_participants;
CREATE POLICY side_participants_insert ON public.support_side_conversation_participants
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS side_participants_update ON public.support_side_conversation_participants;
CREATE POLICY side_participants_update ON public.support_side_conversation_participants
  FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS side_participants_delete ON public.support_side_conversation_participants;
CREATE POLICY side_participants_delete ON public.support_side_conversation_participants
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS side_messages_select ON public.support_side_conversation_messages;
CREATE POLICY side_messages_select ON public.support_side_conversation_messages
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS side_messages_insert ON public.support_side_conversation_messages;
CREATE POLICY side_messages_insert ON public.support_side_conversation_messages
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS side_messages_update ON public.support_side_conversation_messages;
CREATE POLICY side_messages_update ON public.support_side_conversation_messages
  FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS side_messages_delete ON public.support_side_conversation_messages;
CREATE POLICY side_messages_delete ON public.support_side_conversation_messages
  FOR DELETE USING (platform_is_tenant_member(tenant_id));
