-- 20261080 — Pawzsly Manage governor store (framework installation I-3).
--
-- WHAT THIS MIGRATION DOES
--   Adds public.pawzly_ai_preferences — the per-user governor store for
--   Pawzsly. Doctrine (owner's, binding): AI is involved in every event by
--   default; the ONLY control is what a user prevents in their portal's
--   Manage surface. So this table only ever records explicit choices:
--   a MISSING row means ALLOWED (default-on), and a row with
--   allowed = false is an explicit prevention.
--
--   One row per (tenant_id, user_id, capability). user_id is the portal
--   account's auth user id. capability is one of the keys in
--   PAWZSLY_CAPABILITIES (src/lib/pawzly/governor.ts):
--     shopping_help, order_lookup, learning_suggestions, care_reminders,
--     conversational_memory, booking_on_behalf, pet_creation, add_to_bag,
--     reminders_followups, telemedicine_guidance.
--   Tele-triage escalation behavior is a safety floor and is deliberately
--   NOT a capability here — it is not governable.
--
--   Access: the app reads/writes this table server-side only (raw pg,
--   which bypasses RLS). RLS is enabled with tenant-member policies in
--   the 20261078/20261079 pattern as defense in depth, and anon /
--   authenticated hold no grants (20261077 posture: no anon/authenticated
--   non-SELECT grants; default privileges already seal new tables, the
--   REVOKE below states it explicitly).
--
-- Idempotent: safe to re-apply.

CREATE TABLE IF NOT EXISTS public.pawzly_ai_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL,
  capability text NOT NULL,
  allowed boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, capability)
);

CREATE INDEX IF NOT EXISTS pawzly_ai_preferences_user_idx
  ON public.pawzly_ai_preferences (tenant_id, user_id);

ALTER TABLE public.pawzly_ai_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pawzly_ai_preferences_select ON public.pawzly_ai_preferences;
CREATE POLICY pawzly_ai_preferences_select ON public.pawzly_ai_preferences
  FOR SELECT USING (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS pawzly_ai_preferences_insert ON public.pawzly_ai_preferences;
CREATE POLICY pawzly_ai_preferences_insert ON public.pawzly_ai_preferences
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS pawzly_ai_preferences_update ON public.pawzly_ai_preferences;
CREATE POLICY pawzly_ai_preferences_update ON public.pawzly_ai_preferences
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS pawzly_ai_preferences_delete ON public.pawzly_ai_preferences;
CREATE POLICY pawzly_ai_preferences_delete ON public.pawzly_ai_preferences
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

REVOKE ALL ON public.pawzly_ai_preferences FROM anon, authenticated;
