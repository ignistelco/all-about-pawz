import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { teachSession, canAuthorCourse } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Quizzes of one authorable course. A Teach-created quiz is a DRAFT
// (is_published forced false — quizzes keep their own publish switch,
// opened by the author through the admin surface, never by Teach).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const { id } = await params
  if (!UUID_RE.test(id) || !(await canAuthorCourse(actor, id))) {
    return NextResponse.json({ error: "That course isn't yours to author." }, { status: 404 })
  }
  const rows = await pgQuery<Record<string, any>>(
    `SELECT id, title, instructions, passing_score, time_limit_minutes, max_attempts, is_published
       FROM lms.quizzes WHERE course_id = $1::uuid ORDER BY title`,
    [id],
  )
  return NextResponse.json({
    quizzes: rows.map((q) => ({
      id: String(q.id), title: String(q.title || ""),
      instructions: q.instructions ? String(q.instructions) : null,
      passingScore: q.passing_score == null ? null : Number(q.passing_score),
      timeLimitMinutes: q.time_limit_minutes == null ? null : Number(q.time_limit_minutes),
      maxAttempts: q.max_attempts == null ? null : Number(q.max_attempts),
      isPublished: q.is_published === true,
    })),
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const { id } = await params
  if (!UUID_RE.test(id) || !(await canAuthorCourse(actor, id))) {
    return NextResponse.json({ error: "That course isn't yours to author." }, { status: 404 })
  }
  const body = await req.json().catch(() => ({}))
  const title = String(body?.title || "").trim().slice(0, 200)
  if (!title) return NextResponse.json({ error: "Give the quiz a title." }, { status: 400 })
  const rows = await pgQuery<Record<string, any>>(
    `INSERT INTO lms.quizzes
       (tenant_id, course_id, title, instructions, passing_score, time_limit_minutes, max_attempts, is_published)
     VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, false)
     RETURNING id, title, instructions, passing_score, time_limit_minutes, max_attempts, is_published`,
    [
      TENANT_ID(), id, title,
      typeof body?.instructions === "string" ? body.instructions.slice(0, 2000) : null,
      Number.isFinite(Number(body?.passingScore)) ? Number(body.passingScore) : null,
      Number.isFinite(Number(body?.timeLimitMinutes)) ? Number(body.timeLimitMinutes) : null,
      Number.isFinite(Number(body?.maxAttempts)) ? Number(body.maxAttempts) : null,
    ],
  )
  if (!rows[0]) return NextResponse.json({ error: "That quiz couldn't be created." }, { status: 500 })
  return NextResponse.json({ quiz: { id: String(rows[0].id), title: String(rows[0].title), isPublished: false } }, { status: 201 })
}
