import "server-only"
import { cookies } from "next/headers"
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  sessionFromPayload,
  resolvePortalUser,
  supabaseConfigured,
  type ResolvedPortalUser,
} from "@/lib/pawz-auth"
import { createServerSupabase } from "@/lib/auth/server"
import {
  resolveTelemedIdentity,
  type TelemedIdentity,
} from "@/lib/telemedicine/customer"

// Session resolution for the §19 customer telemedicine API — the same
// pawz-auth cookie pattern the other /api/customer/** routes use. No auth
// logic changes: read the session, resolve the caller's own records.
export async function telemedSession(): Promise<{
  user: { email?: string | null; authUserId?: string | null } | null
  identity: TelemedIdentity | null
}> {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  const user = payload ? sessionFromPayload(payload) : null
  if (!user || !user.email) return { user: null, identity: null }
  const identity = await resolveTelemedIdentity(user as any)
  return { user: user as any, identity }
}

// ---------------------------------------------------------------------------
// Staff session for the §9 tele-triage queue (the vet/staff face). The
// telemedicine portal's working scopes — admin, employee, vet — resolve
// through the existing portal identity (resolvePortalUser): the signed
// portal cookie carries its result; the Supabase SSR session falls back
// to resolving it live, the same two paths sessionForPortal walks.
// Customer / seller / pharmacy scopes do not work the triage queue.
// ---------------------------------------------------------------------------
const TRIAGE_STAFF_SCOPES = new Set(["admin", "employee", "vet"])

export async function telemedStaffSession(): Promise<ResolvedPortalUser | null> {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  let resolved: ResolvedPortalUser | null = null
  if (payload) {
    resolved = sessionFromPayload(payload)
  } else if (supabaseConfigured()) {
    const supabase = await createServerSupabase()
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (session?.user?.id) {
      resolved = await resolvePortalUser(session.user.id)
    }
  }
  if (!resolved) return null
  return TRIAGE_STAFF_SCOPES.has(resolved.scope) ? resolved : null
}
