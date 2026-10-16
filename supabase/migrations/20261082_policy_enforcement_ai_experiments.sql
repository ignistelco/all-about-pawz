-- 20261082 — Admin NOT-DONE leaves: H2 Policy Enforcement, J2 A/B tests,
-- J6 AI agent registry + MCP connections.
-- Applied via Management API (mgmt-sql.py); this file is the record + DDL.
-- No DROP TABLE. Vocabularies enforced in routes (family idiom: PK only).

-- H2: rule expressions + severity mapping on seller_policies
ALTER TABLE public.seller_policies
  ADD COLUMN IF NOT EXISTS enforcement_rules jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'medium';

-- H2: staged enforcement records per seller+policy
CREATE TABLE IF NOT EXISTS public.seller_policy_enforcement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  policy_id uuid NOT NULL,
  stage text NOT NULL DEFAULT 'notice',
  severity text NOT NULL DEFAULT 'medium',
  rule_index integer,
  rule_matched jsonb NOT NULL DEFAULT '{}'::jsonb,
  action text NOT NULL DEFAULT 'notice',
  remediation_steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  remediation_deadline timestamptz,
  remediation_completed_at timestamptz,
  remediation_completed_by uuid,
  status text NOT NULL DEFAULT 'open',
  violation_id uuid,
  evaluated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS spe_tenant_seller_idx ON public.seller_policy_enforcement (tenant_id, seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS spe_tenant_policy_idx ON public.seller_policy_enforcement (tenant_id, policy_id);
ALTER TABLE public.seller_policy_enforcement ENABLE ROW LEVEL SECURITY;

-- J2: A/B tests over ai_prompts + invocation tagging
CREATE TABLE IF NOT EXISTS public.ai_ab_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  feature text,
  control_prompt_id uuid NOT NULL,
  variant_prompt_id uuid NOT NULL,
  traffic_split integer NOT NULL DEFAULT 50,
  status text NOT NULL DEFAULT 'draft',
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_ab_tests_tenant_feature_idx ON public.ai_ab_tests (tenant_id, feature, status);
ALTER TABLE public.ai_ab_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_invocations
  ADD COLUMN IF NOT EXISTS ab_test_id uuid,
  ADD COLUMN IF NOT EXISTS ab_variant text;

-- J6: AI agent registry (seeded rows are platform records, tenant_id NULL)
CREATE TABLE IF NOT EXISTS public.ai_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid,
  name text NOT NULL,
  purpose text,
  model text,
  prompt_id uuid,
  code_path text,
  owner text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ai_agents ENABLE ROW LEVEL SECURITY;
INSERT INTO public.ai_agents (tenant_id, name, purpose, model, code_path, owner, status)
SELECT NULL, v.name, v.purpose, v.model, v.code_path, 'platform', 'active' FROM (VALUES
  ('pawzsly_chat','Pawzsly conversational assistant across Shop/Book/Learn/Manage contexts; real catalog product picks on open','vercel-ai-gateway (see route)','src/app/api/pawzly/chat/route.ts'),
  ('pawzsly_tele_triage','Tele-triage conversation: urgency proposal and handoff routing (never diagnoses)','vercel-ai-gateway (see route)','src/lib/telemedicine/triage-engine.ts'),
  ('review_moderation','Deterministic AI review-moderation proposals over pending product reviews; a human decides','deterministic (no model call)','src/lib/ai-ops/review-moderation.ts'),
  ('analytics_nl_sql','NL-to-SQL translator for the governed admin analytics explorer; drafts SELECT only, never executes','lib/ai router (ZAI default, Gemini when configured)','src/app/api/admin/analytics/explorer/route.ts'),
  ('ai_operator_fraud_scan','AI Ops operator scanner: fraud/SLA/DMCA/opt-out/review-burst detections over recorded facts, human-applied responses','deterministic evaluation + lib/ai seam','src/lib/ai-ops/operator.ts'),
  ('classroom_router','Shared classroom AI (professor / day / course-architect call sites)','lib/ai router (ZAI GLM / Gemini)','src/lib/ai.ts')
) AS v(name,purpose,model,code_path)
WHERE NOT EXISTS (SELECT 1 FROM public.ai_agents a WHERE a.tenant_id IS NULL AND a.name = v.name);

-- J6: MCP connections registry. auth_ref_name is the NAME of a credential
-- reference only — secret values are never stored here.
CREATE TABLE IF NOT EXISTS public.ai_mcp_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  endpoint text NOT NULL,
  transport text NOT NULL DEFAULT 'streamable_http',
  auth_ref_name text,
  status text NOT NULL DEFAULT 'unknown',
  last_checked_at timestamptz,
  last_error text,
  last_latency_ms integer,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ai_mcp_connections ENABLE ROW LEVEL SECURITY;
