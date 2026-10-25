import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  activeGrant,
  doorsForUser,
  refreshSessionGrants,
  requestHost,
  ResolvedPortalUser,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  sessionFromPayload,
  signSession,
  verifySessionToken,
  resolvePortalUser,
  supabaseConfigured,
} from "@/lib/pawz-auth";
import { createServerSupabase } from "@/lib/auth/server";
import { inFlightApplicationForUser } from "@/lib/onboarding/application-status";

// ============================================================================
// GET /api/auth/portal-session
// Returns the signed-in portal user for store rehydration (the Zustand store
// is a cache; this cookie-backed endpoint is the source of truth). Prefers
// the pawz_session cookie; falls back to the Supabase SSR session so users
// who signed in through the site's own flows still resolve.
//
// M5 (DOCX §7.6): the session carries active_grant_id (the ONE grant
// active in the session, DOCX §2.5 CONTEXT) and the door list IS the
// grant list — `doors` is rendered from the identity's LIVE
// identity_grants rows (refreshSessionGrants), not from the signed
// cookie alone, so a revoked grant closes its door without waiting
// for re-login: when the carried active grant is no longer live, the
// session re-primaries to the live primary grant and the re-signed
// cookie is set on this response. On a live-read failure the signed
// set stands (availability over a stale-door window during a DB
// outage). Impersonation sessions report only their target grant's
// door — never the admin's doors.
//
// NEVER cached: the answer is a function of the request's cookie, so it is
// served with Cache-Control: no-store. (A heuristically-cached logged-out
// answer previously survived sign-in in the browser HTTP cache and bounced
// the user back to the door — this header is what kills that.)
// ============================================================================

function sessionJson(body: Record<string, unknown>): NextResponse {
  const res = NextResponse.json(body);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

function userJson(user: ResolvedPortalUser, application: unknown) {
  // An impersonation session's doors are the target grant's door only.
  const doors = user.impersonation
    ? doorsForUser(user).filter((d) => d.scope === activeGrant(user).scope)
    : doorsForUser(user);
  return {
    id: user.authUserId,
    name: user.name,
    email: user.email,
    role: user.role,
    stationName: user.stationName,
    avatarUrl: user.avatarUrl,
    membershipRole: user.membershipRole,
    scope: user.scope,
    active_grant_id: activeGrant(user).id ?? user.activeGrantId ?? null,
    grants: (user.grants ?? []).map((g) => ({ id: g.id ?? null, scope: g.scope, role: g.role })),
    doors,
    // The slide-out's switcher slot, during an application: the
    // in-flight application's live status (additive — null when
    // the person has no open application; on approval the earned
    // context replaces it via membershipRole above).
    application,
  };
}

export async function GET(req: NextRequest) {
  try {
    // 1. Signed portal session cookie
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const payload = verifySessionToken(token);
    if (payload) {
      let user = sessionFromPayload(payload);
      // Live-grant refresh (M5): doors from live rows; a revoked
      // active grant re-primaries the session to the live primary.
      const refreshed = await refreshSessionGrants(user).catch(() => null);
      if (refreshed) user = refreshed;
      const application = await inFlightApplicationForUser(user.authUserId);
      const res = sessionJson({ user: userJson(user, application) });
      // The re-primary must stick: when the live refresh moved the
      // active grant (revocation) or minted one for a pre-M5 session,
      // re-sign the cookie with the live grant set.
      if (refreshed && refreshed.activeGrantId !== payload.activeGrantId) {
        res.cookies.set(
          SESSION_COOKIE_NAME,
          signSession(refreshed),
          sessionCookieOptions(requestHost(req)),
        );
      }
      return res;
    }

    // 2. Supabase SSR session fallback
    if (supabaseConfigured()) {
      const supabase = await createServerSupabase();
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id) {
        const resolved: ResolvedPortalUser | null = await resolvePortalUser(session.user.id);
        if (resolved) {
          return sessionJson({
            user: userJson(resolved, await inFlightApplicationForUser(resolved.authUserId)),
          });
        }
      }
    }

    return sessionJson({ user: null });
  } catch (err: any) {
    console.error("[GET /api/auth/portal-session]", err);
    return sessionJson({ user: null });
  }
}
