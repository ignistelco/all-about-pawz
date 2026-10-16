// ============================================================================
// portal-nav — admin OS header/module navigation × portal_module_permissions.
//
// Every header pill, ModuleNav icon, and breadcrumb in the admin OS is gated
// by the current user's real grants in public.portal_module_permissions
// (module_key, permission_level). module_key 'none' rows are never stored,
// so a user is allowed a module when it appears in their grant set.
//
// FAIL OPEN: when permissions can't be fetched (network/table/error) the
// layout passes allowedModules = null and everything renders — an admin is
// never locked out by a fetch error. An empty-but-successful grant set is
// real data and is applied as-is (deny). Owner (is_owner / role 'owner')
// bypasses every check.
// ============================================================================

import type { DawgNavSection } from '@/lib/types';

/** Admin OS pillars (the header pills + ModuleNav groups). */
export type AdminPillar = 'CRM' | 'ORDERS' | 'ACCOUNTING' | 'MARKETPLACE' | 'POS' | 'LEARN';

/** Canonical map: nav section id → portal_module_permissions module_key.
 *  Audited against the real route tree in src/app/(portals)/admin/. */
export const SECTION_MODULE: Record<string, string> = {
  dashboard: 'crm',
  customers: 'customers',
  pets: 'customers',
  appointments: 'appointments',
  'grooming-records': 'appointments',
  calendar: 'appointments',
  services: 'products_services',
  staff: 'staff_groomer_management',
  schedule: 'staff_groomer_management',
  orders: 'orders',
  'order-details': 'orders',
  products: 'products_services',
  categories: 'products_services',
  catalog: 'products_services',
  media: 'products_services',
  brands: 'products_services',
  filters: 'products_services',
  inventory: 'inventory',
  shipping: 'shipping',
  returns: 'orders',
  'purchase-orders': 'purchasing',
  'supplier-orders': 'purchasing',
  promotions: 'marketing',
  books: 'accounting',
  invoices: 'invoices',
  payments: 'payments',
  deposits: 'deposits',
  refunds: 'refunds_disputes',
  'gift-cards': 'gift_cards_credits',
  payroll: 'accounting',
  taxes: 'accounting',
  reports: 'reports',
  analytics: 'analytics',
  'financial-settings': 'accounting',
  'stripe-connections': 'payments',
  pos: 'payments',
  subscriptions: 'payments',
  sellers: 'sellers',
  'sellers/review-queue': 'sellers',
  listings: 'sellers',
  'catalog-review': 'sellers',
  'brand-registry': 'sellers',
  fees: 'sellers',
  'trust-safety': 'trust_safety',
  messages: 'support',
  settings: 'administration',
  policies: 'policies',
  docs: 'docs',
};

/** Module keys that gate each pillar (mirrors the permission editor's groups). */
export const PILLAR_MODULES: Record<AdminPillar, string[]> = {
  CRM: ['crm', 'customers', 'leads', 'appointments', 'communications', 'staff_groomer_management'],
  ORDERS: ['orders', 'inventory', 'products_services', 'purchasing', 'shipping', 'marketing'],
  ACCOUNTING: ['accounting', 'payments', 'invoices', 'deposits', 'refunds_disputes', 'gift_cards_credits', 'reports', 'analytics'],
  MARKETPLACE: ['sellers', 'trust_safety'],
  POS: ['payments'],
  // LEARN leaves the admin OS for /learn (separate surface, own auth) —
  // always rendered, like before.
  LEARN: [],
};

export function sectionAllowed(
  section: string,
  allowedModules: string[] | null,
  isOwner: boolean,
): boolean {
  if (isOwner || allowedModules === null) return true; // fail open
  const moduleKey = SECTION_MODULE[section];
  if (!moduleKey) return true; // unmapped sections fail open, never hide
  return allowedModules.includes(moduleKey);
}

export function pillarAllowed(
  pillar: AdminPillar,
  allowedModules: string[] | null,
  isOwner: boolean,
): boolean {
  if (isOwner || allowedModules === null) return true; // fail open
  if (pillar === 'LEARN') return true;
  return (PILLAR_MODULES[pillar] || []).some((k) => allowedModules.includes(k));
}

/** The section ids the current user may see, or null when everything may
 *  show (owner, or permissions unfetched — fail open). Passed to ModuleNav
 *  as `allowedSections`. */
export function allowedSectionIds(
  allowedModules: string[] | null,
  isOwner: boolean,
): string[] | null {
  if (isOwner || allowedModules === null) return null;
  return Object.keys(SECTION_MODULE).filter((s) =>
    allowedModules.includes(SECTION_MODULE[s]),
  );
}

export type { DawgNavSection };
