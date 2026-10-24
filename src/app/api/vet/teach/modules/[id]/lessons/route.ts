import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { teachSession, canAuthorCourse, courseIdForModule, nextSortOrder } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function gate(actor: Awaited<ReturnType<typeof teachSession>>, moduleId: string) {
  if (!actor || !UUID_RE.test(moduleId)) return null
  const courseId = await courseIdForModule(moduleId)
  if (!courseId || !(await canAuthorCourse(actor, courseId))) return null
  return courseId
}

// Lessons of one module (GET), and lesson creation (POST) — same
// fields the admin lesson form writes (lesson_type, estimated
// minutes, content_body), draft only: is_published is never set true
// by Teach.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  const { id } = await params
  const courseId = await gate(actor, id)
  if (!courseId) return NextResponse.json({ error: "That module isn't yours to author." }, { status: 404 })
  const rows = await pgQuery<Record<string, any>>(
    `SELECT id, title, lesson_type, content_body, estimated_minutes, sort_order
       FROM lms.lessons WHERE module_id = $1::uuid ORDER BY sort_order, title`,
    [id],
  )
  return NextResponse.json({
    lessons: rows.map((l) => ({
      id: String(l.id), title: String(l.title || ""),
      lessonType: l.lesson_type ? String(l.lesson_type) : null,
      contentBody: l.content_body ? String(l.content_body) : null,
      estimatedMinutes: l.estimated_minutes == null ? null : Number(l.estimated_minutes),
      sortOrder: Number(l.sort_order ?? 0),
    })),
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  const { id } = await params
  const courseId = await gate(actor, id)
  if (!courseId) return NextResponse.json({ error: "That module isn't yours to author." }, { status: 404 })
  const body = await req.json().catch(() => ({}))
  const title = String(body?.title || "").trim().slice(0, 200)
  if (!title) return NextResponse.json({ error: "Give the lesson a title." }, { status: 400 })
  const sortOrder = await nextSortOrder("lessons", "module_id", id)
  const rows = await pgQuery<Record<string, any>>(
    `INSERT INTO lms.lessons
       (tenant_id, module_id, course_id, title, lesson_type, estimated_minutes, content_body)
     VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7)
     RETURNING id, title, lesson_type, estimated_minutes, content_body, sort_order`,
    [
      TENANT_ID(), id, courseId, title,
      typeof body?.lessonType === "string" ? body.lessonType.slice(0, 50) : "reading",
      Number.isFinite(Number(body?.estimatedMinutes)) ? Number(body.estimatedMinutes) : null,
      typeof body?.contentBody === "string" ? body.contentBody.slice(0, 20000) : null,
    ],
  )
  if (!rows[0]) return NextResponse.json({ error: "That lesson couldn't be created." }, { status: 500 })
  return NextResponse.json(
    { lesson: { id: String(rows[0].id), title: String(rows[0].title) } },
    { status: 201 },
  )
}
