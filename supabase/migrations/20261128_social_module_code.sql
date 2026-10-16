-- 20261128_social_module_code.sql
-- Social publishing (seller social module) is a first-class module: its API
-- gates on its own 'social' module code in platform_module_permissions, like
-- every other module. Widens the module_code CHECK from the current 31
-- codes to 32 with 'social'.
-- The module's tables (social_* from 20261127_social_module.sql) already
-- exist live — applied via Management API 2026-10-16 and verified by
-- catalog recount; this migration only adds the permission code.
-- Applied live via Management API 2026-10-16 (record file).

ALTER TABLE public.platform_module_permissions
  DROP CONSTRAINT IF EXISTS platform_module_permissions_module_code_check;

ALTER TABLE public.platform_module_permissions
  ADD CONSTRAINT platform_module_permissions_module_code_check
  CHECK (module_code = ANY (ARRAY[
    'accounting','administration','ai_ops','analytics','appointments','cms',
    'communications','customers','deposits','docs','gift_cards_credits',
    'inventory','invoices','lms','marketing','orders','payments',
    'policies','products_services','purchasing','refunds_disputes',
    'reports','sellers','shipping','social','staff_groomer_management',
    'subscriptions','support','telemed','trust_safety','vet'
  ]));
