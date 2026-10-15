import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"
import { getSessionVideoDoor } from "@/lib/telemedicine/video"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// GET /api/customer/telemedicine/consults/[id]/video — the PET OWNER
// side of §2.4.1's video door. Ownership is enforced in SQL by the
// session's client_id. The shaped door always carries hostUrl: null
// for owners: the Zoom host start link is vet-only and is never
// selected into an owner response.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json(
      {
        error:
          "We couldn't find a customer record for your account, so this consult can't be opened yet. Please contact the salon so your record is on file.",
        code: "NO_CUSTOMER_RECORD",
      },
      { status: 422 },
    )
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "That consult id isn't valid." }, { status: 400 })
  }
  const door = await withPg((client) =>
    getSessionVideoDoor(client, {
      tenantId: MASTER_TENANT(),
      sessionId: id,
      viewer: "pet_owner",
      clientId: identity.crmCustomerId,
    }),
  )
  if (!door) {
    return NextResponse.json(
      { error: "That consult isn't on your account." },
      { status: 404 },
    )
  }
  return NextResponse.json({ ok: true, video: door })
}
