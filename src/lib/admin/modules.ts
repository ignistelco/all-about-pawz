import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { requireAdminApi } from "@/lib/admin/gate"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { getCurrentUser } from "@/lib/auth/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { isModuleDeniedForTenant } from "@/lib/franchise-access"

// Module permissions (M3): the owner assigns these per employee in
// Admin → Staff, and the surviving store is portal_module_permissions
// (migration 20261187 — the platform_module_permissions name is now a
// compatibility VIEW over it). Admins always pass. An employee passes
// when their portal identity carries a grant at or above the required
// level. "owner" staff records are treated as full access. Decision
// logic and denial shape are UNCHANGED from the platform-store version:
// this file only changes which store the grant is read from.
export type ModuleCode =
  | "customers" | "appointments" | "communications" | "payments" | "invoices" | "deposits"
  | "refunds_disputes" | "gift_cards_credits" | "inventory" | "products_services" | "purchasing"
  | "orders" | "sellers" | "trust_safety" | "shipping"
  | "marketing" | "analytics" | "cms" | "lms"
  // "accounting" gates the banking / journal / estimates / taxes API routes
  // (27 call sites) — it was missing from the union, so every one of those
  // routes failed type-check; the call sites' intent is unambiguous.
  | "accounting"
  | "reports" | "staff_groomer_management" | "administration" | "policies" | "docs"
  // "support" gates the Support Desk (ticket queue for every user type) —
  // added by migration 20261024_support_module_code.sql.
  | "support"
  // "ai_ops" gates AI Ops (Master Tree B.11: models, prompts, evals,
  // incidents, cost) — added by migration 20261031_ai_ops_module_code.sql.
  | "ai_ops"
  // "telemed" gates the Telemedicine credentialing desk (Telemedicine
  // Portal tree §1.3/§1.4) — the DB CHECK already carries 'telemed' and
  // 'vet' (29 codes, migration 20261040 on the telemed foundation work);
  // the union lagged the database.
  | "telemed"
  // "subscriptions" gates the platform subscription offers seat (My
  // Subscriptions, Sunny 2026-10-14) — added by migration
  // 20261070_platform_subscriptions.sql.
  | "subscriptions"
  // "social" gates the seller social publishing module (accounts, composer,
  // calendar, admin platform keys + oversight) — added by migration
  // 20261128_social_module_code.sql; tables in 20261127_social_module.sql.
  | "social"

/** Runtime list of every grantable module code — must stay in lockstep with
 * the ModuleCode union above. (M3: the old platform_module_permissions
 * module_code CHECK no longer constrains writes — portal_module_permissions
 * carries no code CHECK — but this list is still the grantable set the
 * admin UI offers, so a code outside it is never assigned.) */
export const MODULE_CODES: ModuleCode[] = [
  "accounting", "administration", "ai_ops", "analytics", "appointments", "cms",
  "communications", "customers", "deposits", "docs", "gift_cards_credits",
  "inventory", "invoices", "lms", "marketing", "orders", "payments",
  "policies", "products_services", "purchasing", "refunds_disputes",
  "reports", "sellers", "shipping", "social", "staff_groomer_management", "subscriptions", "support",
  "telemed", "trust_safety",
]
export type AccessLevel = "read" | "write" | "full"

const RANK: Record<string, number> = { none: 0, read: 1, write: 2, full: 3 }

export async function requireModuleApi(module: ModuleCode, level: AccessLevel): Promise<NextResponse | null> {
  const admin = await requireAdminApi()
  if (!admin) return null

  try {
    const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
    let email = payload?.email?.toLowerCase()
    if (!email) email = (await getCurrentUser())?.email?.toLowerCase()
    if (email) {
      const masterTenantId = TENANT_ID()
      const granted = await withPg(async (c) => {
        // M3: grants live in portal_module_permissions, keyed by the
        // staff member's portal identity (module_key, permission_level
        // 'all' == platform 'full'). The staff row is still resolved by
        // email exactly as before; only the grant join changes.
        const { rows } = await c.query(
          `SELECT s.role, s.tenant_id::text AS tenant_id,
                  (SELECT p.permission_level FROM public.portal_module_permissions p
                     JOIN public.portal_users pu
                       ON pu.id = p.portal_user_id AND pu.tenant_id = s.tenant_id
                    WHERE pu.user_id = s.user_id AND p.module_key = $2
                    ORDER BY pu.is_active DESC LIMIT 1) AS access_level
             FROM public.crm_staff s
            WHERE lower(s.email) = $1 AND s.is_active
            ORDER BY (s.tenant_id = $3) DESC
            LIMIT 1`,
          [email, module, masterTenantId],
        )
        const r = rows[0]
        if (!r) return false
        // Franchise deny guard: master-only modules (Marketplace, Trust &
        // Safety, AI Ops, policies) are denied to every child-tenant
        // staff record — including a child tenant's "owner" — regardless
        // of any module grant. Master-tenant records are unaffected.
        if (isModuleDeniedForTenant(module, r.tenant_id, masterTenantId)) return false
        if (r.role === "owner") return true
        const level = r.access_level === "all" ? "full" : (r.access_level as string | null)
        return (RANK[level || "none"] ?? 0) >= (RANK[level as string] as number)
      })
      if (granted) return null
    }
  } catch {
    // fall through to the admin denial
  }
  return admin
}
