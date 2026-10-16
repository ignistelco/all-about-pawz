import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";

// ============================================================================
// /api/customer/learn/home — the Learn HOME stack's own data route
// (§6.16.1.4 + §6.16.2 home widgets). The main /api/customer/learn route
// is owned by another crew, so every datum the home widgets need that
// the main payload does not carry is served here, learner-scoped to the
// signed-in person's auth id exactly like the main route.
//
// Real sources (all `lms`, verified against supabase/schema.sql):
//   badges        — lms.learner_badges JOIN lms.badges (name/type/points)
//   points        — lms.learner_points + lms.point_transactions
//   skillProgress — lms.skill_progress JOIN lms.skills; mastery is the
//                   average of the learner's real progress_percentage
//   confidence    — lms.ai_competency_assessments.ai_confidence_score
//                   (the only confidence-bearing learner source in lms)
//   streaks       — lms.streak_tracking (momentum derives from these
//                   + points_this_week on the client, from real rows)
//   submissions   — lms.artifact_submissions JOIN lms.assignments/courses
//   notes         — lms.learner_notes (the Saved Bullets widget)
//   reading       — lms.reading_progress JOIN lms.content_library_items
//                   for the book title the main payload does not carry,
//                   + lms.reading_list_items for the Next Book
//   schedule      — lms.live_sessions (enrolled courses) +
//                   lms.cohort_calendar (the learner's cohorts), windowed
//                   by ?range=day|week|quarter (24h / 7d / 91d)
//   due           — published lms.assignments due inside the window
//   nextLessons   — published lessons for enrolled courses the learner
//                   has not completed (lms.lesson_progress)
//   persona       — lms.ai_instructor_personas (active; avatar_url is
//                   the AI Instructor Portrait's real image source)
//
// Honest by construction: every query is fail-soft and a learner with
// no rows gets empty lists / null aggregates — never sample data.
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
const str = (v: unknown): string | null => (v == null ? null : String(v));

const RANGES = { day: 1, week: 7, quarter: 91 } as const;
type RangeKey = keyof typeof RANGES;

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
    const userId = user.authUserId;

    const rangeParam = String(req.nextUrl.searchParams.get("range") || "week");
    const range: RangeKey = (Object.keys(RANGES) as RangeKey[]).includes(rangeParam as RangeKey)
      ? (rangeParam as RangeKey)
      : "week";
    const windowDays = RANGES[range];
    const windowEnd = new Date(Date.now() + windowDays * 24 * 60 * 60 * 1000).toISOString();

    const enrollmentRows = await pgQuery<{ course_id: string; tenant_id: string }>(
      `SELECT DISTINCT course_id, tenant_id FROM lms.enrollments
        WHERE learner_user_id = $1 AND status NOT IN ('dropped', 'withdrawn', 'cancelled')`,
      [userId],
    ).catch(() => []);
    const courseIds = enrollmentRows.map((r) => String(r.course_id));

    const [
      badgeRows, pointsRows, txnRows, skillRows, confidenceRows, streakRows,
      submissionRows, noteRows, readingRows, listItemRows, personaRows,
    ] = await Promise.all([
      pgQuery<Record<string, any>>(
        `SELECT lb.id, lb.awarded_at, lb.is_displayed, lb.verification_code,
                b.name AS badge_name, b.slug AS badge_slug,
                b.badge_type, b.points_value, b.icon_url
           FROM lms.learner_badges lb
           LEFT JOIN lms.badges b ON b.id = lb.badge_id
          WHERE lb.learner_user_id = $1
          ORDER BY lb.awarded_at DESC LIMIT 25`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT total_points, points_this_week, points_this_month, last_earned_at
           FROM lms.learner_points WHERE learner_user_id = $1
          ORDER BY updated_at DESC LIMIT 1`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT id, points, reason, source_type, created_at
           FROM lms.point_transactions WHERE learner_user_id = $1
          ORDER BY created_at DESC LIMIT 10`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT sp.id, sp.competency_level, sp.progress_percentage,
                sp.last_assessment_score, sp.assessment_count, sp.is_signed_off,
                sp.signed_off_level, sp.last_assessed_at, s.name AS skill_name
           FROM lms.skill_progress sp
           LEFT JOIN lms.skills s ON s.id = sp.skill_id
          WHERE sp.learner_user_id = $1
          ORDER BY sp.progress_percentage DESC LIMIT 25`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT a.id, a.ai_confidence_score, a.final_competency_level,
                a.status, a.created_at, s.name AS skill_name
           FROM lms.ai_competency_assessments a
           LEFT JOIN lms.skills s ON s.id = a.skill_id
          WHERE a.learner_user_id = $1 AND a.ai_confidence_score IS NOT NULL
          ORDER BY a.created_at DESC LIMIT 25`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT enrollment_id, current_streak_days, longest_streak_days,
                last_active_date, streak_type
           FROM lms.streak_tracking WHERE learner_user_id = $1
          ORDER BY updated_at DESC`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT s.id, s.submitted_at, s.is_late, s.status, s.file_urls,
                a.title AS assignment_title, c.title AS course_title
           FROM lms.artifact_submissions s
           LEFT JOIN lms.assignments a ON a.id = s.assignment_id
           LEFT JOIN lms.courses c ON c.id = a.course_id
          WHERE s.learner_user_id = $1
          ORDER BY s.submitted_at DESC LIMIT 10`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT n.id, n.note_body, n.ai_summary, n.created_at, n.updated_at,
                c.title AS course_title
           FROM lms.learner_notes n
           LEFT JOIN lms.courses c ON c.id = n.course_id
          WHERE n.learner_user_id = $1
          ORDER BY n.updated_at DESC LIMIT 25`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT rp.id, rp.content_item_id, rp.course_id, rp.reading_status,
                rp.progress_percentage, rp.current_page, rp.total_pages,
                rp.current_section, rp.time_spent_seconds, rp.last_read_at,
                rp.completed_at, ci.title AS item_title,
                co.title AS course_title
           FROM lms.reading_progress rp
           LEFT JOIN lms.content_library_items ci ON ci.id = rp.content_item_id
           LEFT JOIN lms.courses co ON co.id = rp.course_id
          WHERE rp.user_id = $1
          ORDER BY rp.last_read_at DESC NULLS LAST, rp.updated_at DESC
          LIMIT 25`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT i.id, i.title, i.item_type, i.sort_order, i.is_required,
                i.content_item_id, l.name AS list_name
           FROM lms.reading_list_items i
           JOIN lms.reading_lists l ON l.id = i.reading_list_id AND l.created_by = $1
          ORDER BY l.created_at, i.sort_order
          LIMIT 50`,
        [userId],
      ).catch(() => []),
      pgQuery<Record<string, any>>(
        `SELECT id, name, display_name, avatar_url, tone_default, course_id
           FROM lms.ai_instructor_personas WHERE is_active
          ORDER BY created_at ASC LIMIT 10`,
        [],
      ).catch(() => []),
    ]);

    // Windowed schedule + due work + the lesson sequence. Course-scoped
    // reads are skipped entirely when the learner has no enrollments.
    const [sessionRows, eventRows, dueRows, lessonRows] = await Promise.all([
      courseIds.length
        ? pgQuery<Record<string, any>>(
            `SELECT s.id, s.title, s.session_type, s.starts_at, s.ends_at,
                    s.status, c.title AS course_title
               FROM lms.live_sessions s
               LEFT JOIN lms.courses c ON c.id = s.course_id
              WHERE s.course_id = ANY($1::uuid[])
                AND s.ends_at >= now() - interval '1 day'
                AND s.starts_at < $2::timestamptz
              ORDER BY s.starts_at LIMIT 50`,
            [courseIds, windowEnd],
          ).catch(() => [])
        : Promise.resolve([] as Record<string, any>[]),
      pgQuery<Record<string, any>>(
        `SELECT e.id, e.title, e.event_type, e.start_time, e.end_time, e.location
           FROM lms.cohort_calendar e
           JOIN lms.cohort_members m ON m.cohort_id = e.cohort_id
          WHERE m.learner_user_id = $1 AND m.status NOT IN ('dropped', 'withdrawn')
            AND e.end_time >= now() - interval '1 day'
            AND e.start_time < $2::timestamptz
          ORDER BY e.start_time LIMIT 50`,
        [userId, windowEnd],
      ).catch(() => []),
      courseIds.length
        ? pgQuery<Record<string, any>>(
            `SELECT a.id, a.title, a.assignment_type, a.due_date,
                    c.title AS course_title,
                    EXISTS (SELECT 1 FROM lms.artifact_submissions s
                             WHERE s.assignment_id = a.id AND s.learner_user_id = $2) AS submitted
               FROM lms.assignments a
               LEFT JOIN lms.courses c ON c.id = a.course_id
              WHERE a.is_published AND a.course_id = ANY($1::uuid[])
                AND a.due_date IS NOT NULL AND a.due_date >= now()
                AND a.due_date < $3::timestamptz
              ORDER BY a.due_date LIMIT 25`,
            [courseIds, userId, windowEnd],
          ).catch(() => [])
        : Promise.resolve([] as Record<string, any>[]),
      courseIds.length
        ? pgQuery<Record<string, any>>(
            `SELECT l.id, l.title, l.lesson_type, l.estimated_minutes,
                    m.title AS module_title, c.title AS course_title,
                    lp.status AS my_status
               FROM lms.lessons l
               JOIN lms.modules m ON m.id = l.module_id
               JOIN lms.courses c ON c.id = m.course_id
               LEFT JOIN lms.lesson_progress lp
                 ON lp.lesson_id = l.id AND lp.learner_user_id = $1
              WHERE l.is_published AND m.is_published AND c.id = ANY($2::uuid[])
                AND (lp.status IS NULL OR lp.status <> 'completed')
              ORDER BY c.title, m.sort_order, l.sort_order
              LIMIT 12`,
            [userId, courseIds],
          ).catch(() => [])
        : Promise.resolve([] as Record<string, any>[]),
    ]);

    const skillProgress = skillRows.map((r) => ({
      id: String(r.id),
      skillName: str(r.skill_name),
      competencyLevel: str(r.competency_level),
      progressPercentage: num(r.progress_percentage),
      lastAssessmentScore: r.last_assessment_score == null ? null : num(r.last_assessment_score),
      assessmentCount: num(r.assessment_count),
      isSignedOff: Boolean(r.is_signed_off),
      signedOffLevel: str(r.signed_off_level),
      lastAssessedAt: iso(r.last_assessed_at),
    }));
    const mastery =
      skillProgress.length > 0
        ? {
            averagePercentage:
              Math.round((skillProgress.reduce((a, s) => a + s.progressPercentage, 0) / skillProgress.length) * 10) / 10,
            skillsTracked: skillProgress.length,
            signedOffCount: skillProgress.filter((s) => s.isSignedOff).length,
            topSkill: skillProgress[0]
              ? { name: skillProgress[0].skillName, progressPercentage: skillProgress[0].progressPercentage }
              : null,
          }
        : null;

    const confidenceRowsOut = confidenceRows.map((r) => ({
      id: String(r.id),
      skillName: str(r.skill_name),
      confidenceScore: num(r.ai_confidence_score),
      finalCompetencyLevel: str(r.final_competency_level),
      status: str(r.status),
      assessedAt: iso(r.created_at),
    }));
    const confidence =
      confidenceRowsOut.length > 0
        ? {
            // ai_confidence_score scale is the AI's own (0-1 in the
            // admin surfaces' two-decimal rendering); the average is
            // reported on that same scale, never rescaled silently.
            averageScore:
              Math.round((confidenceRowsOut.reduce((a, c) => a + c.confidenceScore, 0) / confidenceRowsOut.length) * 100) / 100,
            latestScore: confidenceRowsOut[0].confidenceScore,
            latestLevel: confidenceRowsOut[0].finalCompetencyLevel,
            assessmentsCount: confidenceRowsOut.length,
            latestAt: confidenceRowsOut[0].assessedAt,
          }
        : null;

    const readingProgress = readingRows.map((r) => ({
      id: String(r.id),
      title: str(r.item_title) ?? str(r.course_title),
      contentItemId: r.content_item_id ? String(r.content_item_id) : null,
      readingStatus: str(r.reading_status),
      progressPercentage: num(r.progress_percentage),
      currentPage: r.current_page == null ? null : num(r.current_page),
      totalPages: r.total_pages == null ? null : num(r.total_pages),
      currentSection: str(r.current_section),
      timeSpentSeconds: num(r.time_spent_seconds),
      lastReadAt: iso(r.last_read_at),
      completedAt: iso(r.completed_at),
    }));
    const currentBook =
      readingProgress.find((r) => r.readingStatus === "in_progress") ??
      readingProgress.find((r) => r.readingStatus !== "completed") ??
      null;
    const completedItemIds = new Set(
      readingProgress.filter((r) => r.readingStatus === "completed").map((r) => r.contentItemId).filter(Boolean),
    );
    const nextListItem = listItemRows.find(
      (r) =>
        String(r.id) !== currentBook?.id &&
        (!r.content_item_id || !completedItemIds.has(String(r.content_item_id))) &&
        (!currentBook?.contentItemId || String(r.content_item_id ?? "") !== currentBook.contentItemId),
    );
    const nextBook = nextListItem
      ? {
          id: String(nextListItem.id),
          title: str(nextListItem.title),
          itemType: str(nextListItem.item_type),
          listName: str(nextListItem.list_name),
          isRequired: Boolean(nextListItem.is_required),
        }
      : null;

    const schedule = [
      ...sessionRows.map((r) => ({
        id: `session-${String(r.id)}`,
        kind: "live_session" as const,
        title: str(r.title) ?? "",
        detail: str(r.course_title),
        startsAt: iso(r.starts_at),
        endsAt: iso(r.ends_at),
        status: str(r.status),
      })),
      ...eventRows.map((r) => ({
        id: `event-${String(r.id)}`,
        kind: "cohort_event" as const,
        title: str(r.title) ?? "",
        detail: str(r.location),
        startsAt: iso(r.start_time),
        endsAt: iso(r.end_time),
        status: str(r.event_type),
      })),
    ].sort((a, b) => String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? "")));

    const totalTimeSpentSeconds = readingProgress.reduce((a, r) => a + r.timeSpentSeconds, 0);

    return noStore({
      range,
      badges: badgeRows.map((r) => ({
        id: String(r.id),
        name: str(r.badge_name),
        slug: str(r.badge_slug),
        badgeType: str(r.badge_type),
        pointsValue: r.points_value == null ? null : num(r.points_value),
        iconUrl: str(r.icon_url),
        awardedAt: iso(r.awarded_at),
        isDisplayed: Boolean(r.is_displayed),
        verificationCode: str(r.verification_code),
      })),
      points: pointsRows[0]
        ? {
            totalPoints: num(pointsRows[0].total_points),
            pointsThisWeek: num(pointsRows[0].points_this_week),
            pointsThisMonth: num(pointsRows[0].points_this_month),
            lastEarnedAt: iso(pointsRows[0].last_earned_at),
          }
        : null,
      pointTransactions: txnRows.map((r) => ({
        id: String(r.id),
        points: num(r.points),
        reason: str(r.reason),
        sourceType: str(r.source_type),
        createdAt: iso(r.created_at),
      })),
      skillProgress,
      mastery,
      confidence,
      confidenceRows: confidenceRowsOut,
      streaks: streakRows.map((r) => ({
        enrollmentId: r.enrollment_id ? String(r.enrollment_id) : null,
        currentStreakDays: num(r.current_streak_days),
        longestStreakDays: num(r.longest_streak_days),
        lastActiveDate: iso(r.last_active_date),
        streakType: str(r.streak_type),
      })),
      submissions: submissionRows.map((r) => ({
        id: String(r.id),
        assignmentTitle: str(r.assignment_title),
        courseTitle: str(r.course_title),
        submittedAt: iso(r.submitted_at),
        isLate: Boolean(r.is_late),
        status: str(r.status),
        fileCount: Array.isArray(r.file_urls) ? r.file_urls.length : 0,
      })),
      notes: noteRows.map((r) => ({
        id: String(r.id),
        body: str(r.note_body) ?? "",
        aiSummary: str(r.ai_summary),
        courseTitle: str(r.course_title),
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      })),
      readingProgress,
      currentBook,
      nextBook,
      readingTime: {
        totalSeconds: totalTimeSpentSeconds,
        inProgressCount: readingProgress.filter((r) => r.readingStatus === "in_progress").length,
        completedCount: readingProgress.filter((r) => r.readingStatus === "completed").length,
      },
      schedule,
      dueAssignments: dueRows.map((r) => ({
        id: String(r.id),
        title: str(r.title) ?? "",
        assignmentType: str(r.assignment_type),
        dueDate: iso(r.due_date),
        courseTitle: str(r.course_title),
        submitted: Boolean(r.submitted),
      })),
      nextLessons: lessonRows.map((r) => ({
        id: String(r.id),
        title: str(r.title) ?? "",
        lessonType: str(r.lesson_type),
        estimatedMinutes: r.estimated_minutes == null ? null : num(r.estimated_minutes),
        moduleTitle: str(r.module_title),
        courseTitle: str(r.course_title),
        myStatus: str(r.my_status),
      })),
      persona: personaRows[0]
        ? {
            id: String(personaRows[0].id),
            name: str(personaRows[0].name),
            displayName: str(personaRows[0].display_name),
            avatarUrl: str(personaRows[0].avatar_url),
            toneDefault: str(personaRows[0].tone_default),
            courseId: personaRows[0].course_id ? String(personaRows[0].course_id) : null,
          }
        : null,
      enrolledCourseCount: courseIds.length,
    });
  } catch (err: any) {
    console.error("[GET /api/customer/learn/home]", err);
    return NextResponse.json({ error: err?.message || "Failed to load home" }, { status: 500 });
  }
}
