import { NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForPortal } from "@/lib/portal-session-scope";

// ============================================================================
// /api/customer/learn — the customer portal's Learn (classroom) face data.
//
// The Learning Center lives in its OWN schema (`lms`) — PostgREST only
// exposes `public`, so this route reads it with schema-qualified SQL via the
// pg pool (the same reason src/lib/pg exists). Identity is the auth user:
// lms.enrollments.learner_user_id / lms.learner_profiles.user_id ARE the
// signed-in person's auth id (the customer account is the learner account —
// no separate Learning sign-in).
//
// Returns, all from real rows:
//   learnerName  — lms.learner_profiles.preferred_name, when a profile exists
//   enrollments  — the person's enrollments joined to their courses, with
//                  per-course modules and the person's module/lesson progress
//   catalog      — every PUBLISHED course (lms.courses.is_published), with an
//                  `enrolled` flag for the ones already on the person's list
//
// Honest by construction: a person with no enrollments gets an empty list
// (the page shows the catalog + a not-enrolled state), never sample data.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

export async function GET() {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const userId = user.authUserId;

    const [profileRows, enrollmentRows, moduleProgressRows, lessonCounts, catalogRows] =
      await Promise.all([
        pgQuery<{ preferred_name: string | null }>(
          `SELECT preferred_name FROM lms.learner_profiles
            WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1`,
          [userId],
        ).catch(() => []),
        pgQuery<Record<string, any>>(
          `SELECT e.id, e.status, e.delivery_mode, e.enrolled_at, e.completed_at,
                  e.last_activity_at, e.progress_percentage,
                  c.id AS course_id, c.title AS course_title, c.code AS course_code,
                  c.slug AS course_slug, c.description AS course_description,
                  c.course_type, c.difficulty_level, c.total_estimated_hours,
                  c.cover_image_url, c.category
             FROM lms.enrollments e
             JOIN lms.courses c ON c.id = e.course_id
            WHERE e.learner_user_id = $1
            ORDER BY CASE WHEN e.status = 'active' THEN 0 ELSE 1 END,
                     e.enrolled_at DESC`,
          [userId],
        ).catch(() => []),
        pgQuery<Record<string, any>>(
          `SELECT enrollment_id, module_id, status, progress_percentage,
                  lessons_completed, lessons_total
             FROM lms.module_progress WHERE learner_user_id = $1`,
          [userId],
        ).catch(() => []),
        pgQuery<{ enrollment_id: string; completed: number; total: number }>(
          `SELECT enrollment_id,
                  count(*) FILTER (WHERE status = 'completed')::int AS completed,
                  count(*)::int AS total
             FROM lms.lesson_progress WHERE learner_user_id = $1
            GROUP BY enrollment_id`,
          [userId],
        ).catch(() => []),
        pgQuery<Record<string, any>>(
          `SELECT id, title, code, slug, description, course_type, difficulty_level,
                  total_estimated_hours, cover_image_url, category
             FROM lms.courses WHERE is_published
            ORDER BY sort_order, title`,
        ).catch(() => []),
      ]);

    // Modules for the enrolled courses (published only, in curriculum order),
    // each with its real lesson count.
    const courseIds = [...new Set(enrollmentRows.map((r) => String(r.course_id)))];
    const moduleRows = courseIds.length
      ? await pgQuery<Record<string, any>>(
          `SELECT m.id, m.course_id, m.title, m.slug, m.sort_order, m.is_required,
                  m.estimated_minutes,
                  (SELECT count(*)::int FROM lms.lessons l
                    WHERE l.module_id = m.id AND l.is_published) AS lessons_count
             FROM lms.modules m
            WHERE m.is_published AND m.course_id = ANY($1::uuid[])
            ORDER BY m.sort_order, m.title`,
          [courseIds],
        ).catch(() => [])
      : [];

    const progressByKey = new Map(
      moduleProgressRows.map((p) => [`${p.enrollment_id}:${p.module_id}`, p]),
    );
    const lessonsByEnrollment = new Map(
      lessonCounts.map((l) => [String(l.enrollment_id), l]),
    );
    const modulesByCourse = new Map<string, Record<string, any>[]>();
    for (const m of moduleRows) {
      const list = modulesByCourse.get(String(m.course_id)) ?? [];
      list.push(m);
      modulesByCourse.set(String(m.course_id), list);
    }

    const enrollments = enrollmentRows.map((e) => {
      const lessonCount = lessonsByEnrollment.get(String(e.id));
      return {
        id: String(e.id),
        status: String(e.status || ""),
        deliveryMode: String(e.delivery_mode || ""),
        enrolledAt: iso(e.enrolled_at),
        completedAt: iso(e.completed_at),
        lastActivityAt: iso(e.last_activity_at),
        progressPercentage: num(e.progress_percentage),
        lessonsCompleted: lessonCount ? num(lessonCount.completed) : 0,
        lessonsTotal: lessonCount ? num(lessonCount.total) : 0,
        course: {
          id: String(e.course_id),
          title: String(e.course_title || ""),
          code: e.course_code ? String(e.course_code) : null,
          slug: String(e.course_slug || ""),
          description: e.course_description ? String(e.course_description) : null,
          courseType: String(e.course_type || ""),
          difficultyLevel: String(e.difficulty_level || ""),
          totalEstimatedHours:
            e.total_estimated_hours == null ? null : num(e.total_estimated_hours),
          coverImageUrl: e.cover_image_url ? String(e.cover_image_url) : null,
          category: e.category ? String(e.category) : null,
        },
        modules: (modulesByCourse.get(String(e.course_id)) ?? []).map((m) => {
          const p = progressByKey.get(`${e.id}:${m.id}`);
          return {
            id: String(m.id),
            title: String(m.title || ""),
            slug: String(m.slug || ""),
            sortOrder: num(m.sort_order),
            isRequired: Boolean(m.is_required),
            estimatedMinutes:
              m.estimated_minutes == null ? null : num(m.estimated_minutes),
            lessonsCount: num(m.lessons_count),
            progress: p
              ? {
                  status: String(p.status || ""),
                  progressPercentage: num(p.progress_percentage),
                  lessonsCompleted: num(p.lessons_completed),
                  lessonsTotal: num(p.lessons_total),
                }
              : null,
          };
        }),
      };
    });

    const enrolledCourseIds = new Set(courseIds);
    const catalog = catalogRows.map((c) => ({
      id: String(c.id),
      title: String(c.title || ""),
      code: c.code ? String(c.code) : null,
      slug: String(c.slug || ""),
      description: c.description ? String(c.description) : null,
      courseType: String(c.course_type || ""),
      difficultyLevel: String(c.difficulty_level || ""),
      totalEstimatedHours:
        c.total_estimated_hours == null ? null : num(c.total_estimated_hours),
      coverImageUrl: c.cover_image_url ? String(c.cover_image_url) : null,
      category: c.category ? String(c.category) : null,
      enrolled: enrolledCourseIds.has(String(c.id)),
    }));

    return noStore({
      learnerName: profileRows[0]?.preferred_name ?? null,
      enrollments,
      catalog,
    });
  } catch (err: any) {
    console.error("[GET /api/customer/learn]", err);
    return NextResponse.json(
      { error: err?.message || "Failed to load your learning" },
      { status: 500 },
    );
  }
}
