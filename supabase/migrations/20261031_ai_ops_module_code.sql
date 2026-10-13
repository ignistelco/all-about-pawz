-- 20261031_ai_ops_module_code.sql
-- AI Ops (Master Tree B.11) is a first-class admin module: its API gates on
-- its own 'ai_ops' module code in platform_module_permissions, like every
-- other module. Widens the module_code CHECK from the 26 codes of
-- 20261024_support_module_code.sql to 27 with 'ai_ops'.
-- The B.11 tables themselves (ai_models, ai_prompts, ai_evals, ai_incidents,
-- ai_invocations) already exist live — verified 2026-10-13 via
-- information_schema; this migration only adds the permission code.

ALTER TABLE public.platform_module_permissions
  DROP CONSTRAINT IF EXISTS platform_module_permissions_module_code_check;

ALTER TABLE public.platform_module_permissions
  ADD CONSTRAINT platform_module_permissions_module_code_check
  CHECK (module_code = ANY (ARRAY[
    'accounting','administration','ai_ops','analytics','appointments','cms',
    'communications','customers','deposits','docs','gift_cards_credits',
    'inventory','invoices','lms','marketing','orders','payments',
    'policies','products_services','purchasing','refunds_disputes',
    'reports','sellers','shipping','staff_groomer_management','support',
    'trust_safety'
  ]));
