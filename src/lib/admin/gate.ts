import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { isAdmin } from "@/lib/auth/server"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"

// Gate for the admin data APIs (/api/admin/*).
//
// Access is granted when EITHER:
//   1. the caller is signed in via Supabase Auth and passes isAdmin()
//      (admin status comes from Supabase), or
//   2. the caller carries the server-signed portal session cookie
//      (pawz_session, HMAC-SHA256 with the service-role key) resolving to
//      an admin — this is the session a GOOGLE sign-in receives: the OAuth
//      callback hosts its own cookie and never creates Supabase SSR
//      cookies, so without this path every /api/admin/* call after Google
//      sign-in returned 401. The HMAC verification is server-side (unforgeable without the key), or
//   3. ALLOW_OPEN_ADMIN_API=1 is set in the environment — a local
//      development convenience flag (.env is gitignored, so it never
//      reaches production).
async function isPortalAdmin(): Promise<boolean> {
  try {
    const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value
    const payload = verifySessionToken(token)
    if (!payload) return false
    if (payload.role !== "admin" || payload.scope !== "admin") return false
    return true
  } catch {
    return false
  }
}

export async function requireAdminApi(): Promise<NextResponse | null> {
  // Dev-only convenience: the open-API flag is honored OUTSIDE production
  // only, so a stray env var on the host can never disable the admin gate
  // where it actually matters.
  if (process.env.ALLOW_OPEN_ADMIN_API === "1" && process.env.NODE_ENV !== "production") return null
  try {
    // Impersonation isolation: while a MARKED impersonation session is
    // the live pawz_session, it is the governing credential for this
    // gate. The admin of record's own sign-in artifacts — the Supabase
    // auth cookie the same browser still holds — must not silently
    // re-confer admin API access, or the entered session is scoped in
    // name only (verified live 2026-10-25: an impersonated groomer
    // session read the admin impersonation oversight list through the
    // leftover Supabase cookie; the same session carrying only the
    // marked pawz token was correctly refused). A marked session whose
    // target grant is itself admin still passes via the portal leg.
    const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
    if (payload?.impersonation) {
      if (await isPortalAdmin()) return null
      return NextResponse.json({ error: "Admin sign-in required." }, { status: 401 })
    }
    if (await isAdmin()) return null
    if (await isPortalAdmin()) return null
    return NextResponse.json({ error: "Admin sign-in required." }, { status: 401 })
  } catch (e) {
    return NextResponse.json(
      { error: `Auth check failed: ${e instanceof Error ? e.message : "unknown"}` },
      { status: 500 },
    )
  }
}
