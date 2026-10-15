import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { requireModuleApi } from "@/lib/admin/modules"
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  sessionFromPayload,
} from "@/lib/pawz-auth"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import {
  grantCabinetAccess,
  revokeCabinetAccess,
  listCabinetGrants,
  type CabinetAccessLevel,
} from "@/lib/telemedicine/cabinet"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/telemed/cabinet/grants — administration of the file
// cabinet's SEPARATE PRIVILEGE (Sunny, 2026-10-14: "another privilege…
// Being in the getting access to the portal is not access to files").
//
// The grant lives in telemed_cabinet_grants — platform_module_
// permissions cannot seat it (its subject FK is crm_staff; vets and pet
// owners are not staff) — and mirrors that table's shape: module_code
// 'telemed_cabinet', access_level read|write|full, granted_by/at.
// Grant/revoke are audited in telemed_audit_log (cabinet.granted /
// cabinet.grant_revoked, actor_type 'admin'). Gated by the telemed
// module permission, like every /api/admin/telemed route.
// ============================================================================

async function adminIdentity(): Promise<{
  authUserId: string | null
  email: string | null
}> {
  try {
    const payload = verifySessionToken(
      (await cookies()).get(SESSION_COOKIE_NAME)?.value,
    )
    const user = payload ? sessionFromPayload(payload) : null
    return {
      authUserId: (user as any)?.authUserId ?? null,
      email: (user as any)?.email ?? null,
    }
  } catch {
    return { authUserId: null, email: null }
  }
}

export async function GET() {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const grants = await withPg((client) =>
    listCabinetGrants(client, TENANT_ID()),
  )
  if (!grants) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  return NextResponse.json({ grants })
}

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as
    | {
        actorType?: string
        actorId?: string
        accessLevel?: string
      }
    | null
  const actorType = body?.actorType
  const actorId = body?.actorId
  const accessLevel = body?.accessLevel as CabinetAccessLevel | undefined
  if (
    (actorType !== "vet" && actorType !== "pet_owner") ||
    !actorId ||
    !accessLevel ||
    !["read", "write", "full"].includes(accessLevel)
  ) {
    return NextResponse.json(
      { error: "actorType (vet|pet_owner), actorId and accessLevel (read|write|full) are required." },
      { status: 400 },
    )
  }
  const admin = await adminIdentity()
  const result = await withPg((client) =>
    grantCabinetAccess(client, {
      tenantId: TENANT_ID(),
      actorType,
      actorId,
      accessLevel,
      adminAuthUserId: admin.authUserId,
      adminEmail: admin.email,
      req,
    }),
  )
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (!result.ok) {
    return NextResponse.json(
      {
        error:
          "That person cannot be resolved to a signed-in account, so the cabinet grant cannot seat. They must sign in once first.",
        code: result.error,
      },
      { status: 422 },
    )
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const authUserId = req.nextUrl.searchParams.get("authUserId")
  if (!authUserId) {
    return NextResponse.json(
      { error: "authUserId is required." },
      { status: 400 },
    )
  }
  const admin = await adminIdentity()
  const removed = await withPg((client) =>
    revokeCabinetAccess(client, {
      tenantId: TENANT_ID(),
      authUserId,
      adminAuthUserId: admin.authUserId,
      req,
    }),
  )
  if (removed === null) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  return NextResponse.json({ ok: true, removed })
}
