import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { teachSession, canAuthorCourse, courseIdForLesson } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// PATCH a lesson's own fields (title, type, minutes, body) — never
// is_published, which Teach cannot set.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "That lesson isn't on file." }, { status: 404 })
  const courseId = await courseIdForLesson(id)
  if (!courseId || !(await canAuthorCourse(actor, courseId))) {
    return NextResponse.json({ error: "That lesson isn't yours to author." }, { status: 404 })
  }
  const body = await req.json().catch(() => ({}))
  const sets: string[] = []
  const values: unknown[] = []
  if (typeof body?.title === "string" && body.title.trim()) {
    values.push(body.title.trim().slice(0, 200)); sets.push(`title = $${values.length}`)
  }
  if (typeof body?.lessonType === "string") {
    values.push(body.lessonType.slice(0, 50)); sets.push(`lesson_type = $${values.length}`)
  }
  if (body?.estimatedMinutes !== undefined) {
    values.push(Number.isFinite(Number(body.estimatedMinutes)) ? Number(body.estimatedMinutes) : null)
    sets.push(`estimated_minutes = $${values.length}`)
  }
  if (typeof body?.contentBody === "string") {
    values.push(body.contentBody.slice(0, 20000)); sets.push(`content_body = $${values.length}`)
  }
  if (!sets.length) return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  values.push(id)
  const rows = await pgQuery(
    `UPDATE lms.lessons SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}::uuid RETURNING id`,
    values,
  )
  if (!rows[0]) return NextResponse.json({ error: "That lesson isn't yours to author." }, { status: 404 })
  return NextResponse.json({ ok: true })
}
