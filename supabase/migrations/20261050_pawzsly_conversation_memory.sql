-- 20261050_pawzsly_conversation_memory.sql
-- Pawzsly Memory — the saved-conversations store behind the Memory page
-- (Sunny, 2026-10-14: "add a memory page. Where conversations are saved.").
--
-- The tables already exist and the chat route already persists signed-in
-- conversations into them (pawzly_chat_sessions / pawzly_chat_messages,
-- created with the original Pawzsly build). What they cannot yet do:
--   1. remember which operating context(s) a conversation passed through
--      (the hamburger contexts landed 2026-10-14, after these tables);
--   2. re-render a saved thread faithfully — link pills, context action
--      buttons and the vet-escalation flag were never stored;
--   3. be read back by anyone — RLS is enabled but NO policy exists, so
--      the PostgREST path is fully closed and only the app's owner-checked
--      queries (raw pg, the house pattern) ever touch the rows.
-- This migration is purely additive: two context columns, one payload
-- column, and owner-only RLS policies.
--
-- HONEST SCOPE NOTE (same convention as 20261033): the app connects
-- through raw pg as the postgres role, which BYPASSES RLS. The policies
-- below bind PostgREST / auth.uid() connections to the conversation's
-- owner; application-path enforcement is the API layer's owner predicate
-- (tenant_id + auth_user_id on every query), exactly as the chat route's
-- persist step already does. No stronger claim is made.
--
-- context values: the six Pawzsly contexts (shop, book, triage,
-- telemedicine, learn, manage) are validated in code by isPawzslyContext
-- before every write — no DB CHECK, so the vocabulary stays in one place
-- (src/lib/pawzsly/context.ts).

-- ── Context tracking ────────────────────────────────────────────────
-- sessions.context = the conversation's active (most recent) context —
-- what resume restores. messages.context = the context that exchange ran
-- in; the list of contexts a conversation passed through is the ordered
-- distinct set over its messages.
ALTER TABLE public.pawzly_chat_sessions ADD COLUMN IF NOT EXISTS context text;
ALTER TABLE public.pawzly_chat_messages ADD COLUMN IF NOT EXISTS context text;

-- ── Faithful re-render payload ──────────────────────────────────────
-- Assistant-message extras the thread renderer needs that have no column
-- of their own: { links: [{label, href}], actions: [{type, context,
-- label}], escalate_to_vet: boolean, triage_session_id: string|null }.
-- (Products, urgency and red flags already have dedicated columns.)
ALTER TABLE public.pawzly_chat_messages ADD COLUMN IF NOT EXISTS payload jsonb;

-- ── Deterministic message order ─────────────────────────────────────
-- created_at alone cannot order a thread: two messages written in the
-- same millisecond tie, and a probe proved the tie scrambles both the
-- thread order and the first-appearance order of contexts. A monotonic
-- identity sequence orders every future insert exactly; existing rows
-- receive values in storage order (they are historical and few).
ALTER TABLE public.pawzly_chat_messages ADD COLUMN IF NOT EXISTS seq bigint GENERATED ALWAYS AS IDENTITY;

-- ── Table grants ────────────────────────────────────────────────────
-- These two tables predate the platform's grant convention: only
-- service_role holds privileges, so an `authenticated` connection is
-- denied at the table level before RLS ever evaluates (verified live —
-- the role-switch probe fails 42501-style while support_* tables, which
-- carry the standard grants, probe fine). Grant the four verbs to
-- `authenticated` only: memory is owner-only, `anon` gets nothing, and
-- the policies below do the owner restriction.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pawzly_chat_sessions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pawzly_chat_messages TO authenticated;

-- ── Owner-only RLS policies ─────────────────────────────────────────
-- A Pawzsly conversation belongs to exactly one auth user. Nobody else
-- reads it — not another customer, not another tenant. Sessions key
-- directly on auth_user_id (stored as text); messages key through their
-- parent session (the sessions policy never looks back at messages, so
-- there is no policy recursion).
DROP POLICY IF EXISTS pawzly_sessions_owner_select ON public.pawzly_chat_sessions;
DROP POLICY IF EXISTS pawzly_sessions_owner_insert ON public.pawzly_chat_sessions;
DROP POLICY IF EXISTS pawzly_sessions_owner_update ON public.pawzly_chat_sessions;
DROP POLICY IF EXISTS pawzly_sessions_owner_delete ON public.pawzly_chat_sessions;

CREATE POLICY pawzly_sessions_owner_select ON public.pawzly_chat_sessions
  FOR SELECT USING (auth_user_id = (auth.uid())::text);
CREATE POLICY pawzly_sessions_owner_insert ON public.pawzly_chat_sessions
  FOR INSERT WITH CHECK (auth_user_id = (auth.uid())::text);
CREATE POLICY pawzly_sessions_owner_update ON public.pawzly_chat_sessions
  FOR UPDATE USING (auth_user_id = (auth.uid())::text)
  WITH CHECK (auth_user_id = (auth.uid())::text);
CREATE POLICY pawzly_sessions_owner_delete ON public.pawzly_chat_sessions
  FOR DELETE USING (auth_user_id = (auth.uid())::text);

DROP POLICY IF EXISTS pawzly_messages_owner_select ON public.pawzly_chat_messages;
DROP POLICY IF EXISTS pawzly_messages_owner_insert ON public.pawzly_chat_messages;
DROP POLICY IF EXISTS pawzly_messages_owner_update ON public.pawzly_chat_messages;
DROP POLICY IF EXISTS pawzly_messages_owner_delete ON public.pawzly_chat_messages;

CREATE POLICY pawzly_messages_owner_select ON public.pawzly_chat_messages
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.pawzly_chat_sessions s
     WHERE s.id = session_id AND s.auth_user_id = (auth.uid())::text));
CREATE POLICY pawzly_messages_owner_insert ON public.pawzly_chat_messages
  FOR INSERT WITH CHECK (EXISTS (
    SELECT 1 FROM public.pawzly_chat_sessions s
     WHERE s.id = session_id AND s.auth_user_id = (auth.uid())::text));
CREATE POLICY pawzly_messages_owner_update ON public.pawzly_chat_messages
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM public.pawzly_chat_sessions s
     WHERE s.id = session_id AND s.auth_user_id = (auth.uid())::text))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.pawzly_chat_sessions s
     WHERE s.id = session_id AND s.auth_user_id = (auth.uid())::text));
CREATE POLICY pawzly_messages_owner_delete ON public.pawzly_chat_messages
  FOR DELETE USING (EXISTS (
    SELECT 1 FROM public.pawzly_chat_sessions s
     WHERE s.id = session_id AND s.auth_user_id = (auth.uid())::text));
