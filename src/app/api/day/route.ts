import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { gatewayChat } from "@/lib/ai/gateway";
import {
  allWorkItems,
  appendProfessorMessage,
  breakLockedCourse,
  classroomLearner,
  classroomStoreReady,
  commandDay,
  currentCheck,
  getDaySnapshot,
  listProfessorMessages,
  loadCourseWork,
  num,
  openDay,
  raiseHandEscalation,
  recordDayEvent,
  resolveCourse,
  setLessonProgress,
  str,
  type VisibleCourse,
  type CourseWork,
} from "@/lib/lms/classroom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /api/day — the canvas's school-day state machine, ported from the
// island route's command semantics (OPEN_DAY, CHECK_IN, ASK_PROFESSOR,
// SUBMIT_ATTEMPT, ADVANCE, RETURN_TO_LESSON, START_ASSIGNMENT,
// TAKE_BREAK, END_BREAK, RAISE_HAND, RESUME_WITH_PROFESSOR, CLOSE_DAY)
// onto platform stores:
//   day state / events / attempts / queue — lms.classroom_* (migration
//     20261120). Until that migration is applied in Supabase the store
//     probe fails and every day write answers an honest 503; reads
//     return no day. Nothing is faked in-process.
//   professor turns — lms.conversations/conversation_messages, replies
//     through the shared AI gateway with feature "classroom_professor"
//     (every call records via lib/ai/log-invocation). Attempt grading
//     goes through the same gateway as JSON; when the gateway cannot
//     answer, SUBMIT_ATTEMPT refuses honestly (503) rather than
//     recording a grade nobody gave — the learner's draft survives.
//   learning records — ADVANCE completes the lesson via the
//     learning-loop writer (lms.lesson_progress); quiz work also
//     lands in lms.quiz_attempts; assignment work also lands in
//     lms.artifact_submissions (draft at open, submitted on pass).

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

const STORE_PENDING =
  "The classroom day store isn't enabled yet — its record (migration 20261120) is written and waiting to be applied in Supabase. Your courses, notes and files still work.";

async function respond(userId: string, course: VisibleCourse) {
  return NextResponse.json({
    course: { id: course.numericId, uuid: course.uuid, title: course.title },
    day: await getDaySnapshot(userId, course),
    messages: await listProfessorMessages(userId, course),
  });
}

export async function GET(request: NextRequest) {
  const learner = await classroomLearner();
  if (!learner) return fail("not_signed_in", 401);
  const courseId = Number(request.nextUrl.searchParams.get("courseId"));
  if (!Number.isInteger(courseId)) return fail("Choose a course.");
  const course = await resolveCourse(learner.userId, courseId);
  if (!course) return fail("Course not found.", 404);
  return respond(learner.userId, course);
}

interface Grade {
  passed: boolean;
  score: number;
  misconception: string;
  feedback: string;
  evidenceSummary: string;
  nextQuestion: string;
}

async function gradeAttempt(args: {
  course: VisibleCourse;
  work: CourseWork;
  lessonIndex: number;
  workKind: string;
  workTitle: string;
  currentItem: string;
  stage: string;
  response: string;
}): Promise<Grade | null> {
  const lesson = args.work.sections[args.lessonIndex] || null;
  const system = `You are the server-side evaluator for an All About Pawz classroom attempt.
Evaluate the learner's reasoning against the lesson and active check.
Do not require exact wording. For LESSON work, passed means the learner demonstrated the core idea.
For ASSIGNMENT work, passed means the response is ready to submit against the stated task; it does not establish lesson mastery.
For QUIZ work, passed means the response demonstrates the quiz item well enough to submit; it remains a formative quiz result and does not automatically establish lesson mastery.
score must be between 0 and 1 and is formative confidence, not a recorded grade.
feedback must be addressed to the learner and must never reveal a complete target answer.
If unsuccessful, identify one misconception and give only the instructional move allowed by STAGE:
AWAITING_ATTEMPT or REFRAME: restate what the task asks.
CITED_NUDGE: direct the learner to inspect the named source without paraphrasing it into the answer.
RETEACH: use a different, non-isomorphic example.
REPRESENT: provide a parallel question testing the same concept.
nextQuestion must be a parallel question without its answer. On success it should request a brief teach-back.
Respond with ONLY a JSON object: {"passed": boolean, "score": number, "misconception": string, "feedback": string, "evidenceSummary": string, "nextQuestion": string}.
LESSON: ${JSON.stringify(lesson)}
WORK TYPE: ${args.workKind}
WORK TITLE: ${args.workTitle}
ACTIVE CHECK OR ASSIGNMENT: ${args.currentItem}
STAGE: ${args.stage}`;
  const raw = await gatewayChat(
    [
      { role: "system", content: system },
      { role: "user", content: `Learner response: ${args.response}` },
    ],
    { maxTokens: 700, json: true, feature: "classroom_professor" },
  );
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Grade>;
    if (typeof parsed.passed !== "boolean" || typeof parsed.feedback !== "string") {
      return null;
    }
    return {
      passed: parsed.passed,
      score: Math.max(0, Math.min(1, Number(parsed.score) || 0)),
      misconception: String(parsed.misconception || ""),
      feedback: parsed.feedback,
      evidenceSummary: String(parsed.evidenceSummary || ""),
      nextQuestion: String(parsed.nextQuestion || ""),
    };
  } catch {
    return null;
  }
}

// Assignment platform leg: draft at open, submitted on a passing
// attempt — the artifact_submissions shapes /api/customer/learn/
// submissions writes (incl. its end-of-day due-date convention).
async function writeAssignmentSubmission(
  userId: string,
  course: VisibleCourse,
  assignmentId: string,
  opts: { submit: boolean; text: string },
): Promise<void> {
  const rows = await pgQuery<Record<string, any>>(
    `SELECT id, tenant_id, due_date, late_submission_allowed
       FROM lms.assignments WHERE id = $1::uuid LIMIT 1`,
    [assignmentId],
  ).catch(() => [] as Record<string, any>[]);
  const a = rows[0];
  if (!a) return;
  const existing = await pgQuery<Record<string, any>>(
    `SELECT id, status FROM lms.artifact_submissions
      WHERE assignment_id = $1::uuid AND learner_user_id = $2
      ORDER BY created_at DESC LIMIT 1`,
    [assignmentId, userId],
  ).catch(() => [] as Record<string, any>[]);
  const current = existing[0];
  const status = String(current?.status || "");

  if (!opts.submit) {
    if (!current) {
      await pgQuery(
        `INSERT INTO lms.artifact_submissions
           (tenant_id, assignment_id, learner_user_id, enrollment_id,
            text_content, file_urls, is_late, status)
         VALUES ($1, $2::uuid, $3, $4::uuid, NULL, $5, false, 'draft')`,
        [String(a.tenant_id), assignmentId, userId, course.enrollmentId, []],
      ).catch(() => []);
    }
    return;
  }
  if (current && status !== "draft" && status !== "returned") return;
  const due = a.due_date ? new Date(a.due_date as any) : null;
  const deadline =
    due == null
      ? null
      : due.getUTCHours() === 0 && due.getUTCMinutes() === 0 && due.getUTCSeconds() === 0
        ? due.getTime() + 24 * 60 * 60 * 1000 - 1
        : due.getTime();
  const isLate = deadline != null && Date.now() > deadline;
  if (current) {
    await pgQuery(
      `UPDATE lms.artifact_submissions
          SET status = $1, text_content = $2, submitted_at = now(),
              is_late = $3, updated_at = now()
        WHERE id = $4::uuid`,
      [status === "returned" ? "resubmitted" : "submitted", opts.text || null, isLate, String(current.id)],
    ).catch(() => []);
  } else {
    await pgQuery(
      `INSERT INTO lms.artifact_submissions
         (tenant_id, assignment_id, learner_user_id, enrollment_id,
          text_content, file_urls, submitted_at, is_late, status)
       VALUES ($1, $2::uuid, $3, $4::uuid, $5, $6, now(), $7, 'submitted')`,
      [String(a.tenant_id), assignmentId, userId, course.enrollmentId, opts.text || null, [], isLate],
    ).catch(() => []);
  }
}

export async function POST(request: NextRequest) {
  try {
    const learner = await classroomLearner();
    if (!learner) return fail("not_signed_in", 401);
    const userId = learner.userId;
    const body = (await request.json()) as Record<string, any>;
    const courseId = Number(body.courseId);
    if (!Number.isInteger(courseId)) return fail("Choose a course.");
    const course = await resolveCourse(userId, courseId);
    if (!course) return fail("Course not found.", 404);
    const tenant = course.tenantId;

    if (!(await classroomStoreReady())) return fail(STORE_PENDING, 503);

    const breakCourse = await breakLockedCourse(userId);
    if (breakCourse && body.command !== "END_BREAK") {
      return fail("A school-day break is active. Resume that break before starting instructional work.");
    }

    const work = await loadCourseWork(course.uuid);

    if (body.command === "OPEN_DAY") {
      const mode = ["SPRINT", "SHIFT", "FULL_DAY"].includes(body.mode) ? body.mode : "SPRINT";
      const id = await openDay(userId, course, mode, work);
      if (!id) return fail(STORE_PENDING, 503);
      return respond(userId, course);
    }

    let snapshot: any = await getDaySnapshot(userId, course);
    if (!snapshot?.day) return fail("Open the Day first.");
    const day = snapshot.day;
    const dayId = String(day.id);

    if (day.state === "CLOSED") return fail("This block has ended. Open a new block to continue.");
    if (body.command === "ADVANCE" && day.state !== "TEACHING") {
      return fail("Complete the active check before advancing.");
    }
    if (body.command === "ASK_PROFESSOR" && day.state === "HUMAN_HANDOFF") {
      return fail("Resume with Professor after the handoff before asking for instruction.");
    }

    if (body.command === "CHECK_IN") {
      await commandDay(tenant, userId, dayId, {
        state: "AWAITING_ATTEMPT",
        sentiment: String(body.sentiment || "Ready"),
      }, "SENTIMENT_RECORDED", { sentiment: String(body.sentiment || "Ready") });
    } else if (body.command === "TAKE_BREAK") {
      await commandDay(tenant, userId, dayId, {
        state: "BREAK_LOCKED",
        priorState: day.state,
        breakEndsAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      }, "BREAK_STARTED", {
        durationMinutes: 15,
        next: work.sections[day.currentLesson + 1]?.title || "Continue the lesson",
      });
    } else if (body.command === "END_BREAK") {
      if (!day.breakEndsAt || Date.now() < new Date(day.breakEndsAt).getTime()) {
        return fail("The break is still in progress. Professor will resume when the timer ends.");
      }
      await commandDay(tenant, userId, dayId, {
        state: day.priorState || "AWAITING_ATTEMPT",
        breakEndsAt: null,
        priorState: null,
      }, "BREAK_ENDED", {});
    } else if (body.command === "START_ASSIGNMENT") {
      if (["BREAK_LOCKED", "HUMAN_HANDOFF", "CLOSED"].includes(day.state)) {
        return fail("Finish the current Day state before opening an assignment.");
      }
      const item = allWorkItems(work).find((i) => i.key === String(body.assignmentKey || ""));
      if (!item) return fail("Assignment not found.");
      if (item.assignmentId) {
        await writeAssignmentSubmission(userId, course, item.assignmentId, { submit: false, text: "" });
      }
      await commandDay(tenant, userId, dayId, {
        state: "AWAITING_ATTEMPT",
        currentItem: item.prompt,
        cycleStep: 0,
        activeWorkKind: item.kind === "Quiz" ? "QUIZ" : "ASSIGNMENT",
        activeWorkKey: item.key,
        activeWorkTitle: item.title,
      }, "ASSIGNMENT_OPENED", { assignmentKey: item.key, title: item.title, kind: item.kind });
      const workLabel = item.kind === "Quiz" ? "quiz" : item.kind === "Project" ? "project" : "assignment";
      await appendProfessorMessage(
        userId, tenant, course, "professor",
        `We are now working on the ${workLabel} “${item.title}.” I'll help you interpret the task, question your reasoning, and evaluate your submission without doing the work for you. Start by explaining how you plan to approach it.`,
      );
    } else if (body.command === "RETURN_TO_LESSON") {
      await commandDay(tenant, userId, dayId, {
        state: "AWAITING_ATTEMPT",
        currentItem: currentCheck(work, day.currentLesson),
        cycleStep: 0,
        activeWorkKind: "LESSON",
        activeWorkKey: null,
        activeWorkTitle: null,
      }, "LESSON_RESUMED", { lessonIndex: day.currentLesson });
    } else if (body.command === "ADVANCE") {
      if (day.activeWorkKind === "ASSIGNMENT" || day.activeWorkKind === "QUIZ") {
        return fail("Return to the lesson before advancing.");
      }
      // The learning record: completing the current lesson lands in
      // lms.lesson_progress through the learning-loop writer.
      const lessonId = work.lessonIds[day.currentLesson];
      if (lessonId) {
        await setLessonProgress(userId, lessonId, "complete").catch(() => undefined);
      }
      const next = day.currentLesson + 1;
      if (next >= work.sections.length) {
        await commandDay(tenant, userId, dayId, {
          state: "CLOSED",
          closed: true,
          recap: `You completed ${snapshot.attempts.filter((a: any) => a.passed).length} demonstrated checks in ${course.title}.`,
          homework: work.practice[0]?.title || "Explain today's strongest idea to someone else.",
          forecast: "Next time, Professor will begin with retrieval practice from today's evidence.",
        }, "DAY_CLOSED", { via: "ADVANCE" });
      } else {
        await commandDay(tenant, userId, dayId, {
          state: "AWAITING_ATTEMPT",
          currentLesson: next,
          currentItem: currentCheck(work, next),
          cycleStep: 0,
          activeWorkKind: "LESSON",
          activeWorkKey: null,
          activeWorkTitle: null,
        }, "LESSON_ADVANCED", { lessonIndex: next, lessonTitle: work.sections[next]?.title });
      }
    } else if (body.command === "RAISE_HAND") {
      const reason = String(body.reason || "Learner requested help").slice(0, 500);
      const recent = snapshot.attempts.slice(-4);
      const context = {
        item: day.currentItem,
        lessonIndex: day.currentLesson,
        lessonTitle:
          day.activeWorkKind === "ASSIGNMENT" || day.activeWorkKind === "QUIZ"
            ? day.activeWorkTitle
            : work.sections[day.currentLesson]?.title,
        workKind: day.activeWorkKind,
        workKey: day.activeWorkKey,
        state: day.state,
        cycleStep: day.cycleStep,
        attempts: recent.map((a: any) => ({
          attempt: a.attemptNo,
          stage: a.stage,
          passed: a.passed,
          misconception: a.misconception,
          response: a.response,
        })),
        source: course.code || course.title,
        requestedAction: "Mentor the learner at the current point without supplying the answer.",
      };
      const escalationId = await raiseHandEscalation(userId, tenant, reason, context);
      await pgQuery(
        `INSERT INTO lms.classroom_queue
           (tenant_id, day_id, learner_user_id, course_id, reason, status, context, escalation_id)
         VALUES ($1, $2::uuid, $3, $4::uuid, $5, 'OPEN', $6::jsonb, $7::uuid)`,
        [tenant, dayId, userId, course.uuid, reason, JSON.stringify(context), escalationId],
      ).catch(() => []);
      await commandDay(tenant, userId, dayId, { state: "HUMAN_HANDOFF" }, "HAND_RAISED", {
        reason,
        boundedAttemptCount: recent.length,
      });
    } else if (body.command === "RESUME_WITH_PROFESSOR") {
      await commandDay(tenant, userId, dayId, { state: "AWAITING_ATTEMPT" }, "PROFESSOR_RESUMED", {});
    } else if (body.command === "ASK_PROFESSOR") {
      const message = String(body.message || "").trim().slice(0, 4000);
      if (!message) return fail("Enter a question.");
      const lesson = work.sections[day.currentLesson] || null;
      const system = `You are Professor conducting an active learning Day in the All About Pawz classroom.
You are the instructor responsible for one next instructional move.
COURSE TITLE: ${course.title}
Do not invent or rename the course. Refer to the given title.
Ground all factual course claims in the supplied lesson. Teach one idea at a time.
Never reveal an answer to the active check or hidden grading criteria.
If the learner asks for the answer, reframe or point to the source instead.
Be warm, concise, and direct. End with one useful learner action.
DAY STATE: ${day.state}
ACTIVE WORK TYPE: ${day.activeWorkKind}
ACTIVE WORK TITLE: ${day.activeWorkTitle || lesson?.title || ""}
ACTIVE CHECK OR ASSIGNMENT: ${day.currentItem || ""}
LESSON: ${JSON.stringify(lesson)}`;
      await appendProfessorMessage(userId, tenant, course, "learner", message);
      const history = (await listProfessorMessages(userId, course)).slice(-12);
      const reply =
        (await gatewayChat(
          [
            { role: "system", content: system },
            ...history.map((m) => ({
              role: m.role === "professor" ? "assistant" : "user",
              content: m.content,
            })),
          ],
          { maxTokens: 600, feature: "classroom_professor" },
        )) ||
        (lesson?.lesson
          ? `Here's what your companion says on that:\n\n${lesson.lesson.slice(0, 700)}${lesson.lesson.length > 700 ? "…" : ""}\n\n(Professor's full answers are briefly unavailable — that excerpt is straight from the companion for “${lesson.title}”.)`
          : `Professor's full answers are briefly unavailable. Re-read the current lesson in your companion, then ask me again in a moment.`);
      await appendProfessorMessage(userId, tenant, course, "professor", reply);
      await recordDayEvent(tenant, dayId, userId, "PROFESSOR_INSTRUCTION", {
        learnerMessage: message,
        response: reply,
      });
    } else if (body.command === "SUBMIT_ATTEMPT") {
      const response = String(body.response || "").trim().slice(0, 6000);
      if (!response) return fail("Explain your thinking before submitting.");
      if (!["AWAITING_ATTEMPT", "REFRAME", "CITED_NUDGE", "RETEACH", "REPRESENT"].includes(day.state)) {
        return fail("The Day is not currently awaiting an attempt.");
      }
      const stage = day.state;
      const workKind =
        day.activeWorkKind === "QUIZ" ? "QUIZ" : day.activeWorkKind === "ASSIGNMENT" ? "ASSIGNMENT" : "LESSON";
      const workKey = day.activeWorkKey || null;
      const item = workKey ? allWorkItems(work).find((i) => i.key === workKey) : undefined;
      const grade = await gradeAttempt({
        course,
        work,
        lessonIndex: day.currentLesson,
        workKind,
        workTitle: day.activeWorkTitle || work.sections[day.currentLesson]?.title || course.title,
        currentItem: day.currentItem || "",
        stage,
        response,
      });
      if (!grade) {
        return fail(
          "Professor can't review attempts right now. Your writing is still in the box — try again in a moment.",
          503,
        );
      }
      const attemptNo =
        snapshot.attempts.filter((a: any) =>
          workKind !== "LESSON"
            ? a.workKind === workKind && a.workKey === workKey
            : a.workKind === "LESSON" && a.lessonIndex === day.currentLesson,
        ).length + 1;
      const nextCycle = grade.passed ? 0 : day.cycleStep + 1;
      const nextState = grade.passed
        ? "TEACHING"
        : nextCycle === 1
          ? "REFRAME"
          : nextCycle === 2
            ? "CITED_NUDGE"
            : nextCycle === 3
              ? "RETEACH"
              : "REPRESENT";

      // Platform legs first, so the canvas attempt can link them.
      let quizAttemptId: string | null = null;
      if (workKind === "QUIZ" && item?.quizId) {
        const prior = await pgQuery<{ n: number }>(
          `SELECT count(*)::int AS n FROM lms.quiz_attempts
            WHERE quiz_id = $1::uuid AND learner_user_id = $2`,
          [item.quizId, userId],
        ).catch(() => [] as { n: number }[]);
        const inserted = await pgQuery<{ id: string }>(
          `INSERT INTO lms.quiz_attempts
             (tenant_id, quiz_id, learner_user_id, enrollment_id, attempt_number,
              submitted_at, score, max_score, percentage, is_passed, status,
              answers, metadata)
           VALUES ($1, $2::uuid, $3, $4::uuid, $5, now(), $6, 1, $7, $8,
                   'submitted', $9::jsonb, $10::jsonb)
           RETURNING id`,
          [
            tenant,
            item.quizId,
            userId,
            course.enrollmentId,
            num(prior[0]?.n) + 1,
            grade.score,
            Math.round(grade.score * 1000) / 10,
            grade.passed,
            JSON.stringify(
              item.questionId ? { [item.questionId]: { text: response } } : { text: response },
            ),
            JSON.stringify({
              source: "classroom_canvas",
              workKey,
              professorFeedback: grade.feedback,
              misconception: grade.misconception,
            }),
          ],
        ).catch(() => [] as { id: string }[]);
        quizAttemptId = inserted[0]?.id ? String(inserted[0].id) : null;
      }
      if (workKind === "ASSIGNMENT" && item?.assignmentId) {
        await writeAssignmentSubmission(userId, course, item.assignmentId, {
          submit: grade.passed,
          text: response,
        });
        if (!grade.passed) {
          // Keep the working text on the draft so nothing is lost.
          await pgQuery(
            `UPDATE lms.artifact_submissions SET text_content = $1, updated_at = now()
              WHERE assignment_id = $2::uuid AND learner_user_id = $3 AND status = 'draft'`,
            [response, item.assignmentId, userId],
          ).catch(() => []);
        }
      }

      await pgQuery(
        `INSERT INTO lms.classroom_attempts
           (tenant_id, day_id, learner_user_id, course_id, lesson_index, item,
            attempt_no, response, score, passed, stage, misconception,
            feedback, evidence_summary, work_kind, work_key, quiz_attempt_id)
         VALUES ($1, $2::uuid, $3, $4::uuid, $5, $6, $7, $8, $9, $10, $11,
                 $12, $13, $14, $15, $16, $17::uuid)`,
        [
          tenant, dayId, userId, course.uuid, day.currentLesson, day.currentItem,
          attemptNo, response, grade.score, grade.passed, stage,
          grade.misconception, grade.feedback, grade.evidenceSummary,
          workKind, workKey, quizAttemptId,
        ],
      ).catch(() => []);

      await appendProfessorMessage(userId, tenant, course, "learner", response);
      await appendProfessorMessage(userId, tenant, course, "professor", grade.feedback);
      await commandDay(tenant, userId, dayId, {
        state: nextState,
        cycleStep: nextCycle,
        currentItem:
          !grade.passed && nextState === "REPRESENT" && grade.nextQuestion
            ? grade.nextQuestion
            : day.currentItem,
      }, grade.passed ? "ATTEMPT_ACCEPTED" : "ATTEMPT_NEEDS_WORK", {
        attemptNo,
        score: grade.score,
        stage,
        nextState,
        misconception: grade.misconception,
        evidenceSummary: grade.evidenceSummary,
        workKind,
        workKey,
      });

      if (!grade.passed && nextCycle >= 3) {
        const context = {
          item: day.currentItem,
          lessonIndex: day.currentLesson,
          lessonTitle: workKind !== "LESSON" ? day.activeWorkTitle : work.sections[day.currentLesson]?.title,
          workKind,
          workKey,
          state: nextState,
          cycleStep: nextCycle,
          attempts: [
            ...snapshot.attempts.slice(-2).map((a: any) => ({
              attempt: a.attemptNo, response: a.response, misconception: a.misconception,
            })),
            { attempt: attemptNo, response, misconception: grade.misconception },
          ],
          source: course.code || course.title,
          requestedAction: "Review the misconception and decide whether live mentoring is useful.",
        };
        const escalationId = await raiseHandEscalation(userId, tenant, "Repeated difficulty", context);
        await pgQuery(
          `INSERT INTO lms.classroom_queue
             (tenant_id, day_id, learner_user_id, course_id, reason, status, context, escalation_id)
           VALUES ($1, $2::uuid, $3, $4::uuid, 'Repeated difficulty', 'OPEN', $5::jsonb, $6::uuid)`,
          [tenant, dayId, userId, course.uuid, JSON.stringify(context), escalationId],
        ).catch(() => []);
      }
    } else if (body.command === "CLOSE_DAY") {
      await commandDay(tenant, userId, dayId, {
        state: "CLOSED",
        closed: true,
        recap: `Today you worked through ${snapshot.attempts.length} recorded attempt${snapshot.attempts.length === 1 ? "" : "s"}.`,
        homework: work.practice[0]?.title || "Write a short teach-back from today's lesson.",
        forecast: work.sections[day.currentLesson + 1]?.title || "Retrieval practice and course review",
      }, "DAY_CLOSED", {});
    } else {
      return fail("Unknown Day command.");
    }

    return respond(userId, course);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "The Day command failed.", 500);
  }
}
