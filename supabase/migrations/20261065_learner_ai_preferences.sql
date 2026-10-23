-- 20261065: learner AI preferences (§6.16.11.1.2). The tutor model
-- selector persists the learner's choice here; the value is always
-- one of the gateway's already-configured models (validated at the
-- API) and is honored as the first-try model inside the gateway's
-- existing rotation — no model is added, removed, or repriced by
-- this store. Applied live via the Supabase Management API on
-- 2026-10-23; this file is the record.
CREATE TABLE IF NOT EXISTS lms.learner_ai_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL,
  tutor_model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
