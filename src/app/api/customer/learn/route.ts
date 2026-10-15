import { NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";

// ============================================================================
// /api/customer/learn — the classroom canvas's data route (the canvas is
// mounted in the customer portal at /customer/learn).
//
// The Learning Center lives in its OWN schema (`lms`) — PostgREST only
// exposes `public`, so this route reads it with schema-qualified SQL via the
// pg pool (the same reason src/lib/pg exists). Identity is the auth user:
// lms.enrollments.learner_user_id / lms.learner_profiles.user_id ARE the
// signed-in person's auth id (the learner account is the person's own
// account — no separate Learning sign-in).
//
// Session scope is DOOR-FREE (sessionForSiteFlow), deliberately NOT the
// customer portal's door: the canvas serves multiple audiences — a
// customer electing a course and an employee on mandated training open the
// same surface (Sunny, 2026-10-14) — so admission here is "any signed-in
// identity the app recognizes", and every read below stays keyed to that
// identity's own auth id. A staffer launched here from the employee
// portal's Training & Resources door (§6.5) reads their own enrollments
// through these same statements; nobody reads anyone else's rows, and an
// anonymous caller is refused exactly as before.
//
// Returns, all from real rows:
//   learnerName  — lms.learner_profiles.preferred_name, when a profile exists
//   profile      — the person's full lms.learner_profiles row (the portal
//                  learner-profile panel renders it), or null when none
//   enrollments  — the person's enrollments joined to their courses, with
//                  per-course modules and the person's module/lesson progress
//   catalog      — every PUBLISHED course (lms.courses.is_published), with an
//                  `enrolled` flag for the ones already on the person's list
//                  and an `enrollable` flag (see POST)
//
// POST { courseId } is the enroll write path — the publish bridge's other
// half. A course lands in the portal when the admin side publishes it
// (is_published) WITH its classes (published modules), and a customer can
// enroll when the course also has a PUBLISHED curriculum version
// (lms.course_versions.status = 'published') — the enrollment pins that
// version, exactly as lms.enrollments requires (course_version_id NOT NULL).
// A published course with no published version is a catalog listing only:
// enroll answers an honest 422 instead of writing a hollow enrollment.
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
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const userId = user.authUserId;

    const [profileRows, enrollmentRows, moduleProgressRows, lessonCounts, catalogRows, streakRows, readingRows] =
      await Promise.all([
        pgQuery<Record<string, any>>(
          `SELECT preferred_name, pronouns, bio, avatar_url, timezone,
                  language_preference, education_level, employment_status,
                  career_goals, marketing_opt_in, updated_at
             FROM lms.learner_profiles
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
                  total_estimated_hours, cover_image_url, category,
                  EXISTS (SELECT 1 FROM lms.course_versions v
                           WHERE v.course_id = lms.courses.id
                             AND v.status = 'published') AS enrollable
             FROM lms.courses WHERE is_published
            ORDER BY sort_order, title`,
        ).catch(() => []),
        pgQuery<Record<string, any>>(
          `SELECT enrollment_id, current_streak_days, longest_streak_days,
                  last_active_date, streak_type
             FROM lms.streak_tracking WHERE learner_user_id = $1
            ORDER BY updated_at DESC`,
          [userId],
        ).catch(() => []),
        pgQuery<Record<string, any>>(
          `SELECT id, content_item_id, course_id, lesson_id, resource_id,
                  reading_status, progress_percentage, current_page, total_pages,
                  current_section, time_spent_seconds, last_read_at, completed_at
             FROM lms.reading_progress WHERE user_id = $1
            ORDER BY last_read_at DESC NULLS LAST, updated_at DESC
            LIMIT 25`,
          [userId],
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

    const progressByKey = new Map<string, Record<string, any>>();
    for (const p of moduleProgressRows) {
      progressByKey.set(`${p.enrollment_id}:${p.module_id}`, p);
    }
    const lessonsByEnrollment = new Map<string, { completed: number; total: number }>();
    for (const l of lessonCounts) {
      lessonsByEnrollment.set(String(l.enrollment_id), l);
    }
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
      enrollable: Boolean(c.enrollable),
    }));

    const profileRow = profileRows[0] ?? null;

    // Cluster 3 portal homes: the learner's own streak rows
    // (lms.streak_tracking) and reading progress (lms.reading_progress),
    // read live for the signed-in learner; empty means none recorded yet.
    const streaks = streakRows.map((r) => ({
      enrollmentId: r.enrollment_id ? String(r.enrollment_id) : null,
      currentStreakDays: num(r.current_streak_days),
      longestStreakDays: num(r.longest_streak_days),
      lastActiveDate: iso(r.last_active_date),
      streakType: r.streak_type ? String(r.streak_type) : null,
    }));
    const readingProgress = readingRows.map((r) => ({
      id: String(r.id),
      contentItemId: r.content_item_id ? String(r.content_item_id) : null,
      courseId: r.course_id ? String(r.course_id) : null,
      lessonId: r.lesson_id ? String(r.lesson_id) : null,
      resourceId: r.resource_id ? String(r.resource_id) : null,
      readingStatus: r.reading_status ? String(r.reading_status) : null,
      progressPercentage:
        r.progress_percentage == null ? null : num(r.progress_percentage),
      currentPage: r.current_page == null ? null : num(r.current_page),
      totalPages: r.total_pages == null ? null : num(r.total_pages),
      currentSection: r.current_section ? String(r.current_section) : null,
      timeSpentSeconds:
        r.time_spent_seconds == null ? null : num(r.time_spent_seconds),
      lastReadAt: iso(r.last_read_at),
      completedAt: iso(r.completed_at),
    }));

    return noStore({
      learnerName: profileRow?.preferred_name ?? null,
      profile: profileRow
        ? {
            preferredName: profileRow.preferred_name ?? null,
            pronouns: profileRow.pronouns ?? null,
            bio: profileRow.bio ?? null,
            avatarUrl: profileRow.avatar_url ?? null,
            timezone: profileRow.timezone ?? null,
            languagePreference: profileRow.language_preference ?? null,
            educationLevel: profileRow.education_level ?? null,
            employmentStatus: profileRow.employment_status ?? null,
            careerGoals: profileRow.career_goals ?? null,
            marketingOptIn:
              profileRow.marketing_opt_in === null || profileRow.marketing_opt_in === undefined
                ? null
                : Boolean(profileRow.marketing_opt_in),
            updatedAt: iso(profileRow.updated_at),
          }
        : null,
      enrollments,
      catalog,
      streaks,
      readingProgress,
    });
  } catch (err: any) {
    console.error("[GET /api/customer/learn]", err);
    return NextResponse.json(
      { error: err?.message || "Failed to load your learning" },
      { status: 500 },
    );
  }
}

// ---------------------------------------------------------------------------
// POST /api/customer/learn { courseId } — enroll the signed-in person.
//
// Writes ONE real lms.enrollments row (status 'active', progress 0) under
// the course's own tenant, pinned to the course's current published version.
// Re-enrolling in a course the person already holds (any non-dropped status)
// is idempotent: the existing enrollment comes back, no duplicate is minted.
// ---------------------------------------------------------------------------
export async function POST(req: Request) {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const body = await req.json().catch(() => null);
    const courseId = String(body?.courseId || "");
    if (!courseId) {
      return noStore({ error: "course_required", message: "Choose a course to enroll in." }, 400);
    }

    const courseRows = await pgQuery<Record<string, any>>(
      `SELECT id, tenant_id, title, is_published, delivery_modes
         FROM lms.courses WHERE id = $1::uuid`,
      [courseId],
    );
    const course = courseRows[0];
    if (!course || !course.is_published) {
      return noStore(
        {
          error: "course_not_published",
          message: "That course isn't published yet, so it can't be enrolled in.",
        },
        404,
      );
    }

    // The version the enrollment pins: the current published version,
    // else the highest-numbered published one.
    const versionRows = await pgQuery<{ id: string }>(
      `SELECT id FROM lms.course_versions
        WHERE course_id = $1::uuid AND status = 'published'
        ORDER BY is_current DESC, version_number DESC
        LIMIT 1`,
      [courseId],
    );
    const version = versionRows[0];
    if (!version) {
      return noStore(
        {
          error: "curriculum_not_published",
          message:
            "This program is listed, but its curriculum hasn't been published yet — enrollment opens as soon as the school publishes it.",
        },
        422,
      );
    }

    const existingRows = await pgQuery<{ id: string }>(
      `SELECT id FROM lms.enrollments
        WHERE learner_user_id = $1 AND course_id = $2::uuid
          AND status NOT IN ('dropped', 'withdrawn', 'cancelled')
        ORDER BY enrolled_at DESC LIMIT 1`,
      [user.authUserId, courseId],
    );
    if (existingRows[0]) {
      return noStore({ ok: true, enrollmentId: String(existingRows[0].id), alreadyEnrolled: true });
    }

    const modes = Array.isArray(course.delivery_modes) ? course.delivery_modes : [];
    const deliveryMode = modes.length ? String(modes[0]) : "self_paced";

    const inserted = await pgQuery<{ id: string }>(
      `INSERT INTO lms.enrollments
         (id, tenant_id, learner_user_id, course_id, course_version_id,
          delivery_mode, status, enrolled_at, progress_percentage,
          is_minor, pinned_version_locked, metadata, created_at, updated_at)
       VALUES
         (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid,
          $5, 'active', now(), 0,
          false, false, '{"source":"customer_portal"}'::jsonb, now(), now())
       RETURNING id`,
      [String(course.tenant_id), user.authUserId, courseId, String(version.id), deliveryMode],
    );

    return noStore({ ok: true, enrollmentId: String(inserted[0].id), alreadyEnrolled: false });
  } catch (err: any) {
    console.error("[POST /api/customer/learn]", err);
    return NextResponse.json(
      { error: err?.message || "Failed to enroll" },
      { status: 500 },
    );
  }
}
