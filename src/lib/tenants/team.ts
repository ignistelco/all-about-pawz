import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared"
import {
  ensureAuthUser,
  upsertPortalUser,
  issueIdentityGrant,
} from "@/app/api/admin/onboarding/_provision"
import { LEASHED_BUSINESS_MODULES } from "@/lib/tenants/provision"

// ============================================================================
// Leashed tenant team provisioning (design step 5: "employees are
// portal_users + tenant_memberships"). The only pre-existing invite paths
// were (a) global-admin staff creation in /api/admin/system/actions —
// which scopes to the CALLER's tenant and cannot be driven by a tenant
// owner for their own tenant, and (b) the store-scoped seller team
// (seller_users), which is not a tenant membership. This service is the
// tenant-owner path: an owner/admin OF THE TENANT invites an employee →
// auth invite (find-or-create) → portal_users (employee portal) →
// identity grant (employee scope) → tenant_memberships (employee) →
// portal_module_permissions scoped to the tenant → crm_staff row WITH
// user_id, so the employee lands in the employee portal scoped to that
// tenant and nowhere else. Idempotent on (tenant_id, email): re-inviting
// completes gaps and never duplicates.
// ============================================================================

/**
 * Default grant for a front-of-house employee: the working set inside the
 * business module set (booking, customers, comms, orders, stock, catalog).
 * Owners may pass an explicit subset of LEASHED_BUSINESS_MODULES when
 * inviting; nothing outside the business set can ever be granted here —
 * master-only modules and lms are refused by name.
 */
export const LEASHED_EMPLOYEE_DEFAULT_MODULES = [
  "crm", "customers", "appointments", "communications",
  "orders", "inventory", "products_services", "shipping",
] as const

export type TenantTeamResult =
  | {
      ok: true
      tenantId: string
      portalUserId: string
      userId: string
      email: string
      role: "employee" | "manager"
      moduleGrants: number
      modules: string[]
      alreadyMember: boolean
    }
  | { ok: false; code: "FORBIDDEN" | "INVALID_INPUT" | "INVALID_MODULE" | "DB_UNAVAILABLE"; error: string }

async function tableExists(client: any, table: string): Promise<boolean> {
  const r = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
    [table],
  )
  return (r.rowCount ?? r.rows.length) > 0
}

export async function inviteTenantEmployee(input: {
  tenantId: string
  inviterAuthUserId: string
  inviterIsPlatformAdmin: boolean
  name: string
  email: string
  phone?: string | null
  role?: "employee" | "manager"
  modules?: string[]
}): Promise<TenantTeamResult> {
  const tenantId = (input.tenantId || "").trim()
  const email = (input.email || "").trim().toLowerCase()
  const name = (input.name || "").trim()
  const role = input.role === "manager" ? "manager" : "employee"
  if (!tenantId || !email.includes("@") || !name) {
    return { ok: false, code: "INVALID_INPUT", error: "tenantId, employee name, and a valid email are required." }
  }
  if (tenantId === MASTER_TENANT_ID) {
    return { ok: false, code: "INVALID_INPUT", error: "The master tenant's staff are managed by platform admin, not the tenant team surface." }
  }
  const modules = (input.modules && input.modules.length ? input.modules : [...LEASHED_EMPLOYEE_DEFAULT_MODULES])
    .map((m) => m.trim())
    .filter(Boolean)
  const businessSet = new Set<string>(LEASHED_BUSINESS_MODULES as unknown as string[])
  const bad = modules.filter((m) => !businessSet.has(m))
  if (bad.length) {
    return {
      ok: false, code: "INVALID_MODULE",
      error: `Modules outside the Leashed business set cannot be granted to tenant staff: ${bad.join(", ")}.`,
    }
  }

  // The invite happens outside the transaction (Supabase admin API), the
  // same ordering discipline as activation provisioning.
  const auth = await ensureAuthUser(email, name)

  const out = await withPg(async (client) => {
    // Authority: the inviter must BE of this tenant — an owner/admin
    // portal_users row in it — unless they are a platform admin acting
    // in support of the tenant.
    if (!input.inviterIsPlatformAdmin) {
      const inv = await client.query(
        `SELECT role_type, is_owner FROM public.portal_users
          WHERE tenant_id=$1::uuid AND user_id=$2::uuid AND is_active = true LIMIT 1`,
        [tenantId, input.inviterAuthUserId],
      )
      const row = inv.rows[0]
      const isOwnerOrAdmin = !!row && (row.is_owner === true || String(row.role_type || "").includes("admin") || String(row.role_type || "").includes("owner"))
      if (!isOwnerOrAdmin) return { forbidden: true as const }
    }

    const already = await client.query(
      `SELECT 1 FROM public.tenant_memberships WHERE tenant_id=$1::uuid AND user_id=$2::uuid LIMIT 1`,
      [tenantId, auth.userId],
    )
    const alreadyMember = (already.rowCount ?? 0) > 0

    const portalUserId = await upsertPortalUser(client, {
      tenantId, userId: auth.userId,
      // The engine's vocabulary for a tenant employee (grantShapeFor's
      // franchise_employee leg): role groomer_partner, employee portal.
      roleType: "groomer_partner", portal: "employee",
      displayName: name, email, phone: input.phone || null, isOwner: false,
      actor: `tenant-team:${input.inviterAuthUserId}`,
    })
    await issueIdentityGrant(client, {
      userId: auth.userId, tenantId, displayName: name,
      scope: "employee", role: "groomer", membershipRole: "franchise_employee",
    })

    if (await tableExists(client, "tenant_memberships")) {
      // tenant_memberships.role CHECK vocabulary is
      // owner|admin|manager|staff|viewer|groomer|front_desk — there is
      // no 'employee' value, and passing the invite role straight
      // through violated the CHECK and killed every employee invite
      // AFTER the portal user + identity grant had already landed
      // (the platform convention, per admin/users, is 'staff' for the
      // generic worker). The employee's functional identity lives in
      // the grant (scope 'employee' / franchise_employee) and the
      // crm_staff row, which keep the invite role verbatim.
      const membershipRole = role === "manager" ? "manager" : "staff"
      await client.query(
        `INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, active, status, mfa_enabled, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, true, 'active', false, now(), now())
         ON CONFLICT (tenant_id, user_id)
         DO UPDATE SET active=true, status='active', updated_at=now()`,
        [tenantId, auth.userId, membershipRole],
      )
    }

    let moduleGrants = 0
    if (await tableExists(client, "portal_module_permissions")) {
      for (const code of modules) {
        const ins = await client.query(
          `INSERT INTO public.portal_module_permissions (tenant_id, portal_user_id, module_key, permission_level)
           SELECT $1::uuid, $2::uuid, $3, 'all'
            WHERE NOT EXISTS (
              SELECT 1 FROM public.portal_module_permissions
               WHERE tenant_id=$1::uuid AND portal_user_id=$2::uuid AND module_key=$3
            )`,
          [tenantId, portalUserId, code],
        )
        moduleGrants += ins.rowCount || 0
      }
    }

    if (await tableExists(client, "crm_staff")) {
      const existing = await client.query(
        `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id=$1::uuid AND user_id=$2::uuid LIMIT 1`,
        [tenantId, auth.userId],
      )
      if (!existing.rows[0]) {
        const parts = name.split(/\s+/).filter(Boolean)
        await client.query(
          `INSERT INTO public.crm_staff (id, tenant_id, user_id, display_name, first_name, last_name, email, phone, role, is_groomer, is_active)
           VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, false, true)`,
          [tenantId, auth.userId, name, parts[0] || name, parts.slice(1).join(" ") || null, email, input.phone || null, role],
        )
      }
    }

    return { portalUserId, moduleGrants, alreadyMember }
  })

  if (!out) return { ok: false, code: "DB_UNAVAILABLE", error: "Database unavailable during employee provisioning." }
  if ("forbidden" in out) {
    return { ok: false, code: "FORBIDDEN", error: "Only the tenant's owner or an admin of this tenant can invite employees." }
  }
  return {
    ok: true, tenantId, portalUserId: out.portalUserId, userId: auth.userId,
    email, role, moduleGrants: out.moduleGrants, modules, alreadyMember: out.alreadyMember,
  }
}

/** Team roster for one tenant (owner/admin read), tenant-scoped only. */
export async function listTenantTeam(tenantId: string, inviterAuthUserId: string, inviterIsPlatformAdmin: boolean) {
  const rows = await withPg(async (client) => {
    if (!inviterIsPlatformAdmin) {
      const inv = await client.query(
        `SELECT 1 FROM public.portal_users WHERE tenant_id=$1::uuid AND user_id=$2::uuid AND is_active = true LIMIT 1`,
        [tenantId, inviterAuthUserId],
      )
      if (!(inv.rowCount ?? 0)) return null
    }
    const r = await client.query(
      `SELECT pu.id::text AS portal_user_id, pu.user_id::text AS user_id, pu.display_name,
              pu.email, pu.role_type, pu.portal, pu.is_owner,
              CASE WHEN pu.is_active THEN 'active' ELSE 'inactive' END AS status,
              tm.role AS membership_role, tm.active AS membership_active
         FROM public.portal_users pu
         LEFT JOIN public.tenant_memberships tm
           ON tm.tenant_id = pu.tenant_id AND tm.user_id = pu.user_id
        WHERE pu.tenant_id = $1::uuid
        ORDER BY pu.is_owner DESC, pu.display_name ASC NULLS LAST`,
      [tenantId],
    )
    return r.rows
  })
  return rows ?? null
}
