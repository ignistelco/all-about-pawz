-- 20261040_telemed_module_codes.sql
-- Telemedicine foundation (Master Tree B.12 Veterinary/Clinical + B.13
-- Telemedicine Center): the two sections gate on their own module codes —
-- B.12's shared contract is "vet:access", B.13's is "telemed:access" —
-- in platform_module_permissions, like every other module. Widens the
-- module_code CHECK from the 27 codes of 20261031_ai_ops_module_code.sql
-- to 29 with 'vet' and 'telemed'.
-- No tables are created here; the telemed schema lands in 20261041.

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
    'telemed','trust_safety','vet'
  ]));
