import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/instructor/review — decide a human-escalation queue item
// (B7.2). { queueId, decision: 'passed' | 'revision_required', note }
// writes the decision onto the lms.human_escalation_routing row the
// learner's raise created (status, resolution_notes, resolved_at,
// resolved_by) — the learner's surfaces read that row back, so the
// decision is the reply. Same gate as GET /api/instructor.
// ============================================================================

export async function POST(req: NextRequest) {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  if (!payload) return NextResponse.json({ error: "Instructor sign-in required." }, { status: 401 })
  const user = sessionFromPayload(payload)
  const body = await req.json().catch(() => ({}))
  const queueId = String(body?.queueId || "")
  const decision = String(body?.decision || "")
  const note = typeof body?.note === "string" ? body.note.slice(0, 2000) : ""
  if (!queueId || !["passed", "revision_required"].includes(decision)) {
    return NextResponse.json({ error: "queueId and a valid decision are required." }, { status: 400 })
  }
  if (user.scope !== "admin" && user.scope !== "employee") {
    const rows = (await withPg(async (c) => {
      const { rows } = await c.query(
        `SELECT 1 FROM lms.course_instructors WHERE instructor_user_id = $1::uuid AND is_active
         UNION ALL SELECT 1 FROM lms.cohort_instructors WHERE instructor_user_id = $1::uuid AND is_active
         LIMIT 1`,
        [user.authUserId],
      )
      return rows
    }).catch(() => [])) ?? []
    if (!rows.length) return NextResponse.json({ error: "Instructor sign-in required." }, { status: 403 })
  }

  const status = decision === "passed" ? "resolved" : "revision_required"
  const updated = await withPg(async (c) => {
    const { rowCount } = await c.query(
      `UPDATE lms.human_escalation_routing
          SET status = $2, resolution_notes = $3, resolved_at = now(),
              resolved_by = $4::uuid, updated_at = now()
        WHERE tenant_id = $1 AND id = $5::uuid
          AND status IN ('pending', 'assigned', 'in_progress')`,
      [TENANT_ID(), status, note || null, user.authUserId, queueId],
    )
    return rowCount || 0
  })
  if (!updated) {
    return NextResponse.json({ error: "That queue item is no longer open." }, { status: 409 })
  }
  return NextResponse.json({ ok: true, status })
}
