import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { requireAdminApi } from "@/lib/admin/gate";

// ============================================================================
// POST /api/admin/lms/publish { courseId } — the publish bridge's admin
// half, as ONE action.
//
// The customer portal's contract (see /api/customer/learn): a course
// lands in the portal when it is published (lms.courses.is_published)
// WITH its classes (published modules), and a learner can enroll when
// the course also carries a PUBLISHED curriculum version — enrollments
// pin course_version_id, which is NOT NULL by design. Until now those
// were three separate manual steps across generic table APIs, and the
// catalog showed it: 15 published programs, exactly one published
// version, one enrollment ever. This action performs the whole bridge
// atomically in intent:
//
//   1. snapshot the course + its modules + their lessons and content
//      blocks into a new course_versions row (status 'published',
//      is_current — content_snapshot is required by the schema, it IS
//      the curriculum the enrollment pins);
//   2. publish the course's modules AND their lessons (the learner
//      reads require both flags — a cascade that stopped at modules
//      published courses whose lessons never reached a learner);
//   3. publish the course and point current_version_id at the snapshot.
// Quizzes keep their own publish state on purpose: a quiz carries
// availability windows and attempt limits, and opening assessments is
// the author's separate act (PATCH /api/admin/lms/quizzes/[id]).
//
// Republishing an already-published course mints the next version and
// makes it current — the same one action serves both. It publishes
// exactly the course named; what gets published stays the staff's call.
// ============================================================================

export async function POST(req: NextRequest) {
  // Admin gate (lib/admin/gate, the same gate the other /api/admin/*
  // routes use): Supabase Auth admin (platform_admins /
  // tenant_memberships) or the server-signed portal session resolving
  // to admin scope. Without it this route published any course ID it
  // was handed, unauthenticated — "admin publish is the only publish
  // gate" was a layout-level assumption, not an enforced check.
  const gate = await requireAdminApi();
  if (gate) return gate;

  const body = (await req.json().catch(() => null)) as { courseId?: string } | null;
  const courseId = String(body?.courseId || "");
  if (!courseId) {
    return NextResponse.json({ error: "missing_course" }, { status: 400 });
  }

  const courses = await pgQuery<Record<string, unknown>>(
    `SELECT * FROM lms.courses WHERE id = $1`,
    [courseId],
  );
  const course = courses[0];
  if (!course) {
    return NextResponse.json({ error: "course_not_found" }, { status: 404 });
  }
  const tenantId = String(course.tenant_id);

  const modules = await pgQuery<Record<string, unknown>>(
    `SELECT * FROM lms.modules WHERE course_id = $1 ORDER BY sort_order`,
    [courseId],
  );

  const lessons = await pgQuery<Record<string, unknown>>(
    `SELECT * FROM lms.lessons WHERE course_id = $1 ORDER BY sort_order`,
    [courseId],
  );

  const lessonIds = lessons.map((l) => String(l.id));
  const blocks = lessonIds.length
    ? await pgQuery<Record<string, unknown>>(
        `SELECT * FROM lms.content_blocks WHERE lesson_id = ANY($1::uuid[]) ORDER BY sort_order`,
        [lessonIds],
      )
    : [];

  const maxRows = await pgQuery<{ max: number }>(
    `SELECT COALESCE(MAX(version_number), 0) AS max FROM lms.course_versions WHERE course_id = $1`,
    [courseId],
  );
  const versionNumber = Number(maxRows[0]?.max ?? 0) + 1;

  await pgQuery(
    `UPDATE lms.course_versions SET is_current = false, updated_at = now()
      WHERE course_id = $1 AND is_current`,
    [courseId],
  );

  const created = await pgQuery<{ id: string }>(
    `INSERT INTO lms.course_versions
       (tenant_id, course_id, version_number, version_label, change_summary,
        status, published_at, is_current, content_snapshot)
     VALUES ($1, $2, $3, $4, $5, 'published', now(), true, $6::jsonb)
     RETURNING id`,
    [
      tenantId,
      courseId,
      versionNumber,
      `v${versionNumber}`,
      "Published to the portal from the curriculum bench",
      JSON.stringify({ course, modules, lessons, blocks, publishedAt: new Date().toISOString() }),
    ],
  );
  const version = created[0];
  if (!version) {
    return NextResponse.json({ error: "version_create_failed" }, { status: 500 });
  }

  await pgQuery(
    `UPDATE lms.modules SET is_published = true, updated_at = now() WHERE course_id = $1`,
    [courseId],
  );
  await pgQuery(
    `UPDATE lms.lessons SET is_published = true, updated_at = now() WHERE course_id = $1`,
    [courseId],
  );
  await pgQuery(
    `UPDATE lms.courses
        SET is_published = true,
            published_at = COALESCE(published_at, now()),
            current_version_id = $2,
            updated_at = now()
      WHERE id = $1`,
    [courseId, version.id],
  );

  return NextResponse.json({
    ok: true,
    courseId,
    title: course.title,
    versionId: version.id,
    versionNumber,
    modulesPublished: modules.length,
    lessonsPublished: lessons.length,
  });
}
