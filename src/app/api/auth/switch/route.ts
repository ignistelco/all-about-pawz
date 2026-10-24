import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  autoDestination,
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
// POST /api/auth/switch  { scope: "admin" | "employee" | "customer" |
//                            "seller" | "vet" | "telemed" | "pharmacy" }
// ("telemed" is accepted as the alias of the "vet" grant — the grant
// vocabulary is "vet"; clients using either word reach the same grant.)
//
// ONE identity, many portals (owner ruling 2026-10-21). The signed session
// carries the identity's full grant set (public.identity_grants); switching
// re-primaries the session to the chosen grant and re-signs the cookie, so
// every existing door check sees the identity AS that portal — no door code
// changes. A scope the identity does not hold is refused server-side; the
// client can ask, the grants decide.
// ============================================================================

const SWITCHABLE = ["admin", "employee", "customer", "seller", "vet", "telemed", "pharmacy", "ads"] as const;

export async function POST(req: NextRequest) {
  const cookieStore = await cookies();
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!payload) {
    return NextResponse.json({ success: false, error: "Not signed in." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { scope?: string } | null;
  const scope = String(body?.scope || "");
  if (!SWITCHABLE.includes(scope as (typeof SWITCHABLE)[number])) {
    return NextResponse.json({ success: false, error: "Unknown portal." }, { status: 400 });
  }

  let user: ResolvedPortalUser = sessionFromPayload(payload);
  let grants: IdentityGrant[] = user.grants ?? [];

  // Sessions issued before grants shipped carry no set — resolve once and
  // the re-signed cookie below migrates them.
  if (grants.length === 0) {
    const resolved = await resolvePortalUser(user.authUserId);
    if (resolved) {
      user = resolved;
      grants = resolved.grants ?? [];
    }
  }

  const grant =
    grants.find((g) => g.scope === scope) ??
    // "telemed" names the portal, "vet" names the grant — same door.
    (scope === "telemed" ? grants.find((g) => g.scope === "vet") : undefined);
  if (!grant) {
    return NextResponse.json(
      { success: false, error: "This identity does not hold that portal." },
      { status: 403 },
    );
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
  };

  cookieStore.set(SESSION_COOKIE_NAME, signSession(switched), sessionCookieOptions(requestHost(req)));

  return NextResponse.json({
    success: true,
    redirectTo: autoDestination(switched),
    activeScope: switched.scope,
    grants: grants.map((g) => ({ scope: g.scope, role: g.role })),
  });
}
