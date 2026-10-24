import { NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { getAuthorsByCourseIds } from "@/lib/lms/authors"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/learn/catalog — the PUBLIC catalog's LMS half: every
// published lms.courses row with its published-version check (the
// same gate portal enrollment uses) and its author card join. Public
// and unauthenticated by design: this is catalog data, and it carries
// no learner rows. Static tracks keep their own file; this route is
// what lets the public catalog list LMS courses the static file never
// named, and label static tracks by their real LMS state.
export async function GET() {
  const rows = await pgQuery<Record<string, any>>(
    `SELECT c.id, c.title, c.code, c.slug, c.description, c.category,
            c.course_type, c.difficulty_level, c.total_estimated_hours,
            c.cover_image_url, c.state_board_approved, c.is_published,
            EXISTS (SELECT 1 FROM lms.course_versions v
                     WHERE v.course_id = c.id AND v.status = 'published') AS enrollable
       FROM lms.courses c
      WHERE c.is_published
      ORDER BY c.sort_order, c.title`,
  )
  const ids = rows.map((r) => String(r.id))
  const authors = await getAuthorsByCourseIds(ids)
  const res = NextResponse.json({
    courses: rows.map((r) => ({
      id: String(r.id),
      title: String(r.title || ""),
      code: r.code ? String(r.code) : null,
      slug: r.slug ? String(r.slug) : null,
      description: r.description ? String(r.description) : null,
      category: r.category ? String(r.category) : null,
      courseType: r.course_type ? String(r.course_type) : null,
      difficultyLevel: r.difficulty_level ? String(r.difficulty_level) : null,
      totalEstimatedHours: r.total_estimated_hours == null ? null : Number(r.total_estimated_hours),
      coverImageUrl: r.cover_image_url ? String(r.cover_image_url) : null,
      stateBoardApproved: r.state_board_approved == null ? null : Boolean(r.state_board_approved),
      enrollable: Boolean(r.enrollable),
      authors: authors[String(r.id)] ?? [],
    })),
  })
  res.headers.set("Cache-Control", "public, max-age=60")
  return res
}
