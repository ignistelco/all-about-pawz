import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { teachSession, canAuthorCourse, courseIdForLesson, nextSortOrder } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Content blocks of one lesson (GET), and block creation (POST):
// block_type text/see_it (the editor's two types), title, body.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "That lesson isn't on file." }, { status: 404 })
  const courseId = await courseIdForLesson(id)
  if (!courseId || !(await canAuthorCourse(actor, courseId))) {
    return NextResponse.json({ error: "That lesson isn't yours to author." }, { status: 404 })
  }
  const rows = await pgQuery<Record<string, any>>(
    `SELECT id, block_type, title, body, sort_order FROM lms.content_blocks WHERE lesson_id = $1::uuid ORDER BY sort_order, title`,
    [id],
  )
  return NextResponse.json({
    blocks: rows.map((b) => ({
      id: String(b.id), blockType: b.block_type ? String(b.block_type) : null,
      title: b.title ? String(b.title) : null, body: b.body ? String(b.body) : null,
      sortOrder: Number(b.sort_order ?? 0),
    })),
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "That lesson isn't on file." }, { status: 404 })
  const courseId = await courseIdForLesson(id)
  if (!courseId || !(await canAuthorCourse(actor, courseId))) {
    return NextResponse.json({ error: "That lesson isn't yours to author." }, { status: 404 })
  }
  const body = await req.json().catch(() => ({}))
  const blockType = ["text", "see_it"].includes(String(body?.blockType)) ? String(body.blockType) : "text"
  const title = String(body?.title || "").trim().slice(0, 200)
  const blockBody = String(body?.body || "").trim().slice(0, 20000)
  if (!title && !blockBody) return NextResponse.json({ error: "Give the block a title or body." }, { status: 400 })
  const sortOrder = await nextSortOrder("content_blocks", "lesson_id", id)
  const rows = await pgQuery<Record<string, any>>(
    `INSERT INTO lms.content_blocks (tenant_id, lesson_id, block_type, title, body, sort_order)
     VALUES ($1, $2::uuid, $3, $4, $5, $6) RETURNING id`,
    [TENANT_ID(), id, blockType, title || null, blockBody || null, sortOrder],
  )
  if (!rows[0]) return NextResponse.json({ error: "That block couldn't be created." }, { status: 500 })
  return NextResponse.json({ block: { id: String(rows[0].id) } }, { status: 201 })
}
