import { sessionForPortal } from "@/lib/portal-session-scope";

// ============================================================================
// employeeUserId — WHO is calling an /api/employee route?
//
// The portal session is the authority: when a groomer-portal session cookie
// is present, the caller's identity is the session's auth user id and any
// client-sent user_id is ignored (a client can display another id, it can
// never BECOME another id). The portal's own client sends exactly the
// session user's id (portal-session returns id = authUserId), so this is a
// no-op for honest traffic.
//
// When no session resolves (internal tooling), the client-sent id is used
// as before — the per-route staff + assignment checks still apply, so an
// employee only ever touches appointments assigned to their own staff row.
// ============================================================================
export async function employeeUserId(paramUserId?: string | null): Promise<string | null> {
  try {
    const { user } = await sessionForPortal("groomer");
    if (user?.authUserId) return user.authUserId;
  } catch {
    /* fall through to the client-sent id */
  }
  return paramUserId || null;
}
