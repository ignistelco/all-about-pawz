-- B.6.2 (SA-97): platform_module_permissions.module_code CHECK allowed only
-- 14 codes, but the app gates admin API routes on 25 module codes
-- (src/lib/admin/modules.ts ModuleCode union) and the permissions editor
-- (src/app/api/admin/permissions) offers 24. Grants for the other 11 codes
-- (accounting, analytics, cms, docs, lms, marketing, orders, policies,
-- sellers, shipping, trust_safety) died on the CHECK with a raw 23514 —
-- a non-owner employee could never be granted them. Widen the CHECK to the
-- full gated set so every module is assignable, per the standing rule that
-- permissions are updated as modules are executed.
ALTER TABLE public.platform_module_permissions
  DROP CONSTRAINT platform_module_permissions_module_code_check;

ALTER TABLE public.platform_module_permissions
  ADD CONSTRAINT platform_module_permissions_module_code_check
  CHECK (module_code = ANY (ARRAY[
    'accounting', 'administration', 'analytics', 'appointments', 'cms',
    'communications', 'customers', 'deposits', 'docs', 'gift_cards_credits',
    'inventory', 'invoices', 'lms', 'marketing', 'orders', 'payments',
    'policies', 'products_services', 'purchasing', 'refunds_disputes',
    'reports', 'sellers', 'shipping', 'staff_groomer_management',
    'trust_safety'
  ]));
