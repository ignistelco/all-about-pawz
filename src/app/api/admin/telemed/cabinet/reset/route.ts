import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { requireModuleApi } from "@/lib/admin/modules"
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  sessionFromPayload,
} from "@/lib/pawz-auth"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { adminResetCabinetCredentials } from "@/lib/telemedicine/cabinet"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/telemed/cabinet/reset — the lost-phone / lost-PIN path.
// Deletes the user's cabinet credentials (PIN + authenticator), revokes
// live unlocks and pending challenges, and audits the act
// (cabinet.admin_reset, actor_type 'admin'). The user re-enrolls from
// the cabinet face; until the authenticator is re-enrolled, downloads
// refuse and any new device's first unlock demands enrollment again.
// ============================================================================

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as
    | { authUserId?: string }
    | null
  if (!body?.authUserId) {
    return NextResponse.json(
      { error: "authUserId is required." },
      { status: 400 },
    )
  }
  let adminAuthUserId: string | null = null
  try {
    const payload = verifySessionToken(
      (await cookies()).get(SESSION_COOKIE_NAME)?.value,
    )
    const user = payload ? sessionFromPayload(payload) : null
    adminAuthUserId = (user as any)?.authUserId ?? null
  } catch {
    adminAuthUserId = null
  }
  const removed = await withPg((client) =>
    adminResetCabinetCredentials(client, {
      tenantId: TENANT_ID(),
      authUserId: body.authUserId!,
      adminAuthUserId,
      req,
    }),
  )
  if (removed === null) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  return NextResponse.json({ ok: true, credentialsRemoved: removed })
}
