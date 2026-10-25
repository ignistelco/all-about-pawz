import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  autoDestination,
  doorsForUser,
  isGrantDoorScope,
  refreshSessionGrants,
  requestHost,
  resolvePortalUser,
  sessionCookieOptions,
  sessionFromPayload,
  SESSION_COOKIE_NAME,
  signSession,
  verifySessionToken,
  type IdentityGrant,
  type ResolvedPortalUser,
} from "@/lib/pawz-auth";

// ============================================================================
// POST /api/auth/switch  { scope }
// M5 (DOCX §7.6 — one door, one switcher): the door list IS the grant
// list. There is no hardcoded SWITCHABLE table anymore — the authority
// is the identity's LIVE identity_grants rows, re-read on every switch
// (refreshSessionGrants), so a grant revoked since the session was
// minted is refused here even though the signed cookie still names it.
//
// Aliases (portal word → grant scope, same pattern as before):
//   "telemed" → vet grant, destination /vet/dashboard
//   "teach"   → vet grant, destination /vet/teach — Teach rides the
//               vet grant with a teach lens (see doorsForUser's
//               header in lib/pawz-auth); it is not its own scope.
//               The teach AUTHORIZATION itself stays in
//               /api/vet/teach/access (instructor / vet / contributor);
//               this switch only re-primaries the session to the vet
//               grant and lands on the Teach studio. A vet-grant
//               holder who may not author still lands on /vet/teach
//               and is refused there by that gate, never here by a
//               scope the identity does not hold.
//
// Refusals (preserved from before M5):
//   unknown scope word → 400; held-grant lookup misses → 403.
// An impersonation session NEVER switches: it is scoped to the
// target grant only (DOCX §7.6 + K1), and switching would be the
// one move that could widen it toward the admin's own grants.
// ============================================================================

// Portal words the switcher accepts that are not themselves grant
// scopes: each maps to the grant scope it re-primaries to and the
// destination it lands on (autoDestination covers the plain scopes).
const SWITCH_ALIASES: Record<string, { grantScope: string; destination: string }> = {
  telemed: { grantScope: "vet", destination: "/vet/dashboard" },
  teach: { grantScope: "vet", destination: "/vet/teach" },
};

export async function POST(req: NextRequest) {
  const cookieStore = await cookies();
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!payload) {
    return NextResponse.json({ success: false, error: "Not signed in." }, { status: 401 });
  }

  // An impersonated session is scoped to the target grant only — it
  // cannot switch portals at all, not even among the target's grants.
  if (payload.impersonation) {
    return NextResponse.json(
      { success: false, error: "An impersonation session cannot switch portals — it is scoped to the target grant only." },
      { status: 403 },
    );
  }

  const body = (await req.json().catch(() => null)) as { scope?: string } | null;
  const scope = String(body?.scope || "");
  const alias = SWITCH_ALIASES[scope];
  const grantScope = alias?.grantScope ?? scope;

  let user: ResolvedPortalUser = sessionFromPayload(payload);
  // Live grants are the authority, not the signed set: a revoked grant
  // must refuse here even on a session minted before the revocation.
  // On a live-read failure the signed set stands (availability over a
  // stale-door window during a DB outage — same rule as portal-session).
  const refreshed = await refreshSessionGrants(user).catch(() => null);
  if (refreshed) user = refreshed;
  let grants: IdentityGrant[] = user.grants ?? [];

  // Sessions minted before grants shipped carry no set — resolve once
  // and the re-signed cookie below migrates them.
  if (grants.length === 0) {
    const resolved = await resolvePortalUser(user.authUserId);
    if (resolved) {
      user = resolved;
      grants = resolved.grants ?? [];
    }
  }

  let grant = grants.find((g) => g.scope === grantScope);
  // A known door word with no held grant is a 403 (unheld scope
  // refused); a word that is no door at all is a 400. The door
  // vocabulary is the grant-door renderer, not a hardcoded list.
  const knownDoor = isGrantDoorScope(grantScope) || Boolean(alias);
  if (!grant) {
    if (!knownDoor) {
      return NextResponse.json({ success: false, error: "Unknown portal." }, { status: 400 });
    }
    return NextResponse.json(
      { success: false, error: "This identity does not hold that portal." },
      { status: 403 },
    );
  }

  // A grant minted without an id (legacy write-back before M5) cannot
  // become the session's active_grant_id — resolve once to get it.
  if (!grant.id) {
    const resolved = await resolvePortalUser(user.authUserId);
    const live = resolved?.grants?.find((g) => g.scope === grantScope);
    if (live?.id) {
      grant = live;
      grants = resolved?.grants ?? grants;
    }
  }

  const switched: ResolvedPortalUser = {
    ...user,
    scope: grant.scope,
    role: grant.role,
    membershipRole: grant.membershipRole,
    tenantId: grant.tenantId ?? null,
    displayName: grant.displayName ?? user.displayName,
    stationName: grant.stationName ?? null,
    homeTenantId: grant.scope === "admin" ? undefined : (grant.tenantId ?? undefined),
    grants,
    activeGrantId: grant.id,
  };

  cookieStore.set(SESSION_COOKIE_NAME, signSession(switched), sessionCookieOptions(requestHost(req)));

  return NextResponse.json({
    success: true,
    redirectTo: alias?.destination ?? autoDestination(switched),
    activeScope: switched.scope,
    active_grant_id: switched.activeGrantId ?? null,
    grants: grants.map((g) => ({ id: g.id ?? null, scope: g.scope, role: g.role })),
    doors: doorsForUser(switched),
  });
}
