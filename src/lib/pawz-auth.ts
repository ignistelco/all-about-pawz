// ============================================================================
// AAPAWZ Auth System — shared backend module (single source of truth)
//
// Every auth route (/api/auth/login, /api/auth/google/start,
// /api/auth/google/callback, /api/auth/portal-session, /api/auth/logout)
// calls into this module. The frontend never branches on role inside one
// form — it only tells the server which door was used; this module decides
// who the user is and which portal they belong to.
// ============================================================================

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared";

// ---------------------------------------------------------------------------
// Portal (door) definitions
// ---------------------------------------------------------------------------
export type PortalId = "customer" | "groomer" | "seller" | "admin" | "lms";

export interface PortalDefinition {
  id: PortalId;
  door: string; // sign-in page route
  destination: string; // default post-login destination
  google: boolean; // Google OAuth offered on this door?
}

export const PORTALS: Record<PortalId, PortalDefinition> = {
  customer: { id: "customer", door: "/access-customer", destination: "/customer/dashboard", google: true },
  groomer: { id: "groomer", door: "/employee", destination: "/employee/dashboard", google: true },
  seller: { id: "seller", door: "/access-seller", destination: "/seller/dashboard", google: false },
  admin: { id: "admin", door: "/admin-login", destination: "/admin/dashboard", google: true },
  lms: { id: "lms", door: "/learn/sign-in", destination: "/learn/classroom", google: true },
};

// ---------------------------------------------------------------------------
// M5 — DOORS: the grant list rendered (DOCX §7.6: "the door list
// becomes the grant list"; §7.0: no new portal shell).
//
// PORTALS above stays exactly as it is: the five SIGN-IN doors and
// their destinations, which login/callback flows still use. DOORS is
// the other half — the SWITCHER's door list, rendered from an
// identity's LIVE identity_grants rows, never from a hardcoded table.
// A scope with no live grant does not render as a door; a revoked
// grant (status <> 'active') never reaches this renderer because the
// grant readers below filter status = 'active' at the query.
//
// Destinations are the existing ones — no destination changes in M5.
// (2026-10-25, pharmacy phase-1: ONE destination changed on purpose —
// the pharmacy door now lands on /vet/pharmacy, the partner's own
// workbench, instead of the vet dashboard. Same portal, right home.)
// vet + pharmacy land in the /vet portal (its layout admits exactly
// vet | pharmacy | admin), ads in /ads, affiliate in the existing
// /affiliate/dashboard (its own sign-in + gate are untouched).
//
// TEACH IS NOT A GRANT SCOPE (decision, grounded in live code +
// DOCX): portals-v2's TEACH PORTAL is a teaching surface, and live
// code carries teach ONLY as /vet/teach inside the vet portal,
// gated by instructor / vet-roster / accepted-contributor status
// (/api/vet/teach/access), never by admin scope and never by a
// portal_users role_type. Inventing a teach grant scope would split
// the vet audience into two doors for one person, against the
// one-identity rule. So teach rides the VET grant with a teach lens:
// /api/auth/switch accepts "teach" as an alias of the vet grant
// (same pattern as telemed → vet) and redirects to /vet/teach, and
// the switcher offers Teach only when /api/vet/teach/access says
// the identity may author. No new portal shell is created.
//
// FRANCHISE IS NOT A GRANT SCOPE EITHER (remaining gap, stated not
// fabricated): live code carries franchise only as a tenant /
// website mode (tenants.website_mode; portal_users role_type
// franchise_owner → admin scope, franchise_employee → employee
// scope). No franchise grant scope exists anywhere, and the DOCX
// identity model (§2.5: grant = scope/role/tenant/status) does not
// require one — a franchise owner's door is the admin door, with
// their tenant riding homeTenantId. If the owner later defines a
// franchise scope, it lands here as one more row, not a new shell.
// ---------------------------------------------------------------------------

export interface GrantDoor {
  scope: string;
  label: string;
  destination: string;
  /** The sign-in door route for this scope, where one exists. */
  door: string | null;
}

const GRANT_DOOR_META: Record<string, { label: string; destination: string; door: string | null }> = {
  admin: { label: "Admin", destination: "/admin/dashboard", door: "/admin-login" },
  employee: { label: "Employee Portal", destination: "/employee/dashboard", door: "/employee" },
  customer: { label: "Customer Portal", destination: "/customer/dashboard", door: "/access-customer" },
  seller: { label: "Seller Center", destination: "/seller/dashboard", door: "/access-seller" },
  vet: { label: "Vet Portal", destination: "/vet/dashboard", door: null },
  pharmacy: { label: "Pharmacy Portal", destination: "/vet/pharmacy", door: null },
  ads: { label: "Ad Center", destination: "/ads", door: null },
  affiliate: { label: "Affiliate Portal", destination: "/affiliate/dashboard", door: "/affiliate/signin" },
};

/** True when a scope word names a door in the grant-door vocabulary
 *  at all (held or not) — the switch route's 400-vs-403 split. */
export function isGrantDoorScope(scope: string): boolean {
  return Boolean(GRANT_DOOR_META[scope]);
}

/** One door per held grant scope (deduped — a scope can repeat across
 *  tenants; the switch acts on scope). Unknown scopes never render. */
export function doorsForUser(user: ResolvedPortalUser): GrantDoor[] {
  const seen = new Set<string>();
  const doors: GrantDoor[] = [];
  for (const g of user.grants ?? []) {
    const meta = GRANT_DOOR_META[g.scope];
    if (!meta || seen.has(g.scope)) continue;
    seen.add(g.scope);
    doors.push({ scope: g.scope, label: meta.label, destination: meta.destination, door: meta.door });
  }
  if (doors.length === 0) {
    const meta = GRANT_DOOR_META[user.scope];
    if (meta) doors.push({ scope: user.scope, label: meta.label, destination: meta.destination, door: meta.door });
  }
  return doors;
}

/** The ONE grant active in this session (DOCX §2.5 CONTEXT): the
 *  grant whose id the session carries, else the primary grant, else
 *  a synthesis of the session's own scope/role (pre-M5 sessions). */
export function activeGrant(user: ResolvedPortalUser): IdentityGrant {
  const grants = user.grants ?? [];
  if (user.activeGrantId) {
    const found = grants.find((g) => g.id === user.activeGrantId);
    if (found) return found;
  }
  if (grants.length > 0) return grants[0];
  return {
    scope: user.scope,
    role: user.role,
    membershipRole: user.membershipRole,
    tenantId: user.tenantId ?? user.homeTenantId ?? null,
    displayName: user.displayName ?? undefined,
    stationName: user.stationName ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Google OAuth redirect-URI activation (LIVE verification — no stale lists)
// ---------------------------------------------------------------------------
// Ground truth for "is this origin activated" lives in the owner's Google
// client, NOT in this codebase. The previous hardcoded origin list was a
// second gate on top of Google's own: an origin the owner had already
// registered still bounced, because the list only changes when the code does.
// That double gate is gone. /api/auth/google/start now verifies the redirect
// URI against Google's own authorize endpoint at click time: with prompt=none,
// a REGISTERED redirect URI answers 302 back to that URI
// (error=interaction_required / a code); an UNREGISTERED one answers 302 to
// accounts.google.com/signin/oauth/error (redirect_uri_mismatch). Results are
// cached in memory — positive 5 min, negative 60 s — so a URI registered in
// the Google console takes effect within a minute, with no code or env change.
// On a probe network failure the check fails OPEN (Google renders its own
// error — the app never blocks a working flow).
//
// GOOGLE_REGISTERED_ORIGINS (comma-separated) is still honored as an
// additional skip-the-probe allowlist for deployments that want zero
// outbound calls to Google on the sign-in path.

export const GOOGLE_CALLBACK_PATH = "/api/auth/google/callback";

export function googleCallbackUri(origin: string): string {
  return `${origin.replace(/\/$/, "")}${GOOGLE_CALLBACK_PATH}`;
}

/** The stable origin whose callback is registered on the Google client for
 *  every deployment of this app. Preview origins change per session and can
 *  never all be pre-registered, so their flows are routed THROUGH this
 *  registered callback and relayed back (see /api/auth/google/callback). */
export function productionRelayOrigin(): string {
  return (process.env.GOOGLE_RELAY_ORIGIN || "https://www.aapawz.com").replace(/\/$/, "");
}

export function productionRelayCallbackUri(): string {
  return googleCallbackUri(productionRelayOrigin());
}

/** The sandbox preview gateway pattern — https://preview-chat-<id>.space-z.ai.
 *  Relay targets are RESTRICTED to this pattern: it is the platform's own
 *  gateway (no attacker-controlled pages can exist on it), which is what
 *  makes relaying an authorization code back to it safe. */
export function isPreviewOrigin(origin: string): boolean {
  return /^https:\/\/preview-chat-[a-z0-9-]+\.space-z\.ai$/i.test((origin || "").replace(/\/$/, ""));
}

const uriCache = new Map<string, { ok: boolean; at: number }>();

/** Live check: does the Google client have this exact redirect URI registered? */
export async function redirectUriRegistered(redirectUri: string): Promise<boolean> {
  const allowlisted = (process.env.GOOGLE_REGISTERED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean)
    .some((o) => redirectUri === googleCallbackUri(o));
  if (allowlisted) return true;

  const hit = uriCache.get(redirectUri);
  const ttl = hit?.ok ? 5 * 60 * 1000 : 60 * 1000;
  if (hit && Date.now() - hit.at < ttl) return hit.ok;

  let ok = true; // fail-open — let Google itself render any error
  try {
    const probeUrl =
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID || "",
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        state: "check",
        prompt: "none",
      }).toString();
    const res = await fetch(probeUrl, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    const loc = res.headers.get("location") || "";
    if (res.status === 302 && loc) ok = loc.startsWith(redirectUri);
  } catch {
    ok = true;
  }
  uriCache.set(redirectUri, { ok, at: Date.now() });
  return ok;
}

let relayCheck: { ok: boolean; status: number | null; at: number } | null = null;

/** Live check: is the production deployment running relay-capable callback
 *  code (GET {relay}/api/auth/google/callback?probe=relay → {relay:true})?
 *  Preview-origin flows only relay when this is true, so users are never
 *  silently signed into the wrong deployment. Fails CLOSED — an unreachable
 *  probe never routes anyone into a dead end.
 *
 *  Redirects are FOLLOWED: the registered redirect URI is the apex
 *  (https://www.aapawz.com/...) while the deployment may sit behind an apex→www
 *  308 — a manual-redirect probe would report "not capable" forever even
 *  after the build is deployed. The JSON + content-type check on the final
 *  response keeps the probe honest (an HTML catch-all page never passes). */
export async function productionRelayStatus(): Promise<{ ok: boolean; status: number | null }> {
  const hit = relayCheck;
  const ttl = hit?.ok ? 5 * 60 * 1000 : 60 * 1000;
  if (hit && Date.now() - hit.at < ttl) return { ok: hit.ok, status: hit.status };

  let ok = false;
  let status: number | null = null;
  try {
    const res = await fetch(`${productionRelayCallbackUri()}?probe=relay`, {
      redirect: "follow",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    status = res.status;
    if (res.status === 200 && (res.headers.get("content-type") || "").includes("application/json")) {
      const body = await res.json().catch(() => null);
      ok = Boolean(body && (body as any).relay === true);
    }
  } catch (e: any) {
    ok = false;
    status = null;
  }
  relayCheck = { ok, status, at: Date.now() };
  return { ok, status };
}

/** Boolean convenience wrapper around productionRelayStatus(). */
export async function productionRelayCapable(): Promise<boolean> {
  return (await productionRelayStatus()).ok;
}

// ---------------------------------------------------------------------------
// OAuth browser binding (login-CSRF guard)
// ---------------------------------------------------------------------------
// The start route sets a short-lived cookie in the user's browser and stores
// its hash in the state row; the callback refuses to complete without it, so
// nobody can paste a sign-in link into someone else's browser and get them
// logged into the attacker's account. SameSite=Lax survives the full
// Google → (relay) → callback top-level navigation chain.
export const OAUTH_BROWSER_COOKIE = "pawz_oauth_b";

export function newBrowserBinding(): { value: string; hash: string } {
  const value = randomBytes(32).toString("base64url");
  return { value, hash: createHash("sha256").update(value).digest("hex") };
}

export function hashBrowserBinding(value: string | undefined | null): string | null {
  if (!value) return null;
  return createHash("sha256").update(value).digest("hex");
}

// The shape the portal store (Zustand) persists — mirrors lib/types AuthUser.
export type PortalRole = "admin" | "groomer" | "customer" | "seller" | "vet" | "pharmacy" | "advertiser" | "affiliate";

export interface ResolvedPortalUser {
  authUserId: string;
  email: string;
  name: string;
  role: PortalRole;
  stationName?: string | null;
  tenantId?: string | null;
  displayName?: string | null;
  avatarUrl?: string;
  scope: "admin" | "employee" | "customer" | "seller" | "vet" | "pharmacy" | "ads" | "affiliate";
  /** raw membership role, e.g. owner | admin | manager | groomer | seller | staff */
  membershipRole?: string;
  /**
   * M5 (DOCX §7.6 / §2.5): the ONE grant active in this session
   * (CONTEXT). This is the identity_grants.id of the grant the
   * session is currently primaried to — every downstream read
   * (lens, capability, door) resolves through it via activeGrant()
   * below. Minted by signSession from the primaried grant; sessions
   * minted before M5 (or from a synthesized, never-stored grant)
   * carry none and resolve to the primary grant.
   */
  activeGrantId?: string;
  /**
   * The tenant this identity BELONGS to (its home tenant), taken from the
   * winning resolution record — portal_users.tenant_id or the active
   * tenant_memberships.tenant_id; the master tenant for platform admins.
   * Carried into the signed session (SessionPayload.homeTenantId) so the
   * sync admin data layer (lib/admin-api resolveTenantId) can default a
   * franchise caller to THEIR tenant instead of the master tenant.
   * Absent when the resolution leg carries no tenant (legacy staff /
   * customer legs) — callers fall back to prior behavior.
   */
  homeTenantId?: string;
  /** Every portal grant adjoined to this ONE identity (identity_grants).
   *  The primary identity above is grants[0] by precedence; doors and the
   *  account switcher work off the full set — one identity, many portals. */
  grants?: IdentityGrant[];
  /** K1 impersonation mark: present ONLY on a session minted by the
   *  governed impersonation flow (/api/admin/impersonation/enter) against
   *  an admin_impersonation_sessions record. Its presence is what makes a
   *  session attributable to the ADMIN who started it rather than to the
   *  target — an unmarked takeover session must never exist. */
  impersonation?: ImpersonationClaim;
}

/** The impersonation mark carried by a minted K1 session token. */
export interface ImpersonationClaim {
  sessionId: string;
  byEmail: string;
  targetType: string;
  targetId: string;
}

/** One adjoined portal grant on an identity (public.identity_grants). */
export interface IdentityGrant {
  /** The identity_grants row id — M5's active_grant_id target. Absent
   *  only for grants synthesized from a legacy cascade leg that was
   *  never written back (the write-back paths below capture it). */
  id?: string;
  scope: ResolvedPortalUser["scope"];
  role: PortalRole;
  membershipRole?: string;
  tenantId?: string | null;
  displayName?: string | null;
  stationName?: string | null;
  source?: string;
}

// ---------------------------------------------------------------------------
// Supabase clients
// ---------------------------------------------------------------------------
const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
  return createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function getSupabaseAnon(): SupabaseClient | null {
  if (!SUPABASE_URL || !ANON_KEY) return null;
  return createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function supabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SERVICE_KEY);
}

// ---------------------------------------------------------------------------
// Role resolution (server-side only — the client is never trusted)
// ---------------------------------------------------------------------------
const ADMIN_ROLES = ["owner", "admin", "manager", "platform_admin"];
// ARCHIVED (§4.2 + owner ruling 2026-10-25): the single ADMIN_ROLES array
// is superseded by the per-source splits below. platform_admin leaves the
// MEMBERSHIP comparison only — it is never a tenant_memberships CHECK
// value, and the audited platform_admins route is untouched. The staff
// comparison keeps platform_admin via STAFF_ADMIN_ROLES, unchanged.
const MEMBERSHIP_ADMIN_ROLES = ["owner", "admin", "manager"];
const STAFF_ADMIN_ROLES = ADMIN_ROLES;
const GROOMER_ROLES = ["groomer", "stylist", "staff", "bather"];
// ARCHIVED (§4.2 + owner ruling 2026-10-25): the membership comparison
// uses MEMBERSHIP_GROOMER_ROLES. stylist/bather are not defined roles and
// are not membership values; they stay live staff.role values, compared
// nowhere as membership. GROOMER_ROLES itself is retained, not deleted.
const MEMBERSHIP_GROOMER_ROLES = ["groomer", "staff"];
const SELLER_ROLES = ["seller", "seller", "reception"];

function rest<T = any>(client: SupabaseClient): { from: SupabaseClient["from"] } {
  return { from: client.from.bind(client) };
}

/**
 * True when Supabase marks this auth user as an admin: a platform admin, or an
 * active owner/admin/manager tenant membership. The single source of truth for
 * admin access; no environment allow-list.
 */
export async function isSupabaseAdmin(authUserId: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin || !authUserId) return false;
  try {
    const { data: pa } = await admin.from("platform_admins").select("user_id").eq("user_id", authUserId).limit(1);
    if (pa && pa.length > 0) return true;
  } catch { /* table may not exist */ }
  try {
    const { data: ms } = await admin.from("tenant_memberships").select("role, status").eq("user_id", authUserId);
    return (ms || []).some((m: any) => m.status !== "suspended" && MEMBERSHIP_ADMIN_ROLES.includes(String(m.role || "").toLowerCase()));
  } catch {
    return false;
  }
}

const GRANT_SOURCE_RANK: Record<string, number> = {
  platform_admins: 0,
  portal_users: 1,
  tenant_memberships: 2,
  staff: 3,
  portal_customer_accounts: 4,
  customers: 5,
  legacy_cascade: 6,
  // The Ad Center grant is an adjunct surface (K1): it adjoins every
  // identity that activates an advertiser row, and it must NEVER become
  // the primary over a work or customer identity — ranked last on
  // purpose.
  ad_center_activation: 7,
  // M5: the affiliate grant is the same kind of adjunct — an approved
  // affiliate_profiles row adjoins an affiliate door to whatever the
  // person already is, and never becomes their primary identity.
  affiliate_profiles: 8,
};

/**
 * M5 affiliate grant path (no new scope invented — the scope already
 * exists in the vocabulary and the door already exists at
 * /affiliate/dashboard; what was missing was the GRANT). An active
 * affiliate_profiles row with this user_id adjoins an affiliate grant
 * (source affiliate_profiles, ranked last so it never primaries).
 * Best-effort and idempotent: a second call finds the grant already
 * present and writes nothing. Returns the augmented grant list.
 */
async function adjoinAffiliateGrant(
  admin: SupabaseClient,
  authUserId: string,
  grants: IdentityGrant[],
): Promise<IdentityGrant[]> {
  if (grants.some((g) => g.scope === "affiliate")) return grants;
  try {
    const { data } = await (admin as any)
      .from("affiliate_profiles")
      .select("id, tenant_id, display_name")
      .eq("user_id", authUserId)
      .eq("status", "active")
      .limit(1);
    const profile = (data ?? [])[0];
    if (!profile) return grants;
    const { data: inserted } = await (admin as any)
      .from("identity_grants")
      .insert({
        user_id: authUserId,
        scope: "affiliate",
        role: "affiliate",
        membership_role: "affiliate",
        tenant_id: profile.tenant_id ?? null,
        display_name: profile.display_name ?? null,
        status: "active",
        source: "affiliate_profiles",
      })
      .select("id")
      .single();
    const grant: IdentityGrant = {
      id: inserted?.id ? String(inserted.id) : undefined,
      scope: "affiliate",
      role: "affiliate",
      membershipRole: "affiliate",
      tenantId: profile.tenant_id ? String(profile.tenant_id) : null,
      displayName: profile.display_name ?? undefined,
      source: "affiliate_profiles",
    };
    return [...grants, grant];
  } catch {
    return grants;
  }
}

/**
 * M5 live-grant refresh: re-reads the identity's ACTIVE grants from
 * identity_grants (the door list's source of truth) and re-primaries
 * the session to its carried active grant — or, when that grant was
 * revoked since the session was minted, to the live primary grant.
 * Returns null when the live read fails (callers fall back to the
 * signed grant set — availability over a stale-door window during a
 * DB outage, never a sign-out). Impersonation sessions are returned
 * untouched: they are scoped to the target grant only and must never
 * expand to the target's full grant set (see the enter route).
 */
export async function refreshSessionGrants(user: ResolvedPortalUser): Promise<ResolvedPortalUser | null> {
  if (user.impersonation) return user;
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  try {
    const { data } = await (admin as any)
      .from("identity_grants")
      .select("id, scope, role, membership_role, tenant_id, display_name, station_name, source")
      .eq("user_id", user.authUserId)
      .eq("status", "active");
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    const live: IdentityGrant[] = rows.map((g) => ({
      id: g.id ? String(g.id) : undefined,
      scope: g.scope as IdentityGrant["scope"],
      role: g.role as PortalRole,
      membershipRole: (g.membership_role as string) || undefined,
      tenantId: (g.tenant_id as string) || undefined,
      displayName: (g.display_name as string) || undefined,
      stationName: (g.station_name as string) || undefined,
      source: (g.source as string) || undefined,
    }));
    // Same precedence as resolvePortalUser: source rank, work grants
    // before customer/ads on a tie — so a pre-M5 session (no carried
    // active grant) re-primaries exactly as a fresh resolution would.
    live.sort((a, b) => {
      const rank =
        (GRANT_SOURCE_RANK[a.source ?? "legacy_cascade"] ?? 6) -
        (GRANT_SOURCE_RANK[b.source ?? "legacy_cascade"] ?? 6);
      if (rank !== 0) return rank;
      const aTail = a.scope === "customer" || a.scope === "ads" ? 1 : 0;
      const bTail = b.scope === "customer" || b.scope === "ads" ? 1 : 0;
      return aTail - bTail;
    });
    const withAffiliate = await adjoinAffiliateGrant(admin, user.authUserId, live);
    const active = withAffiliate.find((g) => g.id === user.activeGrantId) ?? withAffiliate[0];
    return {
      ...user,
      scope: active.scope,
      role: active.role,
      membershipRole: active.membershipRole,
      tenantId: active.tenantId ?? null,
      displayName: active.displayName ?? user.displayName,
      stationName: active.stationName ?? null,
      // Admin scope keeps its grant tenant too: for a platform admin that
      // IS the master tenant, and for a franchise tenant admin it is
      // THEIR tenant — blanking it here made resolveTenantId fall back
      // to master for every admin-scope session, so a Leashed tenant
      // admin read (and wrote) headquarters' data while their own
      // tenant's capability-guarded writes were denied (live walk
      // 2026-10-25). Null grant tenant still falls back as before.
      homeTenantId: active.tenantId ?? undefined,
      grants: withAffiliate,
      activeGrantId: active.id,
    };
  } catch {
    return null;
  }
}

/**
 * Grants-first resolver (owner ruling 2026-10-21: ONE identity, customer by
 * default, every other portal an adjoined grant). Reads
 * public.identity_grants — ONE indexed query. Users with no grants yet run
 * the legacy cascade once; its verdict is written back as grants, so every
 * identity self-populates and the cascade retires itself user by user.
 */
export async function resolvePortalUser(authUserId: string): Promise<ResolvedPortalUser | null> {
  const admin = getSupabaseAdmin();
  if (admin) {
    try {
      const { data } = await (admin as any)
        .from("identity_grants")
        .select("id, scope, role, membership_role, tenant_id, display_name, station_name, source")
        .eq("user_id", authUserId)
        .eq("status", "active");
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      if (rows.length > 0) {
        let grants: IdentityGrant[] = rows
          .map((g) => ({
            id: g.id ? String(g.id) : undefined,
            scope: g.scope as IdentityGrant["scope"],
            role: g.role as PortalRole,
            membershipRole: (g.membership_role as string) || undefined,
            tenantId: (g.tenant_id as string) || undefined,
            displayName: (g.display_name as string) || undefined,
            stationName: (g.station_name as string) || undefined,
            source: (g.source as string) || undefined,
          }))
          .sort((a, b) => {
            const rank =
              (GRANT_SOURCE_RANK[a.source ?? "legacy_cascade"] ?? 6) -
              (GRANT_SOURCE_RANK[b.source ?? "legacy_cascade"] ?? 6);
            if (rank !== 0) return rank;
            // Tiebreak (wobble fix 2026-10-24): same-rank grants used to
            // resolve by DB return order, so a customer grant written
            // back on first login beat a work grant written later and
            // the identity flapped between logins. On a rank tie a work
            // grant always outranks a customer/ads grant. This also
            // heals already-poisoned rows (both stamped legacy_cascade)
            // without a migration.
            const aTail = a.scope === "customer" || a.scope === "ads" ? 1 : 0;
            const bTail = b.scope === "customer" || b.scope === "ads" ? 1 : 0;
            return aTail - bTail;
          });
        const primary = grants[0];
        // email/name live on the auth user, not the grant rows — fetch
        // them the way the legacy cascade does. A miss here falls through
        // to the cascade (the surrounding catch), never a half-identity.
        const { data: authUserData } = await admin.auth.admin.getUserById(authUserId);
        const authUser: any = authUserData?.user;
        const email = (authUser?.email || "").toLowerCase();
        if (!email) throw new Error("grants resolution: auth user has no email");
        const name =
          authUser?.user_metadata?.full_name ||
          authUser?.user_metadata?.name ||
          (authUser?.user_metadata as any)?.firstName ||
          primary.displayName ||
          email.split("@")[0];
        // M5: the affiliate door adjoins here too (an approved
        // affiliate profile is not a legacy-cascade leg — it is an
        // adjunct grant, so it is adjoined, never primaried).
        grants = await adjoinAffiliateGrant(admin, authUserId, grants);
        const grantsUser: ResolvedPortalUser = {
          authUserId,
          email,
          name,
          scope: primary.scope,
          role: primary.role,
          membershipRole: primary.membershipRole,
          tenantId: primary.tenantId ?? null,
          displayName: primary.displayName ?? null,
          stationName: primary.stationName ?? null,
          homeTenantId: primary.tenantId ?? undefined,
          grants,
          activeGrantId: primary.id,
        };

        // Promotion probe: a CUSTOMER-ONLY grant set must not freeze
        // the identity. This branch otherwise short-circuits the legacy
        // cascade forever, so provisioning written after the person's
        // first grant — a portal_users assignment, a hire, a vet
        // activation (the telemed join track starts as a customer
        // account with an application) — stayed invisible: the person
        // kept resolving as a plain customer and every work door denied
        // them. When the cascade now resolves a work identity, adjoin
        // it as a grant (the same write-back the zero-grant path
        // performs) and let it primary. Probe failures fall back to the
        // grant set untouched.
        if (grants.every((g) => g.scope === "customer" || g.scope === "ads")) {
          try {
            const detailed = await resolvePortalUserLegacyDetailed(authUserId);
            const legacy = detailed.user;
            if (legacy && legacy.scope !== "customer") {
              const newGrant: IdentityGrant = {
                scope: legacy.scope,
                role: legacy.role,
                membershipRole: legacy.membershipRole,
                tenantId: legacy.tenantId ?? legacy.homeTenantId ?? null,
                displayName: legacy.displayName ?? undefined,
                stationName: legacy.stationName ?? undefined,
                source: detailed.source,
              };
              try {
                const { data: inserted } = await (admin as any).from("identity_grants").insert({
                  user_id: authUserId,
                  scope: newGrant.scope,
                  role: newGrant.role,
                  membership_role: newGrant.membershipRole ?? null,
                  tenant_id: newGrant.tenantId,
                  display_name: newGrant.displayName ?? null,
                  station_name: newGrant.stationName ?? null,
                  status: "active",
                  source: detailed.source,
                }).select("id").single();
                if (inserted?.id) newGrant.id = String(inserted.id);
              } catch {
                // write-back is best-effort; the resolution stands
              }
              return { ...legacy, grants: [...grants, newGrant], activeGrantId: newGrant.id };
            }
          } catch {
            // probe is best-effort; the grant set stands
          }
        }
        return grantsUser;
      }
    } catch {
      // grants read failed — fall through to the legacy cascade
    }
  }
  const detailed = await resolvePortalUserLegacyDetailed(authUserId);
  const legacy = detailed.user;
  if (legacy && admin) {
    try {
      const { data: inserted } = await (admin as any).from("identity_grants").insert({
        user_id: authUserId,
        scope: legacy.scope,
        role: legacy.role,
        membership_role: legacy.membershipRole ?? null,
        tenant_id: legacy.tenantId ?? legacy.homeTenantId ?? null,
        display_name: legacy.displayName ?? null,
        station_name: legacy.stationName ?? null,
        status: "active",
        source: detailed.source,
      }).select("id").single();
      legacy.grants = [
        {
          id: inserted?.id ? String(inserted.id) : undefined,
          scope: legacy.scope,
          role: legacy.role,
          membershipRole: legacy.membershipRole,
          tenantId: legacy.tenantId ?? legacy.homeTenantId ?? null,
          displayName: legacy.displayName,
          stationName: legacy.stationName,
          source: detailed.source,
        },
      ];
      legacy.activeGrantId = legacy.grants[0].id;
      // M5: an approved affiliate profile adjoins its door even on a
      // first-ever resolution (the grants branch above does the same).
      legacy.grants = await adjoinAffiliateGrant(admin, authUserId, legacy.grants);
    } catch {
      // self-population is best-effort; the resolution itself stands
    }
  }
  return legacy;
}

/**
 * The legacy cascade — resolves the portal identity of an authenticated
 * Supabase auth user: platform_admins → tenant_memberships → staff →
 * portal_customer_accounts → customers.userId → user metadata fallback.
 * Kept as the one-time fallback that seeds identity_grants.
 */
export async function resolvePortalUserLegacyDetailed(authUserId: string): Promise<{ user: ResolvedPortalUser | null; source: string }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { user: null, source: "legacy_cascade" };

  const { data: authUserData } = await admin.auth.admin.getUserById(authUserId);
  const authUser: any = authUserData?.user;
  const email = (authUser?.email || "").toLowerCase();
  if (!email) return { user: null, source: "legacy_cascade" };

  const nameFromMeta =
    authUser?.user_metadata?.full_name ||
    authUser?.user_metadata?.name ||
    (authUser?.user_metadata as any)?.firstName ||
    email.split("@")[0];
  const avatarUrl = authUser?.user_metadata?.avatar_url || authUser?.user_metadata?.picture;

  // CONCURRENCY (2026-10-21 login-timeout fix): the identity legs below are
  // independent reads against tiny provisioning tables (platform_admins 1,
  // portal_users 1, tenant_memberships 8, staff 19, portal_customer_accounts
  // 3, customers 22 rows). They used to be awaited IN SEQUENCE — up to ten
  // sequential PostgREST round trips on the sign-in path — so whenever the
  // database was under load their latencies SUMMED past the gateway
  // timeout and valid sign-ins died with "Gateway Timeout" while wrong
  // passwords (which never reach this resolver) failed fast. The primary
  // reads now fire in PARALLEL; the winner is still picked by the exact
  // precedence 1 → 1b → 2 → 3 → 4 → 5 → metadata, and the email-fallback
  // reads + self-heal writes still run only inside their leg, as before.
  const safe = async (p: PromiseLike<any>): Promise<any> => {
    try {
      const { data } = await p;
      return data;
    } catch {
      return null;
    }
  };
  const [platformAdmins, portalUsersById, memberships, staffById, customerAccounts, customersById] =
    await Promise.all([
      safe(admin.from("platform_admins").select("user_id").eq("user_id", authUserId).limit(1)),
      safe(
        admin
          .from("portal_users")
          .select("role_type, portal, tenant_id, is_owner, display_name")
          .eq("user_id", authUserId)
          .eq("is_active", true)
          .limit(1),
      ),
      safe(admin.from("tenant_memberships").select("role, tenant_id, status").eq("user_id", authUserId)),
      safe(admin.from("staff").select("name, role, active").eq("userId", authUserId).limit(1)),
      safe(
        admin
          .from("portal_customer_accounts")
          .select("auth_user_id, status")
          .eq("auth_user_id", authUserId)
          .limit(1),
      ),
      safe(admin.from("customers").select("firstName, lastName").eq("userId", authUserId).limit(1)),
    ]);

  // 1. Platform admins (cross-tenant super admins)
  if (platformAdmins && platformAdmins.length > 0) {
    return { user: { authUserId, email, name: nameFromMeta, role: "admin", avatarUrl, scope: "admin", membershipRole: "platform_admin", homeTenantId: MASTER_TENANT_ID }, source: "platform_admins" };
  }

  // 1b. Portal users (the admin-managed role assignments: seller, vet,
  // pharmacy, franchise_owner, etc.). This is the authoritative role source
  // from /admin/settings/users — without this check, provisioned sellers /
  // vets / pharmacists resolve as plain customers and can never reach
  // their portals.
  {
    let pu = portalUsersById && portalUsersById.length > 0 ? (portalUsersById[0] as any) : null;
    if (!pu && email) {
      // EMAIL IS THE ASSOCIATION KEY when the user_id link has drifted —
      // the same self-heal the staff and customer legs below already
      // perform. Only ACTIVE rows are claimable.
      try {
        const { data: byEmail } = await admin
          .from("portal_users")
          .select("id, role_type, portal, tenant_id, is_owner, display_name, user_id")
          .ilike("email", email)
          .eq("is_active", true)
          .neq("user_id", authUserId)
          .limit(1);
        if (byEmail && byEmail.length > 0) {
          pu = byEmail[0] as any;
          try {
            await admin.from("portal_users").update({ user_id: authUserId }).eq("id", pu.id);
          } catch { /* heal is best-effort; resolution proceeds */ }
        }
      } catch { /* table may not exist */ }
    }
    if (pu) {
      const roleType = String(pu.role_type || "").toLowerCase();
      const name = pu.display_name || nameFromMeta;
      const homeTenantId = (pu.tenant_id as string | null) || MASTER_TENANT_ID;
      if (roleType === "owner" || pu.is_owner) {
        return { user: { authUserId, email, name, role: "admin", avatarUrl, scope: "admin", membershipRole: "owner", homeTenantId }, source: "portal_users" };
      }
      if (roleType === "seller") {
        return { user: { authUserId, email, name, role: "seller", avatarUrl, scope: "seller", membershipRole: "seller", homeTenantId }, source: "portal_users" };
      }
      if (roleType === "vet") {
        return { user: { authUserId, email, name, role: "vet", avatarUrl, scope: "vet", membershipRole: "vet", homeTenantId }, source: "portal_users" };
      }
      if (roleType === "pharmacy") {
        return { user: { authUserId, email, name, role: "pharmacy", avatarUrl, scope: "pharmacy", membershipRole: "pharmacy", homeTenantId }, source: "portal_users" };
      }
      if (["internal_employee", "franchise_owner"].includes(roleType)) {
        return { user: { authUserId, email, name, role: "admin", avatarUrl, scope: "admin", membershipRole: roleType, homeTenantId }, source: "portal_users" };
      }
      if (["franchise_employee", "groomer_partner"].includes(roleType)) {
        return { user: { authUserId, email, name, role: "groomer", avatarUrl, scope: "employee", membershipRole: roleType, homeTenantId }, source: "portal_users" };
      }
      // Unknown portal role → fall through to the other resolvers
    }
  }

  // 2. Tenant memberships (admin / employee scopes)
  if (memberships) {
    // Deactivation must bite (employee audit 2026-10-17): a user whose
    // memberships are ALL suspended has no membership resolution.
    const active = (memberships as any[]).find((m: any) => m.status !== "suspended");
    if (active) {
      const membershipRole = String(active.role || "").toLowerCase();
      const homeTenantId = (active.tenant_id as string | null) || MASTER_TENANT_ID;
      if (MEMBERSHIP_ADMIN_ROLES.includes(membershipRole)) {
        return { user: { authUserId, email, name: nameFromMeta, role: "admin", avatarUrl, scope: "admin", membershipRole, homeTenantId }, source: "tenant_memberships" };
      }
      if (SELLER_ROLES.includes(membershipRole)) {
        return { user: {
          authUserId, email, name: nameFromMeta, role: "admin", avatarUrl, scope: "employee",
          stationName: "Seller — Intake & Concierge", membershipRole, homeTenantId,
        }, source: "tenant_memberships" };
      }
      if (MEMBERSHIP_GROOMER_ROLES.includes(membershipRole)) {
        return { user: { authUserId, email, name: nameFromMeta, role: "groomer", avatarUrl, scope: "employee", membershipRole, homeTenantId }, source: "tenant_memberships" };
      }
      // Unknown staff role → employee/groomer portal by default
      return { user: { authUserId, email, name: nameFromMeta, role: "groomer", avatarUrl, scope: "employee", membershipRole, homeTenantId }, source: "tenant_memberships" };
    }
  }

  // 3. Staff table (fallback employee signal). EMAIL IS THE ASSOCIATION KEY:
  // when a staff row exists for this email but its userId is NULL or points
  // at a stale auth id, the email match associates the sign-in with the
  // salon record and the link self-heals.
  {
    let staffRow = staffById && staffById.length > 0 ? (staffById[0] as any) : null;
    if (!staffRow && email) {
      try {
        const { data: byEmail } = await admin
          .from("staff")
          .select("id, name, role, userId, active")
          .ilike("email", email)
          .not("email", "is", null)
          .limit(1);
        if (byEmail && byEmail.length > 0) {
          staffRow = byEmail[0] as any;
          // Self-heal: bind the row to the signing-in auth user (stale or NULL).
          if (staffRow.userId !== authUserId) {
            try {
              await admin.from("staff").update({ userId: authUserId }).eq("id", staffRow.id);
            } catch { /* heal is best-effort; resolution proceeds */ }
          }
        }
      } catch { /* table may not exist */ }
    }
    // A deactivated staff row is not a sign-in identity (employee audit
    // 2026-10-17): suspension writes staff.active = false, and resolution
    // must honor it instead of resurrecting the person as an employee.
    if (staffRow && (staffRow as any).active === false) staffRow = null;
    if (staffRow) {
      // §4.2 + owner ruling 2026-10-25: 'reception' is not a defined role;
      // map to staff on read (no row rewrites). A reception staff row
      // previously matched SELLER_ROLES and routed to Seller — Intake;
      // it now resolves as staff. SELLER_ROLES itself is byte-identical
      // per the same ruling; its 'reception' element is unreachable here.
      const rawStaffRole = String(staffRow.role || "").toLowerCase();
      const staffRole = rawStaffRole === "reception" ? "staff" : rawStaffRole;
      const name = staffRow.name || nameFromMeta;
      if (SELLER_ROLES.includes(staffRole)) {
        return { user: { authUserId, email, name, role: "admin", avatarUrl, scope: "employee", stationName: "Seller — Intake & Concierge", membershipRole: staffRole }, source: "staff" };
      }
      if (STAFF_ADMIN_ROLES.includes(staffRole)) {
        return { user: { authUserId, email, name, role: "admin", avatarUrl, scope: "admin", membershipRole: staffRole }, source: "staff" };
      }
      return { user: { authUserId, email, name, role: "groomer", avatarUrl, scope: "employee", membershipRole: staffRole }, source: "staff" };
    }
  }

  // 4. Customer portal accounts
  if (customerAccounts && customerAccounts.length > 0) {
    return { user: { authUserId, email, name: nameFromMeta, role: "customer", avatarUrl, scope: "customer", membershipRole: "customer" }, source: "portal_customer_accounts" };
  }

  // 5. Customers linked by userId — with the same email-based self-heal as
  // staff: an existing customer row whose userId is NULL (created at
  // checkout/walk-in before the account existed) is associated by email and
  // the link is repaired on this sign-in.
  {
    let customerRow = customersById && customersById.length > 0 ? (customersById[0] as any) : null;
    if (!customerRow && email) {
      try {
        const { data: byEmail } = await admin
          .from("customers")
          .select("id, firstName, lastName, userId")
          .ilike("email", email)
          .not("email", "is", null)
          .limit(1);
        if (byEmail && byEmail.length > 0) {
          customerRow = byEmail[0] as any;
          if (!customerRow.userId) {
            try {
              await admin.from("customers").update({ userId: authUserId }).eq("id", customerRow.id);
            } catch { /* heal is best-effort */ }
          }
        }
      } catch { /* table may not exist */ }
    }
    if (customerRow) {
      const c = customerRow;
      const name = `${c.firstName || ""} ${c.lastName || ""}`.trim() || nameFromMeta;
      return { user: { authUserId, email, name, role: "customer", avatarUrl, scope: "customer", membershipRole: "customer" }, source: "customers" };
    }
  }

  // 6. Metadata fallback (never grants staff access — customers only)
  const metaRole = String(authUser?.user_metadata?.role || "").toLowerCase();
  if (metaRole === "customer") {
    return { user: { authUserId, email, name: nameFromMeta, role: "customer", avatarUrl, scope: "customer", membershipRole: "customer" }, source: "legacy_cascade" };
  }
  // Auth user with NO provisioning records at all → treat as customer only
  // for the customer/lms doors; staff doors reject them explicitly.
  return { user: { authUserId, email, name: nameFromMeta, role: "customer", avatarUrl, scope: "customer", membershipRole: "unprovisioned" }, source: "legacy_cascade" };
}

/** Compat wrapper: the user alone, without the winning-leg source. */
export async function resolvePortalUserLegacy(authUserId: string): Promise<ResolvedPortalUser | null> {
  const detailed = await resolvePortalUserLegacyDetailed(authUserId);
  return detailed.user;
}


// ---------------------------------------------------------------------------
// Portal validation — the door decides, server-side
// ---------------------------------------------------------------------------
export interface PortalValidationResult {
  ok: boolean;
  user?: ResolvedPortalUser;
  redirectTo?: string;
  error?: string;
}

/** The ORIGINAL repo's routing rule (Serviceportals /api/auth/google):
 *  "DB is source of truth" — the destination comes from the resolved salon
 *  identity, never from the door, a URL param, or anything the user picked. */
export function autoDestination(user: ResolvedPortalUser): string {
  // Seller employees get their OWN portal now (not the admin dashboard).
  if (SELLER_ROLES.includes(String(user.membershipRole || ""))) return "/seller/dashboard";
  if (user.scope === "admin") return "/admin/dashboard";
  if (user.scope === "employee") return "/employee/dashboard";
  // Vet + pharmacy partners (portal_users role_type vet/pharmacy, resolved
  // at step 1b) land in the telemedicine portal under /vet — its layout
  // admits exactly scopes vet | pharmacy | admin. Without this case an
  // activated provider fell through to the customer dashboard and never
  // reached their own portal from the login redirect (onboarding engine
  // activation fix, 2026-10-17). The vet's home is the dashboard; the
  // pharmacy partner's home is its own workbench (§16.2 queue) — landing
  // a pharmacy on the vet dashboard put them in another role's home
  // (pharmacy phase-1 door fix, 2026-10-25).
  if (user.scope === "vet") return "/vet/dashboard";
  if (user.scope === "pharmacy") return "/vet/pharmacy";
  if (user.scope === "ads") return "/ads";
  if (user.scope === "affiliate") return "/affiliate/dashboard";
  return "/customer/dashboard";
}

/** The grants this identity holds, as a checkable list — the resolved
 *  (or signed) grant set when present, else the primary identity alone
 *  (sessions minted before grant sets shipped carry no set). */
function heldGrants(user: ResolvedPortalUser): IdentityGrant[] {
  if (user.grants && user.grants.length > 0) return user.grants;
  return [
    {
      scope: user.scope,
      role: user.role,
      membershipRole: user.membershipRole,
      tenantId: user.tenantId ?? user.homeTenantId ?? null,
      displayName: user.displayName ?? undefined,
      stationName: user.stationName ?? undefined,
    },
  ];
}

/** The identity re-primaried to one of its held grants — the same
 *  construction /api/auth/switch signs, so a door admission through a
 *  non-primary grant and a manual switch produce identical sessions. */
function asGrant(user: ResolvedPortalUser, grant: IdentityGrant): ResolvedPortalUser {
  return {
    ...user,
    scope: grant.scope,
    role: grant.role,
    membershipRole: grant.membershipRole,
    tenantId: grant.tenantId ?? null,
    displayName: grant.displayName ?? user.displayName,
    stationName: grant.stationName ?? null,
    homeTenantId: grant.tenantId ?? undefined,
    grants: user.grants,
    activeGrantId: grant.id,
  };
}

const grantAdmitsAdmin = (g: IdentityGrant): boolean => g.scope === "admin";
const grantAdmitsGroomer = (g: IdentityGrant): boolean =>
  g.scope === "employee" && g.role === "groomer";
const grantAdmitsSeller = (g: IdentityGrant): boolean =>
  g.scope === "seller" ||
  (g.scope === "employee" && SELLER_ROLES.includes(String(g.membershipRole || "")));
const grantAdmitsLms = (g: IdentityGrant): boolean =>
  g.role === "customer" ||
  (g.scope === "employee" && g.role === "groomer") ||
  SELLER_ROLES.includes(String(g.membershipRole || ""));

export function validatePortalAccess(portal: PortalId, user: ResolvedPortalUser): PortalValidationResult {
  const def = PORTALS[portal];

  // The owner bypasses door matching: a platform admin / admin-scope user
  // is admitted at EVERY door of their own salon, landing on that door's
  // destination. Without this, the owner's successful sign-in resolves to
  // scope "admin" (platform_admins resolves first), the staff-door cases
  // below deny anyone who is not scope "employee", and the callback drops
  // the owner back on the sign-in page with a live session already set.
  // Unknown or unauthorized people never resolve to scope "admin", so the
  // salon gate is untouched.
  if (user.scope === "admin") {
    return { ok: true, user, redirectTo: def.destination };
  }

  // Grant-set admission (owner ruling 2026-10-21: ONE identity, every
  // portal an adjoined grant). The primary identity is grants[0] by
  // precedence — but a door belongs to ANY grant the identity holds: a
  // seller is granted customer + seller, an employee customer +
  // employee. Judging only the primary denied legitimate holders whose
  // precedence put another portal first. When a held grant admits where
  // the primary does not, the returned user is re-primaried to that
  // grant, so the session minted at this door IS this portal's identity.
  const grants = heldGrants(user);
  const admitting = (pred: (g: IdentityGrant) => boolean) => grants.find(pred);

  switch (portal) {
    case "admin": {
      const g = admitting(grantAdmitsAdmin);
      if (g) return { ok: true, user: asGrant(user, g), redirectTo: def.destination };
      if (SELLER_ROLES.includes(String(user.membershipRole || ""))) {
        return { ok: false, error: "This account is registered for Seller access. Use the Seller sign-in page." };
      }
      if (user.scope === "employee") {
        return { ok: false, error: "No admin account found for this email. Contact your admin." };
      }
      return { ok: false, error: "This email is registered as a customer account. Use the Customer sign-in page." };
    }
    case "groomer": {
      if (user.scope === "employee" && user.role === "groomer") {
        return { ok: true, user, redirectTo: def.destination };
      }
      const g = admitting(grantAdmitsGroomer);
      if (g) return { ok: true, user: asGrant(user, g), redirectTo: def.destination };
      if (SELLER_ROLES.includes(String(user.membershipRole || ""))) {
        return { ok: false, error: "This account is registered for Seller access. Use the Seller sign-in page." };
      }
      return { ok: false, error: "No employee account found for this email. Contact your admin." };
    }
    case "seller": {
      // Scope "seller" IS the seller identity — the resolver's
      // authoritative seller leg (portal_users role_type "seller") and
      // seller grants both produce it. This case previously had no
      // admission for it at all: a true seller was told "No seller
      // account found for this email" at their own door, and the seller
      // shell's session gate denied them identically — the seller
      // portal admitted only admins (owner bypass) and seller-ROLE
      // staff.
      if (user.scope === "seller") {
        return { ok: true, user, redirectTo: def.destination };
      }
      if (user.scope === "employee" && SELLER_ROLES.includes(String(user.membershipRole || ""))) {
        return { ok: true, user, redirectTo: def.destination };
      }
      const g = admitting(grantAdmitsSeller);
      if (g) return { ok: true, user: asGrant(user, g), redirectTo: def.destination };
      if (user.scope === "employee") {
        return { ok: false, error: "This account is registered for the Employee portal. Use the Employee sign-in page." };
      }
      return { ok: false, error: "No seller account found for this email. Contact your admin." };
    }
    case "customer": {
      // The customer portal is EVERY signed-in person's personal space.
      // "The shopper, the learner, the booker are all the same person" — and
      // an employee or the owner is also somebody's pet parent: their own
      // dogs, bookings, and orders live here under their own email, exactly
      // like everyone else's. Their WORK console is a separate destination
      // they reach through its own door — it never replaces their personal
      // one. No role is barred from being a customer of the salon.
      return { ok: true, user, redirectTo: def.destination };
    }
    case "lms": {
      // LMS is self-serve within managed accounts — customers AND staff land
      // on the Learning Center dashboard. Each signed-in role gets its own
      // sidebar identity inside the /learn portal.
      if (user.role === "customer") return { ok: true, user, redirectTo: def.destination };
      if (user.scope === "employee" && user.role === "groomer") return { ok: true, user, redirectTo: def.destination };
      if (SELLER_ROLES.includes(String(user.membershipRole || ""))) return { ok: true, user, redirectTo: def.destination };
      const g = admitting(grantAdmitsLms);
      if (g) return { ok: true, user: asGrant(user, g), redirectTo: def.destination };
      return { ok: false, error: "No account found for this email." };
    }
  }
}

// ---------------------------------------------------------------------------
// Signed session cookie (pawz_session)
// ---------------------------------------------------------------------------
const COOKIE_NAME = "pawz_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function secret(): string {
  // HMAC key — the service role key never leaves the server.
  // (Defect census, Class C): the printed dev-secret fallback that lived
  // here meant a deployment missing SUPABASE_SERVICE_ROLE_KEY signed its
  // session cookies with a key anyone can read in source — sessions
  // forgeable by construction. Missing env throws, named, at use.
  if (!SERVICE_KEY) {
    throw new Error(
      "SESSION_SECRET_NOT_CONFIGURED: SUPABASE_SERVICE_ROLE_KEY is not set",
    );
  }
  return SERVICE_KEY;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

export interface SessionPayload {
  sub: string;
  email: string;
  name: string;
  role: PortalRole;
  stationName?: string | null;
  avatarUrl?: string;
  scope: string;
  /** raw membership role — owner | admin | platform_admin | manager |
   *  groomer | seller | staff | customer. Carried so the seller
   *  portal can identify a seller employee (vs a real admin). */
  membershipRole?: string;
  /** The identity's home tenant (see ResolvedPortalUser.homeTenantId).
   *  Signed with the rest of the payload, so the sync admin data layer
   *  can trust it as the caller's default tenant. Sessions minted
   *  before this claim existed simply lack it and fall back as before. */
  homeTenantId?: string;
  /** The identity's full grant set, signed with the session so portal
   *  doors + the account switcher never re-resolve against the database. */
  grants?: IdentityGrant[];
  /** M5: the ONE grant active in this session (DOCX §2.5 CONTEXT) —
   *  the identity_grants.id the session is primaried to. Readers use
   *  activeGrant() to resolve it; portal-session / switch re-validate
   *  it against live grants so a revoked grant closes its door. */
  activeGrantId?: string;
  /** K1: the impersonation mark (see ResolvedPortalUser.impersonation). */
  impersonation?: ImpersonationClaim;
  exp: number; // epoch seconds
}

export function signSession(user: ResolvedPortalUser, ttlSeconds?: number): string {
  const payload: SessionPayload = {
    sub: user.authUserId,
    email: user.email,
    name: user.name,
    role: user.role,
    stationName: user.stationName,
    avatarUrl: user.avatarUrl,
    scope: user.scope,
    membershipRole: user.membershipRole,
    homeTenantId: user.homeTenantId,
    grants: user.grants,
    // M5: the session carries the ONE active grant — the primaried
    // grant's id when known, else the id of the grant matching the
    // session's scope, else the primary grant's id.
    activeGrantId:
      user.activeGrantId ??
      user.grants?.find((g) => g.scope === user.scope)?.id ??
      user.grants?.[0]?.id,
    impersonation: user.impersonation,
    exp: Math.floor(Date.now() / 1000) + (ttlSeconds ?? SESSION_TTL_SECONDS),
  };
  const body = b64url(JSON.stringify(payload));
  const mac = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, mac] = parts;
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  try {
    const a = Buffer.from(mac);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf-8")) as SessionPayload;
    if (!payload?.sub || !payload?.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function sessionFromPayload(p: SessionPayload): ResolvedPortalUser {
  return {
    authUserId: p.sub,
    email: p.email,
    name: p.name,
    role: p.role,
    stationName: p.stationName,
    avatarUrl: p.avatarUrl,
    scope: (p.scope as any) || "customer",
    membershipRole: p.membershipRole,
    homeTenantId: p.homeTenantId,
    grants: p.grants,
    activeGrantId: p.activeGrantId,
    impersonation: p.impersonation,
  };
}

export function sessionCookieOptions(reqHost?: string | null) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    ...cookieDomainForHost(reqHost),
  };
}

// ---------------------------------------------------------------------------
// Apex ↔ www cookie continuity (THE production sign-in killer, fixed)
// ---------------------------------------------------------------------------
// The registered Google redirect URI is the APEX (https://www.aapawz.com/...),
// but the platform 308-redirects the apex to https://www.aapawz.com — so a
// flow that starts on one host always finishes on the other. Host-only
// cookies (no Domain attribute) set by the initiator on the apex were
// INVISIBLE to the callback on www: the browser-binding guard failed, and
// the callback silently bounced the owner back to the login page after they
// had authorized at Google (oauth_states row consumed, no google_sub linked —
// 2026-09-17 11:53 UTC production incident).
//
// Fix: on the salon's own hosts, issue auth cookies with Domain=.aapawz.com
// so they are shared across apex and www. On every other host (localhost,
// sandbox previews) NO domain is emitted — a Domain that is not a suffix of
// the current host is rejected by the browser, so this stays safe everywhere.
const SITE_COOKIE_DOMAIN = ".aapawz.com";

export function cookieDomainForHost(reqHost?: string | null): { domain?: string } {
  const host = (reqHost || "").split(":")[0].trim().toLowerCase();
  if (host === "aapawz.com" || host.endsWith(".aapawz.com")) {
    return { domain: SITE_COOKIE_DOMAIN };
  }
  return {};
}

/** Best-effort public host of the current request, for cookie domainning.
 *  Prefers X-Forwarded-Host (the real browser host behind any gateway),
 *  falls back to the URL-level host. */
export function requestHost(req: { headers: { get(name: string): string | null }; nextUrl?: { host: string } }): string | null {
  const xfh = req.headers.get("x-forwarded-host");
  if (xfh) return xfh.split(",")[0].trim().toLowerCase() || null;
  if (req.nextUrl?.host) return req.nextUrl.host.toLowerCase();
  return null;
}

export const SESSION_COOKIE_NAME = COOKIE_NAME;

// ---------------------------------------------------------------------------
// Google OAuth state (signed, server-side stored, single-use)
// ---------------------------------------------------------------------------
export interface OAuthStateRow {
  nonce: string;
  portal: PortalId;
  redirectTo: string;
  /** The redirect_uri sent to Google for THIS flow (origin carried through
   *  the signed state so the callback exchanges against the exact same URI,
   *  even when a gateway rewrites the Host header it sees). */
  redirectUri?: string | null;
  /** For relay flows: the preview origin the browser is actually on. Google
   *  sends the browser to the registered redirect_uri (production); that
   *  deployment relays it back here with the code + state untouched, and
   *  THIS origin's callback finishes the flow and hosts the session. */
  returnOrigin?: string | null;
  /** SHA-256 hex of the pawz_oauth_b cookie issued by the start route
   *  (login-CSRF binding — see OAUTH_BROWSER_COOKIE). */
  browserHash?: string | null;
  expiresAt: string; // ISO
  used: boolean;
}

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function signStateNonce(nonce: string): string {
  const mac = createHmac("sha256", secret()).update(nonce).digest("base64url");
  return `${nonce}.${mac}`;
}

export function verifyStateSignature(state: string | null | undefined): string | null {
  if (!state) return null;
  const parts = state.split(".");
  if (parts.length !== 2) return null;
  const [nonce, mac] = parts;
  const expected = createHmac("sha256", secret()).update(nonce).digest("base64url");
  try {
    const a = Buffer.from(mac);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return nonce;
  } catch {
    return null;
  }
}

/** Creates a single-use OAuth state row in public.oauth_states (service-role). */
export async function createOAuthState(
  portal: PortalId,
  redirectTo: string,
  redirectUri?: string,
  returnOrigin?: string | null,
  browserHash?: string | null,
): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  // Housekeeping: states are single-use and short-lived; sweep rows that have
  // been dead for over a day so the table never grows unboundedly. Best-effort.
  try {
    await admin.from("oauth_states").delete().lt("expires_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  } catch { /* hygiene is best-effort */ }
  const nonce = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS).toISOString();
  const { error } = await admin
    .from("oauth_states")
    .insert({ nonce, portal, redirect_to: redirectTo, redirect_uri: redirectUri || null, return_origin: returnOrigin || null, browser_hash: browserHash || null, expires_at: expiresAt, used: false });
  if (error) {
    console.error("[pawz-auth] createOAuthState:", error.message);
    return null;
  }
  return signStateNonce(nonce);
}

/** Maps a raw oauth_states row to the typed shape (no consumption). */
function mapStateRow(row: any): OAuthStateRow | null {
  const portal = row.portal as PortalId;
  if (!PORTALS[portal]) return null;
  return {
    nonce: row.nonce,
    portal,
    redirectTo: row.redirect_to || PORTALS[portal].destination,
    redirectUri: row.redirect_uri || null,
    returnOrigin: row.return_origin || null,
    browserHash: row.browser_hash || null,
    expiresAt: row.expires_at,
    used: Boolean(row.used),
  };
}

const OAUTH_STATE_COLUMNS = "nonce, portal, redirect_to, redirect_uri, return_origin, browser_hash, expires_at, used";

/** Verifies the signed state and reads its row WITHOUT consuming it — used
 *  by the callback to decide whether this flow belongs to another origin
 *  (relay) before anything is marked used. */
export async function peekOAuthState(state: string | null | undefined): Promise<OAuthStateRow | null> {
  const nonce = verifyStateSignature(state);
  if (!nonce) return null;
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const { data: rows, error } = await admin
    .from("oauth_states")
    .select(OAUTH_STATE_COLUMNS)
    .eq("nonce", nonce)
    .limit(1);
  if (error || !rows || rows.length === 0) return null;
  const row = mapStateRow(rows[0]);
  if (!row) return null;
  if (row.used) return null;
  if (new Date(row.expiresAt).getTime() < Date.now()) return null;
  return row;
}

/** Verifies + consumes a state value. Returns the row, or null on any failure. */
export async function consumeOAuthState(state: string | null | undefined): Promise<OAuthStateRow | null> {
  const nonce = verifyStateSignature(state);
  if (!nonce) return null;
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const { data: rows, error } = await admin
    .from("oauth_states")
    .select(OAUTH_STATE_COLUMNS)
    .eq("nonce", nonce)
    .limit(1);
  if (error || !rows || rows.length === 0) return null;

  const row = mapStateRow(rows[0]);
  if (!row) return null;
  if (row.used) return null; // replay — reject
  if (new Date(row.expiresAt).getTime() < Date.now()) return null; // expired

  // Mark used immediately (single-use). If the update fails, reject.
  const { error: updateError } = await admin.from("oauth_states").update({ used: true }).eq("nonce", nonce).eq("used", false);
  if (updateError) {
    // Raced with another callback — treat as replay.
    return null;
  }

  return { ...row, used: true };
}

// ---------------------------------------------------------------------------
// Google OAuth helpers
// ---------------------------------------------------------------------------
export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function googleAuthUrl(state: string, redirectUri: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || "",
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "select_account",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
  emailVerified?: boolean;
}

export async function exchangeGoogleCode(code: string, redirectUri: string): Promise<{ profile: GoogleProfile | null; error?: string }> {
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenData: any = await tokenRes.json();
    if (!tokenRes.ok) {
      return { profile: null, error: tokenData?.error_description || tokenData?.error || "Google token exchange failed." };
    }
    // The id_token came directly from Google's token endpoint over TLS —
    // decoding the payload (no local signature check needed) is standard.
    const idToken = tokenData.id_token as string | undefined;
    if (!idToken) return { profile: null, error: "Google response did not include an identity token." };
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf-8")) as any;
    if (!payload?.sub || !payload?.email) {
      return { profile: null, error: "Google identity token is missing an email." };
    }
    return {
      profile: {
        sub: String(payload.sub),
        email: String(payload.email).toLowerCase(),
        name: payload.name,
        picture: payload.picture,
        emailVerified: payload.email_verified !== false,
      },
    };
  } catch (e: any) {
    return { profile: null, error: e?.message || "Google token exchange failed." };
  }
}

export async function findAuthUserByEmail(admin: SupabaseClient, email: string) {
  // Primary path: O(1) RPC against auth.users (migration 0008). This is the
  // reliable lookup — the paginated listUsers call below is capped at 4000
  // users and is rate-limited, so on a busy tenant it silently returned null
  // for an existing user and the callback bounced them to the door.
  try {
    const { data, error } = await admin
      .rpc("get_auth_user_by_email", { p_email: email });
    if (error) {
      console.error("[pawz-auth] get_auth_user_by_email RPC error:", error.message);
    } else if (data && data.length > 0) {
      const row = data[0] as any;
      return {
        id: row.id,
        email: row.email,
        user_metadata: row.raw_user_meta_data || {},
        identities: [],
        created_at: row.created_at,
        last_sign_in_at: row.last_sign_in_at,
      } as any;
    }
    // RPC resolved cleanly with no rows → genuinely no user. Skip the
    // paginated fallback (it would return null too).
    if (!error) return null;
  } catch (e: any) {
    console.error("[pawz-auth] get_auth_user_by_email RPC threw:", e?.message || e);
  }

  // Fallback: paginated listUsers (only if the RPC is missing — e.g. the
  // migration hasn't been applied yet on this environment). Capped at 4000
  // users; the RPC above is the real fix.
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const users = data?.users || [];
    const found = users.find((u: any) => (u.email || "").toLowerCase() === email.toLowerCase());
    if (found) return found as any;
    if (users.length < 200 || page > 20) return null;
    page += 1;
  }
}

export function googleIdentityLinked(user: any): boolean {
  const identities = user?.identities || [];
  if (identities.some((i: any) => i.provider === "google")) return true;
  const meta = user?.user_metadata || {};
  return Boolean(meta.google_sub);
}
