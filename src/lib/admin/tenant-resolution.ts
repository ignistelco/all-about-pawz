import { createHash, createHmac, timingSafeEqual } from "crypto";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth";
import { TENANT_ID } from "@/lib/crm/enterprise";

// ---------------------------------------------------------------------------
// tenant-resolution — WHOSE tenant scopes an admin session, and why.
//
// The defect this closes (owner screenshot, 2026-10-15): the platform owner
// signed into the admin and the shell resolved to the demo tenant
// ("Acme Operations") — breadcrumb, locations, and every dashboard figure
// scoped to a tenant with no data. The mechanism:
//
//   * The active tenant lived ONLY in the `pawz_active_tenant` cookie.
//     resolveTenantId() returned any well-formed UUID it found there —
//     no validation against the caller at all — and the tenant-switcher
//     API honored it whenever it named a tenant in the caller's
//     switchable set (for the platform owner, that set is ALL tenants).
//   * The cookie is written from the shell header's location-slot
//     dropdown, persists 30 days, survives sign-out/sign-in, and is
//     never re-derived from the signed-in identity. Resolution had no
//     concept of a home tenant: cookie, else the master constant. One
//     click on a demo tenant (in a menu that presents as locations)
//     silently re-scoped the entire admin, indefinitely.
//
// The fix — resolution is derived from the caller's real membership/role
// record, and a stored selection is honored only when it is THIS
// caller's selection:
//
//   1. HOME tenant, from membership/role (the same caller identification
//      the switchable-tenants API has always used):
//        - platform owner (portal_users.is_owner), a caller on the
//          master tenant with an owner/internal_employee role, or a
//          legacy admin with no portal_users row -> the master tenant
//          (the tenant whose slug is 'all-about-pawz'; TENANT_ID() is
//          the env fallback, as elsewhere).
//        - franchise_owner / franchise_employee / other portal roles ->
//          their own tenant (the tenant on their portal_users row).
//   2. SELECTION: the switcher may still pick any tenant in the caller's
//      entitled set, but the cookie now stores the selection BOUND to
//      the caller's identity (HMAC over an identity key derived from
//      the verified session). A selection written under another
//      identity — an earlier sign-in, a different user of the same
//      browser, a demo walkthrough — does not decode, and resolution
//      falls back to the home tenant. Legacy unbound cookie values
//      (bare UUIDs, written before this binding existed) are likewise
//      not honored: they are precisely the stale selections that caused
//      the defect, and an entitled caller re-selects in one click.
// ---------------------------------------------------------------------------

/** Cookie written by POST /api/admin/tenants/active (mirrors admin-api). */
export const ACTIVE_TENANT_COOKIE = "pawz_active_tenant";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bindKey(): string {
  // Same key material the portal session HMAC uses — server-only.
  // (Defect census, Class C): the dev-secret
  // literal that lived here meant a deployment missing the env var bound
  // its tenant-selection cookies with a key printed in source — forgeable
  // by anyone who can read the repo. Missing env throws, named, at use.
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error(
      "TENANT_BINDING_NOT_CONFIGURED: SUPABASE_SERVICE_ROLE_KEY is not set",
    );
  }
  return key;
}

/** Read one cookie's (decoded) value out of a raw Cookie header. */
export function readCookieValue(cookieHeader: string, name: string): string | null {
  const m = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).trim();
  } catch {
    return m[1].trim();
  }
}

// --- Identity keys ---------------------------------------------------------
// A selection is bound to an identity key. Several key forms are tried so
// the binding survives whichever session flavor the caller carries:
//   p:<sub>     — verified portal session (pawz_session), sync-derivable
//   t:<hash>    — hash of the raw portal session token, sync-derivable
//   s:<userId>  — Supabase auth user, async-only (getCurrentUser)

export function portalIdentityKeys(cookieHeader: string): string[] {
  const keys: string[] = [];
  const token = readCookieValue(cookieHeader, SESSION_COOKIE_NAME);
  if (token) {
    const payload: any = verifySessionToken(token);
    const sub = payload?.sub || payload?.authUserId || payload?.email || null;
    if (sub) keys.push(`p:${sub}`);
    keys.push(`t:${createHash("sha256").update(token).digest("hex").slice(0, 32)}`);
  }
  return keys;
}

export async function identityKeysForRequest(req: Request): Promise<string[]> {
  const cookieHeader = req.headers.get("cookie") || "";
  const keys = portalIdentityKeys(cookieHeader);
  try {
    // Supabase-auth admins carry no pawz_session; bind to their user id.
    const { getCurrentUser } = await import("@/lib/auth/server");
    const user: any = await getCurrentUser().catch(() => null);
    if (user?.id) keys.push(`s:${user.id}`);
  } catch {
    /* portal identity is the primary path */
  }
  return keys;
}

// --- Bound selection codec -------------------------------------------------

function bindFor(identityKey: string): string {
  return createHmac("sha256", bindKey())
    .update(`pawz-tenant-selection:${identityKey}`)
    .digest("base64url")
    .slice(0, 24);
}

function bindMatches(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Encode a tenant selection bound to the first available identity key. */
export function encodeTenantSelection(tenantId: string, identityKeys: string[]): string {
  const key = identityKeys.find(Boolean);
  if (!key) return tenantId;
  return `${tenantId}.${bindFor(key)}`;
}

/**
 * Decode a stored selection. Returns the tenant id only when the value is
 * an identity-bound selection whose bind matches one of the given
 * identity keys. Bare UUIDs (legacy, unbound) return null by design.
 */
export function decodeTenantSelection(raw: string | null, identityKeys: string[]): string | null {
  if (!raw) return null;
  const dot = raw.lastIndexOf(".");
  if (dot < 0) return null;
  const tenantId = raw.slice(0, dot);
  const bind = raw.slice(dot + 1);
  if (!UUID_RE.test(tenantId) || !bind) return null;
  for (const key of identityKeys) {
    if (key && bindMatches(bind, bindFor(key))) return tenantId;
  }
  return null;
}

/**
 * Synchronous decode from a raw Cookie header — the path resolveTenantId
 * (lib/admin-api) uses, since it cannot query the database. Portal
 * identity keys are derivable synchronously from the same header.
 */
export function decodeBoundSelectionFromCookies(cookieHeader: string): string | null {
  const raw = readCookieValue(cookieHeader, ACTIVE_TENANT_COOKIE);
  if (!raw) return null;
  return decodeTenantSelection(raw, portalIdentityKeys(cookieHeader));
}

// --- Caller tenant context (membership/role resolution) --------------------

export interface CallerTenantContext {
  identityKeys: string[];
  masterTenantId: string;
  homeTenantId: string;
  entitledTenantIds: Set<string>;
  /** Entitled tenants, full rows (the switchable list). */
  tenantRows: any[];
  callerRows: any[];
}

async function tableExists(client: any, table: string): Promise<boolean> {
  const r = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1 LIMIT 1`,
    [table],
  );
  return r.rowCount > 0;
}

const TENANT_COLS = `id::text AS id, name, slug, tenant_type, parent_tenant_id::text AS parent_tenant_id`;

/**
 * The caller's tenant context, derived from their portal_users record —
 * the same identification and entitlement rules GET
 * /api/admin/tenants/switchable has always applied, now shared so the
 * switcher list, the active-tenant endpoint, and scoped queries all
 * resolve the caller the same way.
 */
export async function callerTenantContext(
  client: any,
  req: Request,
): Promise<CallerTenantContext> {
  const identityKeys = await identityKeysForRequest(req);

  const masterRow = await client.query(
    `SELECT id::text AS id FROM public.tenants WHERE slug='all-about-pawz' LIMIT 1`,
  );
  const masterTenantId: string = masterRow.rows[0]?.id || TENANT_ID();

  // Identify the caller: pawz session cookie -> portal_users row.
  let callerRows: any[] = [];
  if (await tableExists(client, "portal_users")) {
    try {
      const cookieHeader = req.headers.get("cookie") || "";
      const token = readCookieValue(cookieHeader, SESSION_COOKIE_NAME);
      const payload: any = verifySessionToken(token);
      const authUserId = payload?.authUserId || payload?.sub || null;
      const email = payload?.email || null;
      if (authUserId || email) {
        const r = await client.query(
          `SELECT id::text AS id, user_id::text AS user_id, role_type, tenant_id::text AS tenant_id,
                  is_owner, is_active
             FROM public.portal_users
            WHERE is_active IS DISTINCT FROM false
              AND (user_id::text = $1 OR email ILIKE $2)
            ORDER BY is_owner DESC
            LIMIT 10`,
          [authUserId || "", email || ""],
        );
        callerRows = r.rows;
      }
    } catch {
      callerRows = [];
    }
  }

  let tenantRows: any[] = [];
  let homeTenantId = masterTenantId;

  if (!callerRows || callerRows.length === 0) {
    // Legacy admin (no portal_users row yet): full access, master home.
    const r = await client.query(
      `SELECT ${TENANT_COLS} FROM public.tenants
        ORDER BY CASE WHEN slug='all-about-pawz' THEN 0 ELSE 1 END, name
        LIMIT 100`,
    );
    tenantRows = r.rows;
  } else {
    const isOwner = callerRows.some((c: any) => c.is_owner);
    const roles = new Set(callerRows.map((c: any) => String(c.role_type || "")));
    const tenantIds = [
      ...new Set(callerRows.map((c: any) => c.tenant_id).filter(Boolean)),
    ] as string[];
    const onMaster = callerRows.some(
      (c: any) => !c.tenant_id || c.tenant_id === masterTenantId,
    );
    const masterPrivileged =
      isOwner || (onMaster && (roles.has("owner") || roles.has("internal_employee")));

    if (masterPrivileged) {
      const r = await client.query(
        `SELECT ${TENANT_COLS} FROM public.tenants
          ORDER BY CASE WHEN slug='all-about-pawz' THEN 0 ELSE 1 END, name
          LIMIT 100`,
      );
      tenantRows = r.rows;
      homeTenantId = masterTenantId;
    } else {
      // Franchise owner/employee and other portal roles: their own
      // tenant(s) only — and their first tenant is home.
      const r = await client.query(
        `SELECT ${TENANT_COLS} FROM public.tenants WHERE id = ANY($1::uuid[]) ORDER BY name LIMIT 50`,
        [tenantIds],
      );
      tenantRows = r.rows;
      homeTenantId = tenantIds[0] || masterTenantId;
    }
  }

  return {
    identityKeys,
    masterTenantId,
    homeTenantId,
    entitledTenantIds: new Set(tenantRows.map((t: any) => String(t.id))),
    tenantRows,
    callerRows,
  };
}

/**
 * The active tenant for this request: the caller's identity-bound
 * selection when it names a tenant in their entitled set; otherwise
 * their home tenant (master for the platform owner; a franchise
 * session's own tenant). Never throws — resolution failure degrades to
 * the master constant, the platform's operating tenant.
 */
export async function resolveActiveTenantId(client: any, req: Request): Promise<string> {
  try {
    const ctx = await callerTenantContext(client, req);
    const cookieHeader = req.headers.get("cookie") || "";
    const raw = readCookieValue(cookieHeader, ACTIVE_TENANT_COOKIE);
    const selected = decodeTenantSelection(raw, ctx.identityKeys);
    if (selected && ctx.entitledTenantIds.has(selected)) return selected;
    return ctx.homeTenantId;
  } catch {
    return TENANT_ID();
  }
}
