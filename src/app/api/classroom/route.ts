import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import {
  classroomLearner,
  classroomStoreReady,
  commandDay,
  getDaySnapshot,
  resolveCourse,
  visibleCourses,
} from "@/lib/lms/classroom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /api/classroom — the canvas's co-host view, re-pointed from the
// island store: the signed-in user's OWN classroom records (their
// per-course day snapshots) with OPEN raise-hand queue items across
// their courses, read from the same lms.classroom_* store /api/day
// writes. POST resolves against that store: CHECK_IN leaves the day
// in HUMAN_HANDOFF with a co-host event; RESOLVE_AND_CHECK_OUT closes
// the queue item (and its lms.human_escalation_routing record) and
// returns the day to Professor.

async function classroomsFor(userId: string, learnerName: string) {
  if (!(await classroomStoreReady())) return [];
  const courses = await visibleCourses(userId);
  const out: Record<string, unknown>[] = [];
  for (const course of courses) {
    const snapshot = await getDaySnapshot(userId, course);
    if (!snapshot?.day) continue;
    out.push({
      ...snapshot,
      courseTitle: course.title,
      courseArea: course.category || course.courseType || "",
      learnerName,
    });
  }
  return out;
}

export async function GET() {
  try {
    const learner = await classroomLearner();
    if (!learner) {
      return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
    }
    return NextResponse.json({
      classrooms: await classroomsFor(learner.userId, learner.name),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load Classroom." },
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
    const userId = learner.userId;
    const body = (await request.json()) as {
      command?: string;
      courseId?: number;
      dayId?: string;
      queueId?: string;
      resolution?: string;
    };
    const courseId = Number(body.courseId);
    const dayId = String(body.dayId || "");
    if (!Number.isInteger(courseId) || !dayId) {
      return NextResponse.json(
        { error: "A Day and course are required." },
        { status: 400 },
      );
    }
    if (!(await classroomStoreReady())) {
      return NextResponse.json(
        { error: "The classroom day store isn't enabled yet (migration 20261120 pending)." },
        { status: 503 },
      );
    }
    const course = await resolveCourse(userId, courseId);
    if (!course) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }
    const snapshot: any = await getDaySnapshot(userId, course);
    if (!snapshot?.day || String(snapshot.day.id) !== dayId) {
      return NextResponse.json({ error: "Learning Day not found." }, { status: 404 });
    }
    const tenant = course.tenantId;
    const queueId = String(body.queueId || "");

    if (body.command === "CHECK_IN") {
      await commandDay(tenant, userId, dayId, {}, "COHOST_CHECKED_IN", {
        queueId: queueId || null,
      });
    } else if (body.command === "RESOLVE_AND_CHECK_OUT") {
      const resolution = String(body.resolution || "Live mentoring completed.");
      if (queueId) {
        const rows = await pgQuery<{ escalation_id: string | null }>(
          `UPDATE lms.classroom_queue
              SET status = 'RESOLVED', resolution = $1, resolved_at = now()
            WHERE id = $2::uuid AND learner_user_id = $3
            RETURNING escalation_id`,
          [resolution, queueId, userId],
        ).catch(() => [] as { escalation_id: string | null }[]);
        const escalationId = rows[0]?.escalation_id;
        if (escalationId) {
          await pgQuery(
            `UPDATE lms.human_escalation_routing
                SET status = 'resolved', updated_at = now()
              WHERE id = $1::uuid`,
            [String(escalationId)],
          ).catch(() => []);
        }
      }
      await commandDay(tenant, userId, dayId, {
        state: "AWAITING_ATTEMPT",
      }, "COHOST_CHECKED_OUT", { queueId: queueId || null, resolution });
    } else {
      return NextResponse.json({ error: "Unknown Classroom command." }, { status: 400 });
    }
    return NextResponse.json({
      classrooms: await classroomsFor(userId, learner.name),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Classroom action failed." },
      { status: 500 },
    );
  }
}
