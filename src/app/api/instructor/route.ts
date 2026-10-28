import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/instructor — the staffed side of Learn's human queue (B7.2).
// Learner raise-hand / request-human writes land in
// lms.human_escalation_routing (status 'pending', role 'instructor');
// until this route existed nothing read them back for a human — the
// instructor pages fetched a dead endpoint. This returns exactly what
// those pages render:
//   reviewQueue — open escalation rows (oldest first)
//   assessments — recent lms.classroom_attempts
//   sessions    — recent lms.ai_teaching_sessions with course titles
// Gate: a signed-in session that is staff-scoped (admin / employee) or
// holds an instructor assignment (course / cohort / AI co-instructor).
// ============================================================================

async function instructorGate() {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  if (!payload) return null
  const user = sessionFromPayload(payload)
  if (!user?.authUserId) return null
  if (user.scope === "admin" || user.scope === "employee") return user
  const rows = (await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT 1 FROM lms.course_instructors WHERE instructor_user_id = $1::uuid AND is_active
       UNION ALL SELECT 1 FROM lms.cohort_instructors WHERE instructor_user_id = $1::uuid AND is_active
       LIMIT 1`,
      [user.authUserId],
    )
    return rows
  }).catch(() => [])) ?? []
  return rows.length ? user : null
}

export async function GET() {
  const user = await instructorGate()
  if (!user) return NextResponse.json({ error: "Instructor sign-in required." }, { status: 403 })
  const tenant = TENANT_ID()
  const out = await withPg(async (c) => {
    const queue = await c.query(
      `SELECT id::text AS id, escalation_type, priority, status, escalation_context,
              resolution_notes, created_at, learner_user_id::text AS learner_user_id
         FROM lms.human_escalation_routing
        WHERE tenant_id = $1 AND status IN ('pending', 'assigned', 'in_progress')
          AND (assigned_role = 'instructor' OR assigned_role IS NULL)
        ORDER BY created_at ASC
        LIMIT 100`,
      [tenant],
    )
    const attempts = await c.query(
      `SELECT item, work_kind, stage, attempt_no, passed, score, created_at
         FROM lms.classroom_attempts
        WHERE tenant_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [tenant],
    )
    const sessions = await c.query(
      `SELECT s.id::text AS id, s.course_id::text AS course_id, co.title AS course_title,
              s.started_at, s.session_status, s.escalation_triggered
         FROM lms.ai_teaching_sessions s
         LEFT JOIN lms.courses co ON co.id = s.course_id
        WHERE s.tenant_id = $1
        ORDER BY s.started_at DESC
        LIMIT 20`,
      [tenant],
    )
    return { queue: queue.rows, attempts: attempts.rows, sessions: sessions.rows }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json({
    reviewQueue: out.queue.map((r: any) => {
      const ctx = (r.escalation_context || {}) as Record<string, any>
      return {
        id: r.id,
        reason:
          (typeof ctx.reason === "string" && ctx.reason) ||
          (r.escalation_type === "confusion"
            ? "Learner raised a hand — stuck and asking for a human."
            : `Escalation: ${String(r.escalation_type || "request").replaceAll("_", " ")}`),
        status: r.status === "pending" ? "OPEN" : String(r.status).toUpperCase(),
        context: {
          item: typeof ctx.item === "string" ? ctx.item : undefined,
          lessonTitle: typeof ctx.lessonTitle === "string" ? ctx.lessonTitle : undefined,
          workKind: typeof ctx.workKind === "string" ? ctx.workKind : undefined,
          state: typeof ctx.state === "string" ? ctx.state : undefined,
        },
        priority: r.priority,
        learnerUserId: r.learner_user_id,
        createdAt: r.created_at,
      }
    }),
    assessments: out.attempts.map((a: any) => ({
      item: a.item,
      workKind: a.work_kind,
      stage: a.stage,
      attemptNo: a.attempt_no,
      passed: a.passed,
      score: a.score == null ? 0 : Number(a.score),
    })),
    sessions: out.sessions.map((s: any) => ({
      id: s.id,
      courseId: s.course_id,
      courseTitle: s.course_title,
      openedAt: s.started_at,
      state: s.session_status,
      escalationTriggered: s.escalation_triggered,
    })),
  })
}
