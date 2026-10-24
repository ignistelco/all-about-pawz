import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  sessionFromPayload,
} from "@/lib/pawz-auth"
import { pgQuery } from "@/lib/pg"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// POST /api/vet/teach/invites/[id]/accept — the invited contributor
// accepts: status 'invited' → 'accepted', accepted_at stamped. Only
// the invitee (user_id = signed-in auth id) can accept their own row;
// an already-accepted row answers ok + already. Accepting is what
// admits the contributor to Teach drafting for that course — it never
// publishes anything.
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  const user = payload ? sessionFromPayload(payload) : null
  if (!user?.authUserId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "That invitation isn't valid." }, { status: 400 })
  }
  const rows = await pgQuery<{ id: string; course_id: string; status: string }>(
    `UPDATE lms.collaborative_authors
        SET status = 'accepted', accepted_at = now()
      WHERE id = $1::uuid AND user_id = $2::uuid AND status = 'invited'
      RETURNING id, course_id, status`,
    [id, user.authUserId],
  )
  if (rows[0]) {
    return NextResponse.json({ ok: true, invite: { id: String(rows[0].id), courseId: String(rows[0].course_id), status: "accepted" } })
  }
  const cur = await pgQuery<{ status: string }>(
    `SELECT status FROM lms.collaborative_authors WHERE id = $1::uuid AND user_id = $2::uuid LIMIT 1`,
    [id, user.authUserId],
  )
  if (cur[0]?.status === "accepted") {
    return NextResponse.json({ ok: true, already: true, status: "accepted" })
  }
  return NextResponse.json({ error: "That invitation isn't yours to accept." }, { status: 404 })
}
