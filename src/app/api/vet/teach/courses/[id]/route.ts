import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { teachSession, canAuthorCourse, listTeachCourses } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// GET one authorable course (with its modules/lessons for the editor);
// PATCH edits title/description/category ONLY — is_published,
// published_at, and current_version_id are stripped, so a Teach edit
// can never publish or unpublish a course.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const { id } = await params
  if (!UUID_RE.test(id) || !(await canAuthorCourse(actor, id))) {
    return NextResponse.json({ error: "That course isn't yours to author." }, { status: 404 })
  }
  const courses = await listTeachCourses(actor)
  const course = courses.find((c) => c.id === id)
  const modules = await pgQuery<Record<string, any>>(
    `SELECT m.id, m.title, m.sort_order,
            (SELECT count(*)::int FROM lms.lessons l WHERE l.module_id = m.id) AS lessons_count
       FROM lms.modules m WHERE m.course_id = $1::uuid ORDER BY m.sort_order, m.title`,
    [id],
  )
  const lessons = await pgQuery<Record<string, any>>(
    `SELECT l.id, l.module_id, l.title, l.lesson_type, l.content_body,
            l.estimated_minutes, l.sort_order
       FROM lms.lessons l WHERE l.course_id = $1::uuid ORDER BY l.sort_order, l.title`,
    [id],
  )
  return NextResponse.json({
    course,
    modules: modules.map((m) => ({
      id: String(m.id), title: String(m.title || ""), sortOrder: Number(m.sort_order ?? 0),
      lessonsCount: Number(m.lessons_count ?? 0),
    })),
    lessons: lessons.map((l) => ({
      id: String(l.id), moduleId: String(l.module_id), title: String(l.title || ""),
      lessonType: l.lesson_type ? String(l.lesson_type) : null,
      contentBody: l.content_body ? String(l.content_body) : null,
      estimatedMinutes: l.estimated_minutes == null ? null : Number(l.estimated_minutes),
      sortOrder: Number(l.sort_order ?? 0),
    })),
  })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const { id } = await params
  if (!UUID_RE.test(id) || !(await canAuthorCourse(actor, id))) {
    return NextResponse.json({ error: "That course isn't yours to author." }, { status: 404 })
  }
  const body = await req.json().catch(() => ({}))
  const sets: string[] = []
  const values: unknown[] = []
  if (typeof body?.title === "string" && body.title.trim()) {
    values.push(body.title.trim().slice(0, 200)); sets.push(`title = $${values.length}`)
  }
  if (typeof body?.description === "string") {
    values.push(body.description.slice(0, 4000)); sets.push(`description = $${values.length}`)
  }
  if (typeof body?.category === "string") {
    values.push(body.category.slice(0, 100)); sets.push(`category = $${values.length}`)
  }
  if (!sets.length) return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  values.push(id)
  const rows = await pgQuery<Record<string, any>>(
    `UPDATE lms.courses SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}::uuid RETURNING id, title`,
    values,
  )
  if (!rows[0]) return NextResponse.json({ error: "That course isn't yours to author." }, { status: 404 })
  return NextResponse.json({ ok: true, course: { id: String(rows[0].id), title: String(rows[0].title) } })
}
