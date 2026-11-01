import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { acceptInvite } from "@/lib/telemedicine/invites"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// §22.1 — accept a partner invite by referral code. Any signed-in
// account may accept; the accept stamps the accepting user on the
// invite record exactly once (a second accept, or a revoked code,
// answers honestly instead of re-stamping).

export async function POST(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!user.authUserId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const body = await req.json().catch(() => ({}))
  const code = typeof body?.code === "string" ? body.code : ""
  const result = await withPg((client) => acceptInvite(client, code, user.authUserId as string))
  if (!result) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }
  return NextResponse.json({ invite: result.invite })
}
