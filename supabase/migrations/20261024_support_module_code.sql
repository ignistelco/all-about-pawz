-- 20261024_support_module_code.sql
-- The Support Desk is a first-class admin module (Sunny, 2026-10-13):
-- its API gates on its own 'support' module code in
-- platform_module_permissions, like every other module. Widens the
-- module_code CHECK from the 25 codes of
-- 20261024_platform_module_permission_codes.sql to 26 with 'support'.

ALTER TABLE public.platform_module_permissions
  DROP CONSTRAINT IF EXISTS platform_module_permissions_module_code_check;

ALTER TABLE public.platform_module_permissions
  ADD CONSTRAINT platform_module_permissions_module_code_check
  CHECK (module_code = ANY (ARRAY[
    'accounting','administration','analytics','appointments','cms',
    'communications','customers','deposits','docs','gift_cards_credits',
    'inventory','invoices','lms','marketing','orders','payments',
    'policies','products_services','purchasing','refunds_disputes',
    'reports','sellers','shipping','staff_groomer_management','support',
    'trust_safety'
  ]));
