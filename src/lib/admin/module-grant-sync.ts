import type { Client } from "pg";

// ============================================================================
// Module grant sync — Settings → Users (franchise model) ⇄ the employee
// module gate.
//
// Two grant stores exist by design history:
//   · portal_module_permissions — the franchise-model store the
//     Settings → Users editor writes (portal_user_id, permission_level
//     none/read/write/all).
//   · platform_module_permissions — THE store the employee shell and
//     requireModuleApi actually enforce (crm_staff.staff_id, module_code,
//     access_level none/read/write/full). Census finding (employee.md §1):
//     this store stood at 0 rows because no admin flow ever wrote it —
//     assignments made in Settings → Users never reached the employee
//     portal's gate.
//
// This lib is the bridge: whenever Settings → Users saves module
// permissions for a portal user who is linked to a crm_staff record
// (same tenant, same auth user), the same grants are mirrored into
// platform_module_permissions for that staff member, so the employee
// shell renders exactly the modules the admin assigned.
//
// Model rules (owner's, standing):
//   · Additive grants, default-deny: no row = no access; a portal level of
//     'none' deletes the platform row (absence is the deny).
//   · Level mapping: portal 'all' == platform 'full'; read/write pass
//     through unchanged.
//   · Only codes that exist in BOTH catalogs sync. Portal-only concepts
//     (crm, leads, telemedicine, prescriptions, pharmacy_queue) are not
//     platform module codes (the platform CHECK constraint rejects them);
//     platform-only codes (ai_ops, cms, lms, subscriptions, support,
//     telemed) are assigned from Admin → Staff (/api/admin/permissions)
//     and are never touched here.
//   · Franchise guardrail: a franchise tenant's staff can NEVER hold
//     Marketplace (sellers), Trust Center (trust_safety), AI Ops,
//     policy management (policies), Administration, or cross-franchise
//     reporting — for a franchise tenant those codes are skipped even
//     if a caller submits them.
// ============================================================================

/** Portal codes that are also platform module codes (lib/admin/modules.ts). */
export const SYNCABLE_MODULE_CODES = [
  "accounting",
  "administration",
  "analytics",
  "appointments",
  "communications",
  "customers",
  "deposits",
  "docs",
  "gift_cards_credits",
  "inventory",
  "invoices",
  "marketing",
  "orders",
  "payments",
  "policies",
  "products_services",
  "purchasing",
  "refunds_disputes",
  "reports",
  "sellers",
  "shipping",
  "staff_groomer_management",
  "trust_safety",
] as const;

/** Master-tenant-only modules — never grantable to franchise-tenant staff.
 * Exactly the owner's named classes: Marketplace, Trust Center, AI Ops,
 * policy management. (Cross-franchise REPORTING stays master-side because
 * report data is tenant-scoped by construction — a franchise analytics/
 * reports grant reaches only the franchise's own tenant, which the model
 * allows; administration is internal-scoped in the portal catalog itself,
 * so franchise roles never submit it.) */
export const MASTER_ONLY_MODULE_CODES = new Set<string>([
  "sellers", // Marketplace / seller management
  "trust_safety", // Trust Center
  "ai_ops", // AI Ops (platform-only code; listed for completeness)
  "policies", // policy management
]);

export function portalLevelToPlatform(level: string | null | undefined): string {
  switch ((level || "none").toLowerCase()) {
    case "all":
    case "full":
      return "full";
    case "write":
      return "write";
    case "read":
      return "read";
    default:
      return "none";
  }
}

export function platformLevelToPortal(level: string | null | undefined): string {
  switch ((level || "none").toLowerCase()) {
    case "full":
    case "all":
      return "all";
    case "write":
      return "write";
    case "read":
      return "read";
    default:
      return "none";
  }
}

export interface StaffGrantSyncResult {
  /** False when the portal user has no crm_staff row in this tenant —
   * the portal grants still saved; there is simply no employee-shell
   * identity to mirror onto (reported to the admin UI verbatim). */
  staffLinked: boolean;
  staffId: string | null;
  /** Platform rows upserted (level <> none). */
  granted: number;
  /** Platform rows deleted (level none / revoked). */
  revoked: number;
  /** Codes skipped by the franchise guardrail. */
  guardrailSkipped: string[];
}

/**
 * Mirror a Settings → Users module-permission save onto
 * platform_module_permissions for the save target's crm_staff record.
 *
 * `scopedCodes` is the set of portal-catalog codes the editor could set
 * for this role (the route's role-scope filter) — only those codes are
 * reconciled; everything else in the platform store is left untouched.
 */
export async function syncPortalGrantsToStaff(
  client: Client,
  args: {
    tenantId: string;
    tenantType: string | null;
    userId: string | null;
    modulePermissions: Record<string, string>;
    scopedCodes: string[];
  },
): Promise<StaffGrantSyncResult> {
  const out: StaffGrantSyncResult = {
    staffLinked: false,
    staffId: null,
    granted: 0,
    revoked: 0,
    guardrailSkipped: [],
  };
  if (!args.userId) return out;

  const staff = await client.query(
    `SELECT id::text AS id FROM public.crm_staff
      WHERE tenant_id = $1::uuid AND user_id = $2::uuid
      ORDER BY is_active DESC
      LIMIT 1`,
    [args.tenantId, args.userId],
  );
  const staffId = staff.rows[0]?.id as string | undefined;
  if (!staffId) return out;
  out.staffLinked = true;
  out.staffId = staffId;

  const isFranchise = (args.tenantType || "").toLowerCase() === "franchise";
  const syncable = new Set<string>(SYNCABLE_MODULE_CODES as readonly string[]);

  for (const code of args.scopedCodes) {
    if (!syncable.has(code)) continue;
    if (isFranchise && MASTER_ONLY_MODULE_CODES.has(code)) {
      out.guardrailSkipped.push(code);
      continue;
    }
    const level = portalLevelToPlatform(args.modulePermissions[code]);
    if (level === "none") {
      const del = await client.query(
        `DELETE FROM public.platform_module_permissions
          WHERE staff_id = $1::uuid AND module_code = $2`,
        [staffId, code],
      );
      out.revoked += del.rowCount || 0;
    } else {
      await client.query(
        `INSERT INTO public.platform_module_permissions (tenant_id, staff_id, module_code, access_level)
         VALUES ($1::uuid, $2::uuid, $3, $4)
         ON CONFLICT (staff_id, module_code)
         DO UPDATE SET access_level = EXCLUDED.access_level`,
        [args.tenantId, staffId, code, level],
      );
      out.granted += 1;
    }
  }
  return out;
}

/**
 * Read a staff member's platform grants back in portal vocabulary, for
 * the Settings → Users detail view: what the employee shell will
 * actually enforce for this person.
 */
export async function platformGrantsForStaff(
  client: Client,
  tenantId: string,
  userId: string | null,
): Promise<{ staffId: string; grants: Record<string, string> } | null> {
  if (!userId) return null;
  const r = await client.query(
    `SELECT s.id::text AS staff_id, p.module_code, p.access_level
       FROM public.crm_staff s
       LEFT JOIN public.platform_module_permissions p ON p.staff_id = s.id
      WHERE s.tenant_id = $1::uuid AND s.user_id = $2::uuid
      ORDER BY s.is_active DESC`,
    [tenantId, userId],
  );
  if (!r.rows.length) return null;
  const grants: Record<string, string> = {};
  for (const row of r.rows) {
    if (row.module_code) grants[row.module_code] = platformLevelToPortal(row.access_level);
  }
  return { staffId: String(r.rows[0].staff_id), grants };
}
