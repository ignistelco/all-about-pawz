-- 20261061 — Admin §J AI Ops completion (Sunny's codify ruling, 2026-10-14).
--
-- RECORD ONLY. This file is the branch record of DDL executed DIRECTLY
-- against the live Supabase database via the Management API on 2026-10-14.
-- Schema applies in Supabase; this file never applies anything.
--
-- What the batch carries:
--   1. public.ai_disclosures — the J6 disclosure registry store. The admin
--      data graph names it (J6 AI Disclosures | ai_disclosures | Seller +
--      Customer + Telemed | Each sees own); it did not exist in any schema.
--      Registry rows are platform records (tenant_id NULL): tag = the
--      feature tag (e.g. pawzsly-ai-tele-triage), audience = seller |
--      customer | telemedicine, body = the disclosure copy, version bumps
--      on edit (the ai_prompts versioning idiom), status active/archived.
--   2. public.ai_tasks — the per-function AI work record Sunny's AI Ops
--      definition designs (2026-10-14: "ai ops is support, onboarding
--      checking dmca, checking brand opt outs replying to chat messages,
--      prodct descriptions, reviews"). One row per AI check / proposal /
--      draft: function + subject + input + output + state. States:
--      proposed (born) → applied | dismissed | recorded, decided by a
--      human at the function's desk (decided_by / decided_at). The AI
--      never takes the consequential act itself.
--   3. public.ai_incidents — J4's tree leaves Root cause / Remediation /
--      Post-mortems had no columns on the designed incident store; the
--      three record fields are added to the incident record itself.
--
-- Family discipline (the ai_* stores as found firsthand): PRIMARY KEY only,
-- no FKs, no CHECKs (vocabulary lives in the routes), tenant_id nullable,
-- RLS ENABLED with zero policies (the app reads via the owner-role pool).
-- Executed + verified by read-back 2026-10-14 (shapes, RLS flags, 0 rows).

CREATE TABLE IF NOT EXISTS public.ai_disclosures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid,
  tag text NOT NULL,
  audience text NOT NULL,
  title text,
  body text,
  version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ai_disclosures ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.ai_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid,
  function text NOT NULL,
  subject_type text,
  subject_id uuid,
  model_id uuid,
  prompt_id uuid,
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  output jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_text text,
  state text NOT NULL DEFAULT 'proposed',
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ai_tasks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_incidents
  ADD COLUMN IF NOT EXISTS root_cause text,
  ADD COLUMN IF NOT EXISTS remediation text,
  ADD COLUMN IF NOT EXISTS post_mortem text;

-- Recorded configuration seeded live in the same run (disclosed in the
-- build report): 4 ai_models rows for the models the platform's code
-- actually calls (openai/gpt-4o-mini + inclusionai/ling-3.1-flash-free via
-- vercel-ai-gateway from src/app/api/pawzly/chat/route.ts; "ZAI GLM-4.6"
-- label from src/lib/zai.ts; gemini-2.5-flash from src/lib/gemini.ts) and
-- 16 ai_prompts v1 records (feature = the function key, status 'draft'):
-- real instructions for the seven desk functions of Sunny's first
-- definition, the nightly-report DEFINITION, and documented registry
-- slots for the eight conversational/knowledge functions whose runtimes
-- carry their own configuration today. Seeding statements were
-- NOT-EXISTS guarded; they are data records, reproduced in the crew's
-- run log, not re-run here.
