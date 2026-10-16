import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { pgQuery } from "@/lib/pg";
import { employeeUserId } from "@/lib/employee/staff";

export const dynamic = "force-dynamic";

// ============================================================================
// /api/employee/training — §6.5 Training & Resources (SA-137 View Training).
//
// The store question, settled from Sunny's text (census 2026-10-14):
//   · Employee Portal Tree §6.5: "Training & Resources ⚡ M12,M8" — and M12
//     is "LMS / Learn" in his shared-contracts datamap.
//   · Master Tree SA-137 (fired by A.11.3.6 View Training): "Displays
//     training. Behavior: Read-only, launch course."
//   · Admin data graph, Employee Portal: "Training assignments ← M12 LMS"
//     (admin writes → employee sees).
//   · Datamap pair M12 ↔ M9: "Learner portal — Same identity."
// So §6.5 reads the LMS (lms schema), NOT the staff-documents store — that
// is §6.1 Documents (crm_staff_documents, SA-134) — and NOT the completion
// register crm_staff_training_records (certificates/expiry, shown beside
// this face on the HR page; it has no course to launch).
//
// Identity is the SAME identity as every learner face: lms.enrollments'
// learner_user_id / learner_profiles' user_id ARE the person's auth id.
// The caller is resolved to their crm_staff row first (tenant predicate,
// the HR route's idiom via employeeUserId + resolveStaff below), and the
// LMS reads key on that staff row's user_id — so a staffer only ever sees
// their own training. LMS reads carry no tenant predicate because that is
// the platform's one learner idiom (/api/customer/learn reads identically
// keyed by identity); the LMS data set's tenant placement is a standing
// platform decision, not something this face forks.
//
// And Sunny, 2026-10-14 ~15:04 CDT (primary evidence): "the classroom
// canvas opens regardless of LMS course selection or mandated training —
// that's the beauty of the surface, it serves multiple audiences." So
// this face is a DOOR, not a second classroom: it shows the staffer their
// mandated/enrolled set from the one LMS and launches into the one
// canvas (mounted today at /customer/learn). Named seam for assembly:
// the canvas's data route is customer-session-scoped; its reads are
// already identity-keyed, so serving the employee audience there is a
// session-scope widening on the canvas side — not an employee-side build.
//
// Read by the action's own spec (SA-137): assignments/enrollments are
// written from the admin/LMS side; this face displays and launches.
// §6.5 completion (this build): Launch is per-course — each enrollment and
// catalog row carries a launchUrl into the one canvas (?course=<id>, which
// the canvas honors by opening that course), and a launch is RECORDED in
// crm_staff_training_records (POST action=launch) so the register the HR
// page shows beside this face reflects the staffer's real activity
// (status 'in_progress'; completions still land from the LMS/admin side).
// ============================================================================

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

async function resolveStaffByUserId(client: any, tenant: string, userId: string) {
  const s = await client.query(
    `SELECT id::text AS id, user_id::text AS user_id, display_name
       FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
    [tenant, userId],
  );
  return s.rows[0] ?? null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  try {
    const tenant = resolveTenantId(req);
    const staff = await withPg(async (client) => resolveStaffByUserId(client, tenant, userId));
    if (!staff) {
      return NextResponse.json({ staff: null, enrollments: [], catalog: [] });
    }

    // The LMS identity is the staff row's linked auth user. An unlinked
    // staff row has no learner identity — honest empty training, and the
    // catalog still shows what the Learning Center offers.
    const learnerId: string | null = staff.user_id ? String(staff.user_id) : null;

    const [enrollmentRows, catalogRows] = await Promise.all([
      learnerId
        ? pgQuery<Record<string, any>>(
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
            [learnerId],
          ).catch(() => [])
        : Promise.resolve([] as Record<string, any>[]),
      pgQuery<Record<string, any>>(
        `SELECT id, title, code, slug, description, course_type, difficulty_level,
                total_estimated_hours, cover_image_url, category
           FROM lms.courses WHERE is_published
          ORDER BY sort_order, title`,
      ).catch(() => []),
    ]);

    const enrollments = enrollmentRows.map((e) => ({
      id: String(e.id),
      status: String(e.status || ""),
      deliveryMode: String(e.delivery_mode || ""),
      enrolledAt: iso(e.enrolled_at),
      completedAt: iso(e.completed_at),
      lastActivityAt: iso(e.last_activity_at),
      progressPercentage: num(e.progress_percentage),
      launchUrl: `/customer/learn?course=${encodeURIComponent(String(e.course_id))}`,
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
    }));

    const enrolledCourseIds = new Set(enrollments.map((e) => e.course.id));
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
      launchUrl: `/customer/learn?course=${encodeURIComponent(String(c.id))}`,
    }));

    return NextResponse.json({
      staff: { id: String(staff.id), name: staff.display_name ?? null },
      enrollments,
      catalog,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load training" },
      { status: 500 },
    );
  }
}

// POST /api/employee/training { user_id, course_id, action: 'launch' } —
// record a course launch in the caller's OWN training register
// (crm_staff_training_records). One open ('in_progress') record per course
// per staffer: a repeat launch returns the existing record instead of
// stacking duplicates. The register keys on the course title (its design
// has no course_id column); the title is read from lms.courses, never
// taken from the request body.
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}));
  const userId = await employeeUserId(b.user_id ? String(b.user_id) : null);
  const courseId = String(b.course_id || "").trim();
  const action = String(b.action || "launch");
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  if (!courseId) {
    return NextResponse.json({ error: "course_id required" }, { status: 400 });
  }
  if (action !== "launch") {
    return NextResponse.json({ error: "action must be 'launch'" }, { status: 400 });
  }
  try {
    const tenant = resolveTenantId(req);
    const courseRows = await pgQuery<{ id: string; title: string }>(
      `SELECT id, title FROM lms.courses WHERE id = $1::uuid LIMIT 1`,
      [courseId],
    ).catch(() => []);
    const course = courseRows[0];
    if (!course) {
      return NextResponse.json({ error: "Course not found" }, { status: 404 });
    }
    const out = await withPg(async (client) => {
      const staff = await resolveStaffByUserId(client, tenant, userId);
      if (!staff) {
        return NextResponse.json({ error: "No staff profile is linked to your login" }, { status: 404 });
      }
      const existing = await client.query(
        `SELECT id::text AS id, status FROM public.crm_staff_training_records
          WHERE tenant_id = $1 AND staff_id = $2::uuid AND training_name = $3
            AND status IN ('in_progress', 'launched')
          ORDER BY created_at DESC LIMIT 1`,
        [tenant, staff.id, course.title],
      );
      if (existing.rows[0]) {
        return NextResponse.json({ ok: true, record: { id: existing.rows[0].id, status: existing.rows[0].status }, alreadyRecorded: true });
      }
      const ins = await client.query(
        `INSERT INTO public.crm_staff_training_records (tenant_id, staff_id, training_name, status)
         VALUES ($1, $2::uuid, $3, 'in_progress')
         RETURNING id::text AS id, status`,
        [tenant, staff.id, course.title],
      );
      return NextResponse.json({ ok: true, record: ins.rows[0] }, { status: 201 });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to record launch" },
      { status: 500 },
    );
  }
}
