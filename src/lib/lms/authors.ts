import "server-only"
import { pgQuery } from "@/lib/pg"

// ============================================================================
// lib/lms/authors.ts — authorship accreditation for learner-facing
// course objects (2026-10-24). The join the learner surfaces never
// made: lms.course_instructors (active) → lms.instructor_profiles
// (by instructor_user_id) with a veterinarian-roster fallback for the
// name, plus lms.courses.state_board_approved. The credentials field
// is instructor_profiles.credentials (migration 20261175, verified
// live); certifications jsonb is NOT rendered as credentials — the
// card shows the dedicated field, or nothing, never an invented line.
// A course with no active instructor row honestly returns [] — the
// card then renders no author, rather than a fabricated one.
// ============================================================================

export interface CourseAuthor {
  name: string | null
  title: string | null
  bio: string | null
  expertise: string[]
  credentials: string | null
  role: string | null
  isPrimary: boolean
}

export async function getCourseAuthors(courseId: string): Promise<CourseAuthor[]> {
  const rows = await pgQuery<Record<string, any>>(
    `SELECT ci.role, ci.is_primary,
            COALESCE(ip.display_name, v.display_name) AS name,
            ip.title, ip.bio, ip.expertise_areas, ip.credentials
       FROM lms.course_instructors ci
       LEFT JOIN lms.instructor_profiles ip
              ON ip.user_id = ci.instructor_user_id AND ip.is_active
       LEFT JOIN clinical.veterinarians v
              ON v.user_id = ci.instructor_user_id
      WHERE ci.course_id = $1::uuid AND ci.is_active
      ORDER BY ci.is_primary DESC, ci.assigned_at ASC NULLS LAST`,
    [courseId],
  )
  return rows.map((r) => ({
    name: r.name ? String(r.name) : null,
    title: r.title ? String(r.title) : null,
    bio: r.bio ? String(r.bio) : null,
    expertise: Array.isArray(r.expertise_areas) ? r.expertise_areas.map(String) : [],
    credentials: r.credentials ? String(r.credentials) : null,
    role: r.role ? String(r.role) : null,
    isPrimary: r.is_primary === true,
  }))
}

export async function getAuthorsByCourseIds(
  courseIds: string[],
): Promise<Record<string, CourseAuthor[]>> {
  const out: Record<string, CourseAuthor[]> = {}
  for (const id of courseIds) out[id] = await getCourseAuthors(id)
  return out
}
