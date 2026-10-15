// ---------------------------------------------------------------------------
// impersonation.ts — K1 · Impersonation: the governed session record.
//
// STORE: public.admin_impersonation_sessions (migration 20261064, created
// live 2026-10-14 — the tree designs K1 and no impersonation record existed
// anywhere in schema or code). A session record carries: who (admin email /
// auth id / staff id, resolved server-side), whom (target type + id +
// label snapshot + the target's own auth user id where the target's table
// carries one), a REQUIRED reason (the store refuses a blank one by CHECK),
// start/end stamps, and status. Every start and end is also appended to
// crm_audit_log by the route (the K4-readable admin trail).
//
// THE SESSION LEG — named exactly, never faked: starting a record does NOT
// mint a portal session for the target. src/lib/pawz-auth's SessionPayload
// ({sub, email, name, role, scope, membershipRole, exp}) carries NO
// impersonation claim, and sessionFromPayload maps only those fields — a
// token minted today for a target would be indistinguishable from the
// target's own session, so every act taken inside it would attribute to
// the target, not the admin. On a compliance-architected platform that is
// precisely what impersonation must never do. The missing leg, in order:
//   1. SessionPayload gains impersonation claims (impersonatedBy +
//      impersonation session id) and signSession/sessionFromPayload carry
//      them through;
//   2. the portal shells render a persistent "impersonating" banner bound
//      to the record, and session end invalidates the minted token;
//   3. only then does "start" mint the marked token.
// Until that leg lands, K1 is the full record + oversight layer: who
// impersonated whom, why, and for how long is governed and readable, and
// no unmarked takeover exists anywhere.
//
// TARGET IDENTITY (firsthand): sellers carry NO user_id column — a
// seller's portal identity resolves by email at sign-in, so seller records
// store target_auth_user_id NULL and the target's email rides the label.
// crm_staff.user_id is NULL on most rows (the staff-linkage gap) — stored
// when present, NULL when the record itself carries none. customers carry
// "userId"; veterinarians carry user_id.
// ---------------------------------------------------------------------------

export const IMPERSONATION_TARGET_TYPES = ["seller", "customer", "employee", "groomer", "vet"] as const
export type ImpersonationTargetType = (typeof IMPERSONATION_TARGET_TYPES)[number]

interface PgClientLike {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>
}

export interface ImpersonationTarget {
  id: string
  label: string
  authUserId: string | null
  detail: string | null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Resolve a target inside the tenant. Returns null when the record does
 * not exist for that type in that tenant (a groomer target must be a
 * groomer staff row; a customer target admits the platform's unstamped
 * legacy rows only under the platform tenant — the same population the
 * customer notification writer serves).
 */
export async function resolveImpersonationTarget(
  client: PgClientLike,
  tenantId: string,
  platformTenantId: string,
  targetType: ImpersonationTargetType,
  targetId: string,
): Promise<ImpersonationTarget | null> {
  if (targetType === "seller") {
    if (!UUID_RE.test(targetId)) return null
    const { rows } = await client.query(
      `SELECT id::text AS id, display_name, email, status
         FROM public.sellers
        WHERE tenant_id = $1::uuid AND id = $2::uuid`,
      [tenantId, targetId],
    )
    const r = rows[0]
    if (!r) return null
    return {
      id: String(r.id),
      label: r.email ? `${r.display_name} <${r.email}>` : String(r.display_name),
      authUserId: null,
      detail: `seller · status ${r.status}`,
    }
  }
  if (targetType === "customer") {
    const { rows } = await client.query(
      `SELECT id, "firstName", "lastName", email, "userId"
         FROM public.customers
        WHERE id = $1
          AND (tenant_id = $2::uuid OR (tenant_id IS NULL AND $2::uuid = $3::uuid))`,
      [targetId, tenantId, platformTenantId],
    )
    const r = rows[0]
    if (!r) return null
    const name = [r.firstName, r.lastName].filter(Boolean).join(" ").trim()
    return {
      id: String(r.id),
      label: r.email ? `${name || "Customer"} <${r.email}>` : name || "Customer",
      authUserId: r.userId ? String(r.userId) : null,
      detail: "shop customer",
    }
  }
  if (targetType === "employee" || targetType === "groomer") {
    if (!UUID_RE.test(targetId)) return null
    const { rows } = await client.query(
      `SELECT id::text AS id, display_name, email, role, is_groomer, user_id::text AS user_id
         FROM public.crm_staff
        WHERE tenant_id = $1::uuid AND id = $2::uuid
          AND ($3 = 'employee' OR is_groomer)`,
      [tenantId, targetId, targetType],
    )
    const r = rows[0]
    if (!r) return null
    return {
      id: String(r.id),
      label: r.email ? `${r.display_name || r.email} <${r.email}>` : String(r.display_name || r.email || "Staff"),
      authUserId: r.user_id ?? null,
      detail: `${r.role}${r.is_groomer ? " · groomer" : ""}`,
    }
  }
  // vet
  if (!UUID_RE.test(targetId)) return null
  const { rows } = await client.query(
    `SELECT id::text AS id, display_name, status, user_id::text AS user_id
       FROM clinical.veterinarians
      WHERE tenant_id = $1::uuid AND id = $2::uuid`,
    [tenantId, targetId],
  )
  const r = rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    label: String(r.display_name),
    authUserId: r.user_id ?? null,
    detail: `veterinarian · status ${r.status}`,
  }
}

/** Candidate targets for the start form's picker (tenant-scoped, by type). */
export async function searchImpersonationTargets(
  client: PgClientLike,
  tenantId: string,
  platformTenantId: string,
  targetType: ImpersonationTargetType,
  q: string,
): Promise<ImpersonationTarget[]> {
  const like = `%${q}%`
  if (targetType === "seller") {
    const { rows } = await client.query(
      `SELECT id::text AS id, display_name, email, status FROM public.sellers
        WHERE tenant_id = $1::uuid AND ($2 = '' OR display_name ILIKE $3 OR email ILIKE $3)
        ORDER BY display_name LIMIT 20`,
      [tenantId, q, like],
    )
    return rows.map((r) => ({
      id: String(r.id),
      label: r.email ? `${r.display_name} <${r.email}>` : String(r.display_name),
      authUserId: null,
      detail: `seller · status ${r.status}`,
    }))
  }
  if (targetType === "customer") {
    const { rows } = await client.query(
      `SELECT id, "firstName", "lastName", email, "userId" FROM public.customers
        WHERE (tenant_id = $1::uuid OR (tenant_id IS NULL AND $1::uuid = $2::uuid))
          AND ($3 = '' OR email ILIKE $4 OR "firstName" ILIKE $4 OR "lastName" ILIKE $4)
        ORDER BY "lastName" NULLS LAST, email LIMIT 20`,
      [tenantId, platformTenantId, q, like],
    )
    return rows.map((r) => {
      const name = [r.firstName, r.lastName].filter(Boolean).join(" ").trim()
      return {
        id: String(r.id),
        label: r.email ? `${name || "Customer"} <${r.email}>` : name || "Customer",
        authUserId: r.userId ? String(r.userId) : null,
        detail: "shop customer",
      }
    })
  }
  if (targetType === "employee" || targetType === "groomer") {
    const { rows } = await client.query(
      `SELECT id::text AS id, display_name, email, role, is_groomer, user_id::text AS user_id
         FROM public.crm_staff
        WHERE tenant_id = $1::uuid AND ($2 = 'employee' OR is_groomer)
          AND ($3 = '' OR display_name ILIKE $4 OR email ILIKE $4)
        ORDER BY display_name NULLS LAST, email LIMIT 20`,
      [tenantId, targetType, q, like],
    )
    return rows.map((r) => ({
      id: String(r.id),
      label: r.email ? `${r.display_name || r.email} <${r.email}>` : String(r.display_name || r.email || "Staff"),
      authUserId: r.user_id ?? null,
      detail: `${r.role}${r.is_groomer ? " · groomer" : ""}`,
    }))
  }
  const { rows } = await client.query(
    `SELECT id::text AS id, display_name, status, user_id::text AS user_id
       FROM clinical.veterinarians
      WHERE tenant_id = $1::uuid AND ($2 = '' OR display_name ILIKE $3)
      ORDER BY display_name LIMIT 20`,
    [tenantId, q, like],
  )
  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.display_name),
    authUserId: r.user_id ?? null,
    detail: `veterinarian · status ${r.status}`,
  }))
}
