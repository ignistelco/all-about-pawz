import "server-only"
import { cookies } from "next/headers"
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  sessionFromPayload,
} from "@/lib/pawz-auth"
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
