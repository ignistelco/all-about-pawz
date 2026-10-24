import { NextRequest, NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { pgQuery } from "@/lib/pg"
import { getProgramBySlug } from "@/lib/courses-data"

// POST /api/learn/enroll — the course-page enrollment flow (Jaizon
// 2026-10-21). The person signed in (Google or email), came back to the
// enrollment card, and set name / phone / address / chosen course. This:
//   1. Saves the contact details on their customer record (+ the LMS
//      learner profile's preferred name).
//   2. Writes ONE real lms.enrollments row — the same write the
//      customer portal's POST /api/customer/learn performs (published
//      course + published curriculum version required, idempotent).
// The client then redirects to /learn/classroom — the classroom
// canvas, the platform's Learn door (owner's ruling 2026-10-22) —
// where the enrollment opens as their course.
export const dynamic = "force-dynamic"

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "")

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForSiteFlow()
    if (!user) {
      return NextResponse.json(
        { error: "not_signed_in", message: "Sign in first — enrollment attaches to your account." },
        { status: 401 },
      )
    }

    const b = await req.json().catch(() => null)
    const slug = str(b?.slug, 80)
    const courseId = str(b?.courseId, 80)
    const name = str(b?.name)
    const phone = str(b?.phone, 40)
    const address = str(b?.address)
    const city = str(b?.city, 100)
    const state = str(b?.state, 100)
    const postalCode = str(b?.postalCode, 20)

    const program = slug ? getProgramBySlug(slug) : undefined
    if (!program && !courseId) {
      return NextResponse.json({ error: "course_required", message: "Choose a course to enroll in." }, { status: 400 })
    }
    if (!name || !phone || !address || !city || !state || !postalCode) {
      return NextResponse.json(
        { error: "details_required", message: "Name, phone, and full address are required to enroll." },
        { status: 400 },
      )
    }

    // The LMS course: by explicit uuid when the client carries one
    // (an LMS-only course), else the static track matched by CODE (the
    // lms slugs are the short codes: abt, aca, gro ...), else the
    // static slug re-read as an LMS slug (the detail-page fallback).
    // Every branch keeps the SAME published gates below.
    let courseRows: Record<string, any>[]
    if (/^[0-9a-f-]{36}$/i.test(courseId)) {
      courseRows = await pgQuery<Record<string, any>>(
        `SELECT id, tenant_id, title, is_published, delivery_modes
           FROM lms.courses WHERE id = $1::uuid AND is_published LIMIT 1`,
        [courseId],
      )
    } else if (program) {
      courseRows = await pgQuery<Record<string, any>>(
        `SELECT id, tenant_id, title, is_published, delivery_modes
           FROM lms.courses WHERE code = $1 AND is_published LIMIT 1`,
        [program.code],
      )
    } else {
      courseRows = await pgQuery<Record<string, any>>(
        `SELECT id, tenant_id, title, is_published, delivery_modes
           FROM lms.courses WHERE slug = $1 AND is_published LIMIT 1`,
        [slug],
      )
    }
    const course = courseRows[0]
    if (!course) {
      return NextResponse.json(
        { error: "course_not_published", message: "That course isn't published yet, so it can't be enrolled in." },
        { status: 404 },
      )
    }

    const versionRows = await pgQuery<{ id: string }>(
      `SELECT id FROM lms.course_versions
        WHERE course_id = $1::uuid AND status = 'published'
        ORDER BY is_current DESC, version_number DESC
        LIMIT 1`,
      [String(course.id)],
    )
    const version = versionRows[0]
    if (!version) {
      return NextResponse.json(
        {
          error: "curriculum_not_published",
          message:
            "This program is listed, but its curriculum hasn't been published yet — enrollment opens as soon as the school publishes it.",
        },
        { status: 422 },
      )
    }

    // Contact details → the customer record (theirs, by auth user id).
    const [firstName, ...rest] = name.split(/\s+/)
    const lastName = rest.join(" ")
    const updated = await pgQuery(
      `UPDATE public.customers
          SET "firstName" = $2, "lastName" = $3, phone = $4, address = $5,
              city = $6, state = $7, "postalCode" = $8
        WHERE "userId" = $1`,
      [user.authUserId, firstName, lastName, phone, address, city, state, postalCode],
    )
    void updated

    // Learner profile preferred name (best-effort, mirrors the portal).
    await pgQuery(
      `INSERT INTO lms.learner_profiles (id, tenant_id, user_id, preferred_name, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, now(), now())
       ON CONFLICT (user_id) DO UPDATE SET preferred_name = EXCLUDED.preferred_name, updated_at = now()`,
      [String(course.tenant_id), user.authUserId, name],
    ).catch(() => {})

    // The enrollment itself — same guards + shape as POST /api/customer/learn.
    const existingRows = await pgQuery<{ id: string }>(
      `SELECT id FROM lms.enrollments
        WHERE learner_user_id = $1 AND course_id = $2::uuid
          AND status NOT IN ('dropped', 'withdrawn', 'cancelled')
        ORDER BY enrolled_at DESC LIMIT 1`,
      [user.authUserId, String(course.id)],
    )
    if (existingRows[0]) {
      return NextResponse.json({ ok: true, enrollmentId: String(existingRows[0].id), courseId: String(course.id), alreadyEnrolled: true })
    }

    const modes = Array.isArray(course.delivery_modes) ? course.delivery_modes : []
    const deliveryMode = modes.length ? String(modes[0]) : "self_paced"

    const inserted = await pgQuery<{ id: string }>(
      `INSERT INTO lms.enrollments
         (id, tenant_id, learner_user_id, course_id, course_version_id,
          delivery_mode, status, enrolled_at, progress_percentage,
          is_minor, pinned_version_locked, metadata, created_at, updated_at)
       VALUES
         (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid,
          $5, 'active', now(), 0,
          false, false, '{"source":"course_page"}'::jsonb, now(), now())
       RETURNING id`,
      [String(course.tenant_id), user.authUserId, String(course.id), String(version.id), deliveryMode],
    )

    return NextResponse.json({ ok: true, enrollmentId: String(inserted[0].id), courseId: String(course.id), alreadyEnrolled: false })
  } catch (err) {
    console.error("[POST /api/learn/enroll]", err)
    return NextResponse.json(
      { error: "enroll_failed", message: "Enrollment could not be completed right now. Please try again." },
      { status: 500 },
    )
  }
}
