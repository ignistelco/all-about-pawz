import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { teachSession, canAuthorCourse, nextSortOrder, slugify } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Modules of one authorable course (GET), and module creation (POST):
// draft modules only — is_published is never set true by Teach, and
// the admin publish bridge is what publishes modules with a course.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const { id } = await params
  if (!UUID_RE.test(id) || !(await canAuthorCourse(actor, id))) {
    return NextResponse.json({ error: "That course isn't yours to author." }, { status: 404 })
  }
  const rows = await pgQuery<Record<string, any>>(
    `SELECT id, title, sort_order FROM lms.modules WHERE course_id = $1::uuid ORDER BY sort_order, title`,
    [id],
  )
  return NextResponse.json({
    modules: rows.map((m) => ({ id: String(m.id), title: String(m.title || ""), sortOrder: Number(m.sort_order ?? 0) })),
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
  if (!title) return NextResponse.json({ error: "Give the module a title." }, { status: 400 })
  const sortOrder = await nextSortOrder("modules", "course_id", id)
  // lms.modules.slug is NOT NULL with no default (and unique per
  // tenant+course) — the Teach writer must mint it, or every module
  // insert fails (the 500 this route returned before this fix).
  const baseSlug = slugify(title) || `module-${Date.now()}`
  let rows: Record<string, any>[] = []
  for (let attempt = 0; attempt < 10 && !rows[0]; attempt++) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`
    try {
      rows = await pgQuery<Record<string, any>>(
        `INSERT INTO lms.modules (tenant_id, course_id, title, slug, sort_order, created_by)
         VALUES ($1, $2::uuid, $3, $4, $5, $6::uuid) RETURNING id, title, sort_order`,
        [TENANT_ID(), id, title, slug, sortOrder, actor.authUserId],
      )
    } catch (err) {
      if ((err as { code?: string }).code !== "23505") throw err
    }
  }
  if (!rows[0]) return NextResponse.json({ error: "That module couldn't be created." }, { status: 500 })
  return NextResponse.json(
    { module: { id: String(rows[0].id), title: String(rows[0].title), sortOrder: Number(rows[0].sort_order ?? 0) } },
    { status: 201 },
  )
}
