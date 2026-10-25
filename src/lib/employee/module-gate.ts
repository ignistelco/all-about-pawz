import type { Client } from "pg";

// ============================================================================
// Employee module gate — the employee-side mirror of requireModuleApi
// (src/lib/admin/modules.ts), over the SAME grant store the admin grant
// flow writes (M3: portal_module_permissions, assigned per staff member
// in Admin → Staff, read here through the staff member's portal
// identity).
//
// requireModuleApi itself is never reused here: it first requires an
// ADMIN session (requireAdminApi), and employees do not hold one — they
// never enter through admin doors. This helper applies the identical
// semantics on the employee side instead:
//
//   - identity: the caller's crm_staff row IN THE RESOLVED TENANT
//     (session-authoritative user id, the B.7 staff resolution every
//     /api/employee route uses);
//   - entitlement: a grant row for that staff member with
//     access_level <> 'none' ('none' rows are not grants);
//   - levels rank none < read < write < full, exactly as requireModuleApi
//     ranks them; an 'owner' staff record is full access, as there.
//
// The grant lookup is keyed on staff_id (never tenant-filtered), matching
// both requireModuleApi's join and GET /api/employee/modules — the staff
// row above is already tenant-predicated, so the grant can only belong to
// a member of this tenant.
// ============================================================================

export type EmployeeAccessLevel = "none" | "read" | "write" | "full";

const RANK: Record<string, number> = { none: 0, read: 1, write: 2, full: 3 };

export function accessRank(level: string | null | undefined): number {
  return RANK[level ?? "none"] ?? 0;
}

export function levelAtLeast(
  level: EmployeeAccessLevel,
  required: Exclude<EmployeeAccessLevel, "none">,
): boolean {
  return accessRank(level) >= accessRank(required);
}

export interface EmployeeModuleGate {
  staffId: string;
  role: string | null;
  /** Effective level for the module: the grant's level, or 'full' for an
   * 'owner' staff record (requireModuleApi parity). */
  level: EmployeeAccessLevel;
}

/**
 * Resolve the caller's effective level for one module. Returns null when
 * the caller holds no crm_staff row in this tenant (not staff here — no
 * entitlement of any kind); otherwise the gate, with level 'none' when no
 * grant row exists.
 */
export async function resolveEmployeeModule(
  client: Client,
  tenant: string,
  userId: string,
  moduleCode: string,
): Promise<EmployeeModuleGate | null> {
  // M3: portal_module_permissions via the staff member's portal
  // identity ('all' == 'full'); a staff member with no portal row
  // holds no grant here, exactly as the old 0-row store behaved.
  const r = await client.query(
    `SELECT s.id::text AS id, s.role,
            (SELECT p.permission_level FROM public.portal_module_permissions p
               JOIN public.portal_users pu
                 ON pu.id = p.portal_user_id AND pu.tenant_id = s.tenant_id
              WHERE pu.user_id = s.user_id AND p.module_key = $3
              ORDER BY pu.is_active DESC LIMIT 1) AS access_level
       FROM public.crm_staff s
      WHERE s.tenant_id = $1 AND s.user_id = $2::uuid
      LIMIT 1`,
    [tenant, userId, moduleCode],
  );
  const row = r.rows[0];
  if (!row) return null;
  const rawLevel = row.access_level === "all" ? "full" : row.access_level;
  const level: EmployeeAccessLevel =
    row.role === "owner"
      ? "full"
      : ((rawLevel as EmployeeAccessLevel | null) ?? "none");
  return { staffId: String(row.id), role: row.role ?? null, level };
}
