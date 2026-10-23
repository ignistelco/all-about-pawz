import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import {
  assignmentStates,
  breakLockedCourse,
  classroomLearner,
  iso,
  num,
  str,
  visibleCourses,
  type VisibleCourse,
} from "@/lib/lms/classroom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /api/school — the canvas's school snapshot, re-pointed from the
// island store to real lms records for the signed-in learner:
//   enrollments — lms.enrollments (+ the learner_profiles education
//                 level where one exists; support target / priority
//                 have no platform field, so they ride as null and
//                 the canvas's honest fallbacks render — never
//                 invented values).
//   grades      — lms.grade_book released rows, the same store and
//                 math as /api/customer/learn/sections "grades".
//   submissions — lms.artifact_submissions + lms.quiz_attempts states.
//   schedule    — blocks built ONLY from real dated records:
//                 lms.assignments due dates for the displayed date
//                 (the customer sections API's calendar approach).
//                 No dated records → an empty schedule, which the
//                 canvas renders honestly.
//   meetings    — [] (no meeting provider is connected; the canvas
//                 renders "No provider connected").

function todayInChicago(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const pick = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

async function snapshot(userId: string, currentBlockId?: string) {
  const courses = await visibleCourses(userId);
  const today = todayInChicago();
  const courseIds = courses.map((c) => c.uuid);
  const byUuid = new Map<string, VisibleCourse>(courses.map((c) => [c.uuid, c]));

  const [profileRows, gradeRows, dueRows, breakCourse, notificationRows] = await Promise.all([
    pgQuery<Record<string, any>>(
      `SELECT education_level FROM lms.learner_profiles
        WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1`,
      [userId],
    ).catch(() => [] as Record<string, any>[]),
    pgQuery<Record<string, any>>(
      `SELECT g.id, g.category, g.item_name, g.score, g.max_score,
              g.created_at, g.course_id, g.metadata->>'feedback' AS feedback,
              c.title AS course_title
         FROM lms.grade_book g
         LEFT JOIN lms.courses c ON c.id = g.course_id
        WHERE g.learner_user_id = $1 AND g.is_released
        ORDER BY g.created_at DESC LIMIT 200`,
      [userId],
    ).catch(() => [] as Record<string, any>[]),
    courseIds.length
      ? pgQuery<Record<string, any>>(
          `SELECT a.id, a.title, a.due_date, a.course_id
             FROM lms.assignments a
            WHERE a.is_published AND a.course_id = ANY($1::uuid[])
              AND a.due_date IS NOT NULL
              AND (a.due_date AT TIME ZONE 'America/Chicago')::date = $2::date
            ORDER BY a.due_date ASC`,
          [courseIds, today],
        ).catch(() => [] as Record<string, any>[])
      : Promise.resolve([] as Record<string, any>[]),
    breakLockedCourse(userId),
    // §6.16.1.1.5 — the learn notifications stream (lms.in_app_messages
    // addressed to this learner), newest first.
    pgQuery<Record<string, any>>(
      `SELECT id, message_body AS body, is_read, created_at, sender_type, course_id
         FROM lms.in_app_messages
        WHERE recipient_id = $1
        ORDER BY created_at DESC LIMIT 15`,
      [userId],
    ).catch(() => [] as Record<string, any>[]),
  ]);

  const level = str(profileRows[0]?.education_level);
  const { submissions } = await assignmentStates(userId, courses);

  const schedule = dueRows.map((r, i) => {
    const course = byUuid.get(String(r.course_id));
    const id = `assignment-${String(r.id)}`;
    return {
      id,
      courseId: course ? course.numericId : null,
      blockType: "ASSIGNMENT",
      title: String(r.title || ""),
      startsAt: iso(r.due_date),
      endsAt: iso(r.due_date),
      status: currentBlockId && id === currentBlockId ? "CURRENT" : "UPCOMING",
      deficiencyFocus: null,
      sequence: i + 1,
      courseTitle: course?.title,
    };
  });

  return {
    schoolDate: today,
    currentDate: today,
    isHistoricalSchedule: false,
    enrollments: courses.map((c) => ({
      courseId: c.numericId,
      title: c.title,
      area: c.category || c.courseType || "",
      grade: c.difficultyLevel || "",
      level,
      deficiencyFocus: null,
      priority: null,
      enrolledAt: c.enrolledAt,
    })),
    schedule,
    grades: gradeRows.map((g) => {
      const course = g.course_id ? byUuid.get(String(g.course_id)) : undefined;
      return {
        id: String(g.id),
        courseId: course ? course.numericId : null,
        courseTitle: str(g.course_title) ?? "",
        title: str(g.item_name) ?? "",
        category: str(g.category) ?? "",
        score: g.score == null ? null : num(g.score),
        possible: g.max_score == null ? null : num(g.max_score),
        status: "released",
        feedback: str(g.feedback) ?? "",
        gradedAt: iso(g.created_at),
      };
    }),
    submissions,
    meetings: [],
    inbox: [],
    notifications: notificationRows.map((n) => ({
      id: String(n.id),
      body: str(n.body) ?? "",
      isRead: Boolean(n.is_read),
      senderType: str(n.sender_type),
      courseId: n.course_id ? String(n.course_id) : null,
      createdAt: iso(n.created_at),
    })),
    unreadNotifications: notificationRows.filter((n) => !n.is_read).length,
    resources: [],
    events: [],
    breakCourseId: breakCourse ? breakCourse.numericId : null,
  };
}

export async function GET() {
  try {
    const learner = await classroomLearner();
    if (!learner) {
      return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
    }
    return NextResponse.json(await snapshot(learner.userId));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load the school day." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const learner = await classroomLearner();
    if (!learner) {
      return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
    }
    const body = (await request.json()) as { action?: string; id?: string; status?: string };
    if (body.action === "schedule-status") {
      // Schedule blocks are derived from assignment due dates (no
      // block store exists); the CURRENT marker is applied to the
      // returned snapshot so the canvas's agenda reflects the block
      // the learner opened. It is not persisted anywhere it would
      // pretend to be a record.
      const status = String(body.status || "UPCOMING");
      return NextResponse.json(
        await snapshot(learner.userId, status === "CURRENT" ? String(body.id || "") : undefined),
      );
    }
    if (body.action === "mark-notification-read") {
      // §6.16.1.1.5 — mark one of the learner's notifications read.
      const id = String((body as any).notificationId || body.id || "");
      if (/^[0-9a-f-]{36}$/i.test(id)) {
        await pgQuery(
          `UPDATE lms.in_app_messages SET is_read = true, read_at = now(), updated_at = now()
            WHERE id = $1::uuid AND recipient_id = $2`,
          [id, learner.userId],
        ).catch(() => []);
      }
      return NextResponse.json(await snapshot(learner.userId));
    }
    if (body.action === "update-profile") {
      // §6.16.1.1.8 — the canvas settings tool's write: the learner's
      // preferred name on their learner_profiles row (created on
      // first save when the row does not exist yet).
      const name = String((body as any).preferredName || "").trim().slice(0, 120);
      if (!name) return NextResponse.json({ error: "A name is required." }, { status: 400 });
      const updated = await pgQuery<{ id: string }>(
        `UPDATE lms.learner_profiles SET preferred_name = $2, updated_at = now()
          WHERE user_id = $1 RETURNING id`,
        [learner.userId, name],
      ).catch(() => [] as { id: string }[]);
      if (!updated.length) {
        const { TENANT_ID } = await import("@/lib/crm/enterprise");
        await pgQuery(
          `INSERT INTO lms.learner_profiles (tenant_id, user_id, preferred_name)
           VALUES ($1, $2, $3)
           ON CONFLICT DO NOTHING`,
          [TENANT_ID(), learner.userId, name],
        ).catch(() => []);
      }
      return NextResponse.json(await snapshot(learner.userId));
    }
    if (body.action === "meeting-status") {
      return NextResponse.json(
        { error: "No meeting provider is connected." },
        { status: 501 },
      );
    }
    return NextResponse.json({ error: "Unknown school action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "School action failed." },
      { status: 500 },
    );
  }
}
