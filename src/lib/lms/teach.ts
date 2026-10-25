import "server-only"
import { cookies } from "next/headers"
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  sessionFromPayload,
} from "@/lib/pawz-auth"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"

// ============================================================================
// lib/lms/teach.ts — Vet Teach + contributor authoring gate (2026-10-24).
//
// Gate (NOT admin scope): a caller may author when ANY of these holds
// for their auth user id —
//   · an ACTIVE lms.course_instructors row (instructor status, the
//     same predicate /api/instructor uses), or
//   · a clinical.veterinarians roster row with user_id = them (vet
//     scope — the vet portal's own identity), or
//   · an ACCEPTED lms.collaborative_authors row (contributor status).
// Admin scope alone does NOT pass: admins already have the admin
// authoring tool; this door is for vets and contributors.
//
// Course scope: a gated caller may read/write ONLY courses where they
// are an active instructor, an accepted contributor, or the author
// (lms.courses.author_id). Every write below re-checks that scope in
// SQL — the page never decides it.
//
// Publish stays an admin gate, deliberately: there is NO vet publish
// endpoint. Vet/contributor writes force is_published = false and the
// routes strip is_published / published_at / current_version_id from
// every body, so no contributor-facing page can write a published
// course directly. A draft becomes enrollable only when admin runs the
// existing publish bridge (POST /api/admin/lms/publish), which
// snapshots a published course_version.
//
// M3: the teach actor now carries its CAPABILITY set (roles.ts).
// Authoring is content.draft + content.inspect + evidence.verify
// under an instructor lens (DOCX §2.7) — WITHOUT content.publish,
// which stays admin-only per the paragraph above (the DOCX's publish
// verb for authoring is deliberately NOT granted here; granting it
// would open the vet publish endpoint this file forbids). Every teach
// actor holds content.draft by construction (instructor, vet and
// contributor all draft), so canAuthorCourse's draft requirement
// preserves every previously-allowed author and still refuses every
// previously-refused caller (teachSession returns null for them).
// ============================================================================

export interface TeachActor {
  authUserId: string
  email: string | null
  isInstructor: boolean
  isVet: boolean
  isContributor: boolean
  vetId: string | null
  /** M3 capability set for this actor (roles.ts derivation). */
  capabilities: string[]
}

export async function teachSession(): Promise<TeachActor | null> {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (!payload) return null
  const user = sessionFromPayload(payload)
  if (!user?.authUserId) return null
  const authUserId = user.authUserId
  // Strict gate reads: a failed gate query must surface as an error,
  // never collapse the actor to a refusal — the swallowed [] here made
  // the course's own author intermittently "not yours to author" and
  // signed-in vets intermittently "Teach access required" whenever the
  // pooler stalled (observed live 2026-10-25).
  const [instr, vet, contrib] = await Promise.all([
    pgQueryStrict<{ n: number }>(
      `SELECT count(*)::int AS n FROM lms.course_instructors WHERE instructor_user_id = $1::uuid AND is_active`,
      [authUserId],
    ),
    pgQueryStrict<{ id: string }>(
      `SELECT id FROM clinical.veterinarians WHERE user_id = $1::uuid LIMIT 1`,
      [authUserId],
    ),
    pgQueryStrict<{ n: number }>(
      `SELECT count(*)::int AS n FROM lms.collaborative_authors WHERE user_id = $1::uuid AND status = 'accepted'`,
      [authUserId],
    ),
  ])
  // M3: capabilities by teach identity. Instructors and contributors
  // draft + inspect + verify evidence; vets additionally hold the vet
  // role set's clinical verbs. Publish is never included (see header).
  const { capabilitiesForRole } = await import("@/lib/capabilities/roles")
  const caps = new Set<string>(["content.draft", "content.inspect", "evidence.verify"])
  if (vet.length > 0) {
    for (const c of capabilitiesForRole("vet")) caps.add(c)
  }
  const actor: TeachActor = {
    authUserId,
    email: user.email ?? null,
    isInstructor: (instr[0]?.n ?? 0) > 0,
    isVet: vet.length > 0,
    isContributor: (contrib[0]?.n ?? 0) > 0,
    vetId: vet[0]?.id ? String(vet[0].id) : null,
    capabilities: [...caps],
  }
  if (!actor.isInstructor && !actor.isVet && !actor.isContributor) return null
  return actor
}

/** Course ids this actor may author (instructor / contributor / author). */
export async function teachCourseIds(actor: TeachActor): Promise<string[]> {
  const rows = await pgQueryStrict<{ id: string }>(
    `SELECT c.id FROM lms.courses c
      WHERE c.tenant_id = $2 AND (
        c.author_id = $1::uuid
        OR EXISTS (SELECT 1 FROM lms.course_instructors ci WHERE ci.course_id = c.id AND ci.instructor_user_id = $1::uuid AND ci.is_active)
        OR EXISTS (SELECT 1 FROM lms.collaborative_authors ca WHERE ca.course_id = c.id AND ca.user_id = $1::uuid AND ca.status = 'accepted')
      )`,
    [actor.authUserId, TENANT_ID()],
  )
  return rows.map((r) => String(r.id))
}

export async function canAuthorCourse(
  actor: TeachActor,
  courseId: string,
): Promise<boolean> {
  // M3: authoring requires the draft capability (held by every teach
  // actor by construction) AND the course-scope SQL check below. The
  // capability leg cannot newly deny a teach actor; it exists so a
  // caller that somehow holds a TeachActor without draft rights (a
  // future actor shape) is refused here instead of at the write.
  if (!actor.capabilities?.includes("content.draft")) return false
  const ids = await teachCourseIds(actor)
  return ids.includes(courseId)
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
}

export interface TeachCourse {
  id: string
  title: string
  code: string | null
  slug: string | null
  description: string | null
  category: string | null
  courseType: string | null
  difficultyLevel: string | null
  totalEstimatedHours: number | null
  isPublished: boolean
  stateBoardApproved: boolean | null
  modulesCount: number
}

export async function listTeachCourses(actor: TeachActor): Promise<TeachCourse[]> {
  const ids = await teachCourseIds(actor)
  if (!ids.length) return []
  const rows = await pgQuery<Record<string, any>>(
    `SELECT c.id, c.title, c.code, c.slug, c.description, c.category,
            c.course_type, c.difficulty_level, c.total_estimated_hours,
            c.is_published, c.state_board_approved,
            (SELECT count(*)::int FROM lms.modules m WHERE m.course_id = c.id) AS modules_count
       FROM lms.courses c
      WHERE c.id = ANY($1::uuid[])
      ORDER BY c.title`,
    [ids],
  )
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title || ""),
    code: r.code ? String(r.code) : null,
    slug: r.slug ? String(r.slug) : null,
    description: r.description ? String(r.description) : null,
    category: r.category ? String(r.category) : null,
    courseType: r.course_type ? String(r.course_type) : null,
    difficultyLevel: r.difficulty_level ? String(r.difficulty_level) : null,
    totalEstimatedHours: r.total_estimated_hours == null ? null : Number(r.total_estimated_hours),
    isPublished: r.is_published === true,
    stateBoardApproved: r.state_board_approved == null ? null : Boolean(r.state_board_approved),
    modulesCount: Number(r.modules_count ?? 0),
  }))
}

export async function createTeachCourse(
  actor: TeachActor,
  input: { title: string; code?: string; category?: string; description?: string },
): Promise<TeachCourse | null> {
  const title = input.title.trim().slice(0, 200)
  if (!title) return null
  const slug = slugify(title) || `course-${Date.now()}`
  const rows = await pgQuery<Record<string, any>>(
    `INSERT INTO lms.courses
       (tenant_id, author_id, title, code, slug, category, description, is_published)
     VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, false)
     RETURNING id, title, code, slug, description, category, course_type,
       difficulty_level, total_estimated_hours, is_published, state_board_approved`,
    [
      TENANT_ID(),
      actor.authUserId,
      title,
      input.code ? input.code.trim().slice(0, 50) : null,
      slug,
      input.category ? input.category.trim().slice(0, 100) : null,
      input.description ? input.description.trim().slice(0, 4000) : null,
    ],
  )
  const r = rows[0]
  if (!r) return null
  // A brand-new draft by an instructor who is not yet assigned to it is
  // still theirs to author (author_id), but an instructor assignment
  // row makes the course visible through the instructor predicate too
  // AND is what the public author card joins on. The role must be a
  // value in the table's role CHECK ('lead_instructor' for the author):
  // the old 'instructor' value violated the CHECK, the insert failed,
  // and the swallowed error meant no Teach draft ever carried an
  // instructor row — so the author card always rendered empty.
  await pgQuery(
    `INSERT INTO lms.course_instructors
       (tenant_id, course_id, instructor_user_id, role, is_primary, is_active)
     VALUES ($1, $2::uuid, $3::uuid, 'lead_instructor', true, true)
     ON CONFLICT DO NOTHING`,
    [TENANT_ID(), String(r.id), actor.authUserId],
  ).catch(() => {})
  return {
    id: String(r.id),
    title: String(r.title || ""),
    code: r.code ? String(r.code) : null,
    slug: r.slug ? String(r.slug) : null,
    description: r.description ? String(r.description) : null,
    category: r.category ? String(r.category) : null,
    courseType: null,
    difficultyLevel: null,
    totalEstimatedHours: null,
    isPublished: false,
    stateBoardApproved: null,
    modulesCount: 0,
  }
}

/** Resolve a module's course (for scoping lesson writes under it). */
export async function courseIdForModule(moduleId: string): Promise<string | null> {
  const rows = await pgQuery<{ course_id: string }>(
    `SELECT course_id FROM lms.modules WHERE id = $1::uuid LIMIT 1`,
    [moduleId],
  )
  return rows[0] ? String(rows[0].course_id) : null
}

/** Resolve a lesson's course (for scoping block/lesson writes under it). */
export async function courseIdForLesson(lessonId: string): Promise<string | null> {
  const rows = await pgQuery<{ course_id: string }>(
    `SELECT course_id FROM lms.lessons WHERE id = $1::uuid LIMIT 1`,
    [lessonId],
  )
  return rows[0] ? String(rows[0].course_id) : null
}

/** Next sort_order for a parent's children, in the admin tool's steps of 10. */
export async function nextSortOrder(
  table: "modules" | "lessons" | "content_blocks",
  parentCol: "course_id" | "module_id" | "lesson_id",
  parentId: string,
): Promise<number> {
  const rows = await pgQuery<{ m: number | null }>(
    `SELECT max(sort_order) AS m FROM lms.${table} WHERE ${parentCol} = $1::uuid`,
    [parentId],
  )
  const max = rows[0]?.m
  return (typeof max === "number" ? max : 0) + 10
}
