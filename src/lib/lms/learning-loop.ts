// ============================================================================
// learning-loop — the learn → assess → grade machinery behind the customer
// portal's lesson viewer and Quick Check (Customer Portal Tree §6.16.3 /
// §6.16.5). Until now the portal could only LIST lessons and quizzes from
// lms metadata; nothing served lesson content, nothing accepted an answer,
// and lms.grade_book had no writer at all. This module is those three
// missing legs, written against the real lms stores:
//
//   LEARN   getLessonDetail     — lesson content_body + ordered
//                                 content_blocks, enrollment-gated, with the
//                                 learner's own progress and prev/next
//                                 navigation inside the module.
//           setLessonProgress   — upserts lms.lesson_progress
//                                 (start / complete) for the enrolled learner.
//   ASSESS  getQuizDetail       — quiz + its questions (question_bank via
//                                 quiz_questions) with correct answers
//                                 stripped; the client never sees them
//                                 before submitting.
//           submitQuizAttempt   — grades objective questions server-side,
//                                 records lms.quiz_attempts +
//                                 lms.quiz_attempt_answers in one
//                                 transaction, and — when every question is
//                                 auto-gradable — lands the grade in
//                                 lms.grade_book so the existing grades
//                                 surface reads a real row.
//   GRADE   (read side already exists: /api/customer/learn/sections
//           "grades" reads lms.grade_book; this module is its writer.)
//
// ACCESS RULE (the entitlement boundary the sections API already uses):
// the learner must hold an active enrollment in the content's course.
// Publication governs discovery (the section lists stay publish-gated and
// are untouched); an enrolled learner opening a lesson or quiz by its
// direct link is served it, with draft state flagged in the payload —
// nothing here publishes anything, and no surface lists drafts.
//
// QUESTION JSONB CONVENTIONS (no prior code read or wrote these columns;
// this module defines the contract):
//   question_bank.answer_options — array of {"id","text"} (bare strings
//     are tolerated: the string is both id and text).
//   question_bank.correct_answer — multiple_choice / true_false: the
//     correct option id (string, or {"id"}); multiple_select: an array
//     of option ids; fill_blank: the accepted text (string, {"text"},
//     or an array of accepted strings).
//   learner answers — {"selected": "<option id>"} for single-answer,
//     {"selected": ["<id>", ...]} for multiple_select, {"text": "..."}
//     for short_answer / essay / fill_blank and every other type.
// Text answers are never auto-graded: they are stored with is_correct
// NULL and flagged for review, and the attempt stays "submitted" (no
// grade_book row) until a human grades them. (Schema note:
// quiz_attempt_answers.points_earned is NOT NULL, so a pending answer
// stores 0 = "nothing earned yet"; the API result still reports its
// points as null until a human grades it.)
//
// Content is rendered as TEXT by the pages, never as raw HTML: lesson
// bodies and blocks are authored/AI-drafted text, and injecting them as
// markup would be an XSS door the moment drafted content lands.
// ============================================================================

import { getPg, pgQuery, pgQueryStrict } from "@/lib/pg";
import {
  pinnedVersionById,
  byCurriculumOrder,
  byBlockOrder,
} from "@/lib/lms/pinned";
import { signMuxToken, MuxSigningKeyError } from "@/lib/mux";
import { recordXapiStatement } from "@/lib/lms/xapi";

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

const str = (v: unknown): string | null => (v == null ? null : String(v));

const ACTIVE_ENROLLMENT = `status NOT IN ('dropped', 'withdrawn', 'cancelled')`;

// ---------------------------------------------------------------------------
// PROGRESS ROLLUP — lesson_progress is written per lesson, but until now
// nothing rolled it up: lms.module_progress had readers (the portal
// dashboard) and no writer, lms.course_completions had no writer at all,
// and lms.check_course_completion — the schema's own completion
// evaluator — had no caller, so the completion triggers (credential
// issuance, skill signoffs) could never fire. reconcileProgress() is
// that missing leg: after a lesson-progress or quiz write it recomputes
// the touched module's row, the enrollment's overall percentage, and —
// when the evaluator says the course is complete — records the
// completion (idempotent on the (tenant_id, enrollment_id) unique key,
// which is what fires those triggers) and closes the enrollment.
// Companion-write posture matches the xAPI writes it sits beside: the
// learning write it follows has already committed, and a rollup
// failure is logged, never converted into a fake success.
// ---------------------------------------------------------------------------

export async function reconcileProgress(input: {
  tenantId: string;
  enrollmentId: string;
  learnerUserId: string;
  courseId: string;
  moduleId?: string | null;
}): Promise<void> {
  try {
    const { tenantId, enrollmentId, learnerUserId, courseId } = input;

    if (input.moduleId) {
      const rows = await pgQuery<{ total: number; done: number; started: number }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE lp.status = 'completed')::int AS done,
                count(*) FILTER (WHERE lp.status IN ('in_progress', 'completed'))::int AS started
           FROM lms.lessons l
           LEFT JOIN lms.lesson_progress lp
             ON lp.lesson_id = l.id AND lp.enrollment_id = $2
          WHERE l.module_id = $1`,
        [input.moduleId, enrollmentId],
      );
      const total = num(rows[0]?.total);
      const done = num(rows[0]?.done);
      const started = num(rows[0]?.started);
      const pct = total > 0 ? Math.round((done / total) * 10000) / 100 : 0;
      const status =
        total > 0 && done === total ? "completed" : started > 0 ? "in_progress" : "not_started";
      await pgQuery(
        `INSERT INTO lms.module_progress
           (tenant_id, enrollment_id, module_id, learner_user_id, status,
            lessons_total, lessons_completed, progress_percentage,
            time_spent_seconds, started_at, completed_at, last_accessed_at, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0,
                 CASE WHEN $5 = 'not_started' THEN NULL ELSE now() END,
                 CASE WHEN $5 = 'completed' THEN now() ELSE NULL END,
                 now(), '{}'::jsonb)
         ON CONFLICT (tenant_id, enrollment_id, module_id) DO UPDATE SET
            status = EXCLUDED.status,
            lessons_total = EXCLUDED.lessons_total,
            lessons_completed = EXCLUDED.lessons_completed,
            progress_percentage = EXCLUDED.progress_percentage,
            started_at = COALESCE(lms.module_progress.started_at, EXCLUDED.started_at),
            completed_at = CASE WHEN EXCLUDED.status = 'completed'
                                THEN COALESCE(lms.module_progress.completed_at, now())
                                ELSE lms.module_progress.completed_at END,
            last_accessed_at = now(),
            updated_at = now()`,
        [tenantId, enrollmentId, input.moduleId, learnerUserId, status, total, done, pct],
      );
    }

    const courseRows = await pgQuery<{ total: number; done: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE lp.status = 'completed')::int AS done
         FROM lms.lessons l
         LEFT JOIN lms.lesson_progress lp
           ON lp.lesson_id = l.id AND lp.enrollment_id = $2
        WHERE l.course_id = $1`,
      [courseId, enrollmentId],
    );
    const cTotal = num(courseRows[0]?.total);
    const cDone = num(courseRows[0]?.done);
    const cPct = cTotal > 0 ? Math.round((cDone / cTotal) * 10000) / 100 : 0;
    await pgQuery(
      `UPDATE lms.enrollments
          SET progress_percentage = $3, last_activity_at = now(), updated_at = now()
        WHERE id = $1 AND tenant_id = $2`,
      [enrollmentId, tenantId, cPct],
    );

    const evalRows = await pgQuery<{ ok: boolean }>(
      `SELECT lms.check_course_completion($1, $2) AS ok`,
      [tenantId, enrollmentId],
    );
    if (evalRows[0]?.ok) {
      const inserted = await pgQuery<{ id: string }>(
        `INSERT INTO lms.course_completions
           (tenant_id, enrollment_id, learner_user_id, course_id,
            completed_at, is_passed, certificate_issued, metadata)
         VALUES ($1, $2, $3, $4, now(), true, false,
                 '{"source":"learning-loop"}'::jsonb)
         ON CONFLICT (tenant_id, enrollment_id) DO NOTHING
         RETURNING id`,
        [tenantId, enrollmentId, learnerUserId, courseId],
      );
      await pgQuery(
        `UPDATE lms.enrollments
            SET status = 'completed', completed_at = COALESCE(completed_at, now()),
                progress_percentage = 100, updated_at = now()
          WHERE id = $1 AND tenant_id = $2 AND status <> 'completed'`,
        [enrollmentId, tenantId],
      );
      if (inserted[0]) {
        await recordXapiStatement({
          userId: learnerUserId,
          verb: "completed",
          objectType: "course",
          objectId: courseId,
          tenantId,
          result: { completion: true },
          context: { enrollmentId },
        });
      }
    }
  } catch (err) {
    console.error("[learning-loop] reconcileProgress failed (learning write unaffected)", err);
  }
}

// ---------------------------------------------------------------------------
// Shared lookups
// ---------------------------------------------------------------------------

interface EnrollmentRow {
  id: string;
  courseVersionId: string | null;
}

async function activeEnrollment(
  learnerUserId: string,
  courseId: string,
): Promise<EnrollmentRow | null> {
  const rows = await pgQueryStrict<{ id: string; course_version_id: string | null }>(
    `SELECT id, course_version_id FROM lms.enrollments
      WHERE learner_user_id = $1 AND course_id = $2 AND ${ACTIVE_ENROLLMENT}
      ORDER BY enrolled_at ASC
      LIMIT 1`,
    [learnerUserId, courseId],
  );
  const r = rows[0];
  return r ? { id: r.id, courseVersionId: r.course_version_id } : null;
}

// ---------------------------------------------------------------------------
// LEARN — lesson detail + progress
// ---------------------------------------------------------------------------

export interface LessonBlock {
  id: string;
  blockType: string | null;
  title: string | null;
  body: string | null;
  content: Record<string, unknown> | null;
  sortOrder: number;
  isRequired: boolean;
}

export interface LessonNavItem {
  id: string;
  title: string;
  isPublished: boolean;
}

export interface LessonQuickCheck {
  id: string;
  title: string;
  quizType: string | null;
  isPublished: boolean;
  passingScore: number | null;
}

export interface LessonDetail {
  id: string;
  title: string;
  description: string | null;
  lessonType: string | null;
  contentBody: string | null;
  estimatedMinutes: number | null;
  isRequired: boolean;
  isPublished: boolean;
  moduleId: string;
  moduleTitle: string;
  moduleIsPublished: boolean;
  courseId: string;
  courseTitle: string;
  blocks: LessonBlock[];
  myStatus: string | null;
  myProgress: number | null;
  myCompletedAt: string | null;
  previous: LessonNavItem | null;
  next: LessonNavItem | null;
  quickChecks: LessonQuickCheck[];
}

export type LessonDetailResult =
  | { ok: true; lesson: LessonDetail }
  | { ok: false; reason: "not_found" | "not_enrolled" };

export async function getLessonDetail(
  learnerUserId: string,
  lessonId: string,
): Promise<LessonDetailResult> {
  const rows = await pgQueryStrict<Record<string, any>>(
    `SELECT l.id, l.title, l.description, l.lesson_type, l.content_body,
            l.estimated_minutes, l.is_required, l.is_published,
            m.id AS module_id, m.title AS module_title,
            m.is_published AS module_published,
            c.id AS course_id, c.title AS course_title
       FROM lms.lessons l
       JOIN lms.modules m ON m.id = l.module_id
       JOIN lms.courses c ON c.id = m.course_id
      WHERE l.id = $1`,
    [lessonId],
  );
  const liveLesson = rows[0];
  if (!liveLesson) return { ok: false, reason: "not_found" };

  const enrollment = await activeEnrollment(learnerUserId, String(liveLesson.course_id));
  if (!enrollment) return { ok: false, reason: "not_enrolled" };

  // Pinned-version serving (lib/lms/pinned): when the enrollment pins a
  // version, the lesson, its module, its blocks and its siblings come
  // from that version's snapshot — a later republish must not rewrite
  // this learner's course. A lesson absent from the pinned snapshot is
  // not part of this learner's course at all. Progress and quick checks
  // are not versioned content and keep reading live in both branches.
  const pinned = enrollment.courseVersionId
    ? await pinnedVersionById(enrollment.courseVersionId)
    : null;

  let lesson: Record<string, any>;
  let blockRows: Record<string, any>[];
  let siblingRows: Record<string, any>[];
  if (pinned) {
    const snapLesson = pinned.lessons.find((l) => String(l.id) === lessonId);
    if (!snapLesson) return { ok: false, reason: "not_found" };
    const snapModule = pinned.modules.find(
      (m) => String(m.id) === String(snapLesson.module_id),
    );
    lesson = {
      ...snapLesson,
      // The snapshot IS the published curriculum for this learner, even
      // though the copied rows still carry their draft-time flags.
      is_published: true,
      module_title: snapModule?.title ?? liveLesson.module_title,
      module_published: true,
      course_id: String(liveLesson.course_id),
      course_title: pinned.course?.title ?? liveLesson.course_title,
    };
    blockRows = byBlockOrder(
      pinned.blocks.filter((b) => String(b.lesson_id) === lessonId),
    );
    siblingRows = byCurriculumOrder(
      pinned.lessons.filter(
        (l) => String(l.module_id) === String(snapLesson.module_id),
      ),
    ).map((l) => ({ id: l.id, title: l.title, is_published: true }));
  } else {
    lesson = liveLesson;
    [blockRows, siblingRows] = await Promise.all([
      pgQueryStrict<Record<string, any>>(
        `SELECT id, block_type, title, body, content, sort_order, is_required
           FROM lms.content_blocks
          WHERE lesson_id = $1
          ORDER BY sort_order, created_at`,
        [lessonId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, title, is_published
           FROM lms.lessons
          WHERE module_id = $1
          ORDER BY sort_order, title`,
        [String(lesson.module_id)],
      ),
    ]);
  }

  const [progressRows, quizRows] = await Promise.all([
    pgQueryStrict<Record<string, any>>(
      `SELECT status, progress_percentage, completed_at
         FROM lms.lesson_progress
        WHERE lesson_id = $1 AND learner_user_id = $2
        LIMIT 1`,
      [lessonId, learnerUserId],
    ),
    pgQueryStrict<Record<string, any>>(
      `SELECT id, title, quiz_type, is_published, passing_score
         FROM lms.quizzes
        WHERE lesson_id = $1
        ORDER BY created_at`,
      [lessonId],
    ),
  ]);

  const siblings: LessonNavItem[] = siblingRows.map((r) => ({
    id: String(r.id),
    title: str(r.title) ?? "",
    isPublished: Boolean(r.is_published),
  }));
  const idx = siblings.findIndex((s) => s.id === lessonId);
  const progress = progressRows[0];

  return {
    ok: true,
    lesson: {
      id: String(lesson.id),
      title: str(lesson.title) ?? "",
      description: str(lesson.description),
      lessonType: str(lesson.lesson_type),
      contentBody: str(lesson.content_body),
      estimatedMinutes:
        lesson.estimated_minutes == null ? null : num(lesson.estimated_minutes),
      isRequired: Boolean(lesson.is_required),
      isPublished: Boolean(lesson.is_published),
      moduleId: String(lesson.module_id),
      moduleTitle: str(lesson.module_title) ?? "",
      moduleIsPublished: Boolean(lesson.module_published),
      courseId: String(lesson.course_id),
      courseTitle: str(lesson.course_title) ?? "",
      blocks: blockRows.map((r) => ({
        id: String(r.id),
        blockType: str(r.block_type),
        title: str(r.title),
        body: str(r.body),
        content:
          r.content && typeof r.content === "object"
            ? (r.content as Record<string, unknown>)
            : null,
        sortOrder: num(r.sort_order),
        isRequired: Boolean(r.is_required),
      })),
      myStatus: progress ? str(progress.status) : null,
      myProgress:
        progress?.progress_percentage == null
          ? null
          : num(progress.progress_percentage),
      myCompletedAt: progress ? iso(progress.completed_at) : null,
      previous: idx > 0 ? siblings[idx - 1] : null,
      next: idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null,
      quickChecks: quizRows.map((r) => ({
        id: String(r.id),
        title: str(r.title) ?? "",
        quizType: str(r.quiz_type),
        isPublished: Boolean(r.is_published),
        passingScore: r.passing_score == null ? null : num(r.passing_score),
      })),
    },
  };
}

export type LessonProgressResult =
  | { ok: true; status: string; progressPercentage: number }
  | { ok: false; reason: "not_found" | "not_enrolled" | "write_failed" };

export async function setLessonProgress(
  learnerUserId: string,
  lessonId: string,
  action: "start" | "complete",
): Promise<LessonProgressResult> {
  const rows = await pgQuery<Record<string, any>>(
    `SELECT l.id, m.id AS module_id, c.id AS course_id, c.tenant_id AS tenant_id
       FROM lms.lessons l
       JOIN lms.modules m ON m.id = l.module_id
       JOIN lms.courses c ON c.id = m.course_id
      WHERE l.id = $1`,
    [lessonId],
  );
  const lesson = rows[0];
  if (!lesson) return { ok: false, reason: "not_found" };

  const enrollment = await activeEnrollment(learnerUserId, String(lesson.course_id));
  if (!enrollment) return { ok: false, reason: "not_enrolled" };

  const client = await getPg();
  try {
    await client.query("BEGIN");
    const existing = await client.query(
      `SELECT id, status FROM lms.lesson_progress
        WHERE lesson_id = $1 AND learner_user_id = $2
        FOR UPDATE`,
      [lessonId, learnerUserId],
    );
    const current = existing.rows[0] as { id: string; status: string } | undefined;

    if (action === "complete") {
      if (current) {
        await client.query(
          `UPDATE lms.lesson_progress
              SET status = 'completed', progress_percentage = 100,
                  completed_at = COALESCE(completed_at, now()),
                  started_at = COALESCE(started_at, now()),
                  last_accessed_at = now(), updated_at = now()
            WHERE id = $1`,
          [current.id],
        );
      } else {
        await client.query(
          `INSERT INTO lms.lesson_progress
             (tenant_id, enrollment_id, lesson_id, learner_user_id, status,
              progress_percentage, started_at, completed_at, last_accessed_at)
           VALUES ($1, $2, $3, $4, 'completed', 100, now(), now(), now())`,
          [String(lesson.tenant_id), enrollment.id, lessonId, learnerUserId],
        );
      }
      await client.query("COMMIT");
      // §13.6 — roll the lesson write up: module row, enrollment
      // percentage, and course completion when the evaluator says so.
      await reconcileProgress({
        tenantId: String(lesson.tenant_id),
        enrollmentId: enrollment.id,
        learnerUserId,
        courseId: String(lesson.course_id),
        moduleId: String(lesson.module_id),
      });
      // §6.16.12.10 — xAPI statement for the completed lesson.
      await recordXapiStatement({
        userId: learnerUserId,
        verb: "completed",
        objectType: "lesson",
        objectId: lessonId,
        tenantId: String(lesson.tenant_id),
        result: { completion: true },
        context: { courseId: String(lesson.course_id) },
      });
      return { ok: true, status: "completed", progressPercentage: 100 };
    }

    // action === "start": never demote a completed lesson.
    if (current?.status === "completed") {
      await client.query("COMMIT");
      return { ok: true, status: "completed", progressPercentage: 100 };
    }
    if (current) {
      await client.query(
        `UPDATE lms.lesson_progress
            SET status = 'in_progress',
                started_at = COALESCE(started_at, now()),
                last_accessed_at = now(), updated_at = now()
          WHERE id = $1`,
        [current.id],
      );
    } else {
      await client.query(
        `INSERT INTO lms.lesson_progress
           (tenant_id, enrollment_id, lesson_id, learner_user_id, status,
            progress_percentage, started_at, last_accessed_at)
         VALUES ($1, $2, $3, $4, 'in_progress', 0, now(), now())`,
        [String(lesson.tenant_id), enrollment.id, lessonId, learnerUserId],
      );
    }
    await client.query("COMMIT");
    await reconcileProgress({
      tenantId: String(lesson.tenant_id),
      enrollmentId: enrollment.id,
      learnerUserId,
      courseId: String(lesson.course_id),
      moduleId: String(lesson.module_id),
    });
    await recordXapiStatement({
      userId: learnerUserId,
      verb: "experienced",
      objectType: "lesson",
      objectId: lessonId,
      tenantId: String(lesson.tenant_id),
      context: { courseId: String(lesson.course_id) },
    });
    return { ok: true, status: "in_progress", progressPercentage: 0 };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[learning-loop] setLessonProgress failed", err);
    return { ok: false, reason: "write_failed" };
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// ASSESS — quiz detail + attempt submission
// ---------------------------------------------------------------------------

export interface QuizOption {
  id: string;
  text: string;
}

export interface QuizQuestion {
  questionId: string;
  questionType: string;
  questionText: string;
  options: QuizOption[];
  pointsPossible: number;
  isRequired: boolean;
  sortOrder: number;
}

export interface QuizDetail {
  id: string;
  title: string;
  description: string | null;
  instructions: string | null;
  quizType: string | null;
  isPublished: boolean;
  lessonId: string | null;
  passingScore: number | null;
  timeLimitMinutes: number | null;
  maxAttempts: number | null;
  showResultsToLearner: boolean;
  showCorrectAnswers: boolean;
  courseId: string;
  courseTitle: string;
  questions: QuizQuestion[];
  myAttempts: number;
  attemptsRemaining: number | null;
  available: boolean;
  unavailableReason: "not_yet_open" | "closed" | "attempt_limit" | null;
}

export type QuizDetailResult =
  | { ok: true; quiz: QuizDetail }
  | { ok: false; reason: "not_found" | "not_enrolled" };

function normalizeOptions(raw: unknown): QuizOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((o): QuizOption | null => {
      if (typeof o === "string") return { id: o, text: o };
      if (o && typeof o === "object") {
        const rec = o as Record<string, unknown>;
        const id = str(rec.id) ?? str(rec.value) ?? str(rec.text);
        const text = str(rec.text) ?? str(rec.label) ?? id;
        if (id != null && text != null) return { id, text };
      }
      return null;
    })
    .filter((o): o is QuizOption => o !== null);
}

const OBJECTIVE_TYPES = new Set(["multiple_choice", "multiple_select", "true_false"]);

function correctOptionIds(raw: unknown): string[] {
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw)) {
    return raw.flatMap((v) =>
      typeof v === "string"
        ? [v]
        : v && typeof v === "object" && str((v as Record<string, unknown>).id)
          ? [String((v as Record<string, unknown>).id)]
          : [],
    );
  }
  if (raw && typeof raw === "object") {
    const id = str((raw as Record<string, unknown>).id);
    if (id) return [id];
  }
  return [];
}

function acceptedTexts(raw: unknown): string[] {
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw)) {
    return raw.flatMap((v) =>
      typeof v === "string"
        ? [v]
        : v && typeof v === "object" && str((v as Record<string, unknown>).text)
          ? [String((v as Record<string, unknown>).text)]
          : [],
    );
  }
  if (raw && typeof raw === "object") {
    const t = str((raw as Record<string, unknown>).text);
    if (t) return [t];
  }
  return [];
}

interface QuestionRow {
  qqId: string;
  questionId: string;
  questionType: string;
  questionText: string;
  options: QuizOption[];
  correctAnswer: unknown;
  explanation: string | null;
  pointsPossible: number;
  isRequired: boolean;
  sortOrder: number;
}

async function loadQuizRow(quizId: string): Promise<Record<string, any> | null> {
  const rows = await pgQuery<Record<string, any>>(
    `SELECT q.id, q.title, q.description, q.instructions, q.quiz_type,
            q.is_published, q.lesson_id, q.passing_score,
            q.time_limit_minutes, q.max_attempts, q.shuffle_questions,
            q.shuffle_answers, q.show_results_to_learner,
            q.show_correct_answers, q.available_from, q.available_until,
            c.id AS course_id, c.title AS course_title,
            c.tenant_id AS tenant_id
       FROM lms.quizzes q
       JOIN lms.courses c ON c.id = q.course_id
      WHERE q.id = $1`,
    [quizId],
  );
  return rows[0] ?? null;
}

async function loadQuestions(quizId: string): Promise<QuestionRow[]> {
  const rows = await pgQuery<Record<string, any>>(
    `SELECT qq.id AS qq_id, qq.sort_order, qq.is_required,
            qq.points_possible AS qq_points,
            qb.id AS question_id, qb.question_type, qb.question_text,
            qb.answer_options, qb.correct_answer, qb.explanation,
            qb.points_possible AS qb_points
       FROM lms.quiz_questions qq
       JOIN lms.question_bank qb ON qb.id = qq.question_id
      WHERE qq.quiz_id = $1 AND qb.is_active
      ORDER BY qq.sort_order, qq.created_at`,
    [quizId],
  );
  return rows.map((r) => ({
    qqId: String(r.qq_id),
    questionId: String(r.question_id),
    questionType: str(r.question_type) ?? "multiple_choice",
    questionText: str(r.question_text) ?? "",
    options: normalizeOptions(r.answer_options),
    correctAnswer: r.correct_answer,
    explanation: str(r.explanation),
    pointsPossible: num(r.qq_points ?? r.qb_points ?? 1) || 1,
    isRequired: Boolean(r.is_required),
    sortOrder: num(r.sort_order),
  }));
}

async function attemptCount(learnerUserId: string, quizId: string): Promise<number> {
  const rows = await pgQuery<{ n: number }>(
    `SELECT count(*)::int AS n FROM lms.quiz_attempts
      WHERE quiz_id = $1 AND learner_user_id = $2`,
    [quizId, learnerUserId],
  );
  return num(rows[0]?.n);
}

function availability(
  quiz: Record<string, any>,
  attempts: number,
): { available: boolean; reason: QuizDetail["unavailableReason"] } {
  const now = Date.now();
  if (quiz.available_from && new Date(quiz.available_from).getTime() > now) {
    return { available: false, reason: "not_yet_open" };
  }
  if (quiz.available_until && new Date(quiz.available_until).getTime() < now) {
    return { available: false, reason: "closed" };
  }
  if (quiz.max_attempts != null && attempts >= num(quiz.max_attempts)) {
    return { available: false, reason: "attempt_limit" };
  }
  return { available: true, reason: null };
}

function shuffled<T>(items: T[], enabled: boolean): T[] {
  if (!enabled) return items;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export async function getQuizDetail(
  learnerUserId: string,
  quizId: string,
): Promise<QuizDetailResult> {
  const quiz = await loadQuizRow(quizId);
  if (!quiz) return { ok: false, reason: "not_found" };

  const enrollment = await activeEnrollment(learnerUserId, String(quiz.course_id));
  if (!enrollment) return { ok: false, reason: "not_enrolled" };

  const [questions, attempts] = await Promise.all([
    loadQuestions(quizId),
    attemptCount(learnerUserId, quizId),
  ]);
  const avail = availability(quiz, attempts);
  const maxAttempts = quiz.max_attempts == null ? null : num(quiz.max_attempts);

  const ordered = shuffled(questions, Boolean(quiz.shuffle_questions));
  return {
    ok: true,
    quiz: {
      id: String(quiz.id),
      title: str(quiz.title) ?? "",
      description: str(quiz.description),
      instructions: str(quiz.instructions),
      quizType: str(quiz.quiz_type),
      isPublished: Boolean(quiz.is_published),
      lessonId: quiz.lesson_id ? String(quiz.lesson_id) : null,
      passingScore: quiz.passing_score == null ? null : num(quiz.passing_score),
      timeLimitMinutes:
        quiz.time_limit_minutes == null ? null : num(quiz.time_limit_minutes),
      maxAttempts,
      showResultsToLearner: quiz.show_results_to_learner !== false,
      showCorrectAnswers: Boolean(quiz.show_correct_answers),
      courseId: String(quiz.course_id),
      courseTitle: str(quiz.course_title) ?? "",
      questions: ordered.map((q) => ({
        questionId: q.questionId,
        questionType: q.questionType,
        questionText: q.questionText,
        options: shuffled(q.options, Boolean(quiz.shuffle_answers)),
        pointsPossible: q.pointsPossible,
        isRequired: q.isRequired,
        sortOrder: q.sortOrder,
      })),
      myAttempts: attempts,
      attemptsRemaining:
        maxAttempts == null ? null : Math.max(0, maxAttempts - attempts),
      available: avail.available,
      unavailableReason: avail.reason,
    },
  };
}

export interface SubmittedAnswer {
  questionId: string;
  selected?: string | string[];
  text?: string;
}

export interface AnswerResult {
  questionId: string;
  isCorrect: boolean | null; // null = awaiting human review
  pointsEarned: number | null;
  pointsPossible: number;
  explanation: string | null;
  correctAnswerText: string | null; // only when the quiz shows correct answers
  yourAnswerText: string | null;
}

export interface QuizSubmitResult {
  attemptId: string;
  attemptNumber: number;
  status: string; // 'graded' | 'submitted'
  score: number;
  maxScore: number;
  percentage: number | null;
  isPassed: boolean | null;
  hasPendingReview: boolean;
  gradeLanded: boolean;
  results: AnswerResult[];
}

export type QuizSubmitOutcome =
  | { ok: true; result: QuizSubmitResult }
  | {
      ok: false;
      reason:
        | "not_found"
        | "not_enrolled"
        | "not_available"
        | "attempt_limit"
        | "no_questions"
        | "write_failed";
    };

function gradeQuestion(
  q: QuestionRow,
  answer: SubmittedAnswer | undefined,
): {
  learnerAnswer: Record<string, unknown>;
  isCorrect: boolean | null;
  pointsEarned: number | null;
  flaggedForReview: boolean;
  yourAnswerText: string | null;
} {
  if (OBJECTIVE_TYPES.has(q.questionType)) {
    const selectedRaw = answer?.selected;
    const selected: string[] =
      selectedRaw == null
        ? []
        : Array.isArray(selectedRaw)
          ? selectedRaw.map(String)
          : [String(selectedRaw)];
    const correct = correctOptionIds(q.correctAnswer);
    const isCorrect =
      correct.length > 0 &&
      selected.length === correct.length &&
      selected.every((s) => correct.includes(s));
    const label = (id: string) =>
      q.options.find((o) => o.id === id)?.text ?? id;
    return {
      learnerAnswer: { selected: q.questionType === "multiple_select" ? selected : (selected[0] ?? null) },
      isCorrect,
      pointsEarned: isCorrect ? q.pointsPossible : 0,
      flaggedForReview: false,
      yourAnswerText: selected.length ? selected.map(label).join(", ") : null,
    };
  }

  if (q.questionType === "fill_blank") {
    const text = (answer?.text ?? "").trim();
    const accepted = acceptedTexts(q.correctAnswer);
    if (accepted.length > 0) {
      const isCorrect = accepted.some(
        (a) => a.trim().toLowerCase() === text.toLowerCase(),
      );
      return {
        learnerAnswer: { text },
        isCorrect,
        pointsEarned: isCorrect ? q.pointsPossible : 0,
        flaggedForReview: false,
        yourAnswerText: text || null,
      };
    }
    // No machine-readable key — falls through to human review.
  }

  // Text answers (short_answer, essay, and every non-objective type):
  // recorded verbatim, never auto-graded.
  const text = (answer?.text ?? answer?.selected ?? "").toString();
  return {
    learnerAnswer: { text },
    isCorrect: null,
    pointsEarned: null,
    flaggedForReview: true,
    yourAnswerText: text || null,
  };
}

export async function submitQuizAttempt(
  learnerUserId: string,
  quizId: string,
  answers: SubmittedAnswer[],
  timeSpentSeconds?: number,
): Promise<QuizSubmitOutcome> {
  const quiz = await loadQuizRow(quizId);
  if (!quiz) return { ok: false, reason: "not_found" };

  const enrollment = await activeEnrollment(learnerUserId, String(quiz.course_id));
  if (!enrollment) return { ok: false, reason: "not_enrolled" };

  const priorAttempts = await attemptCount(learnerUserId, quizId);
  const avail = availability(quiz, priorAttempts);
  if (!avail.available) {
    return {
      ok: false,
      reason: avail.reason === "attempt_limit" ? "attempt_limit" : "not_available",
    };
  }

  const questions = await loadQuestions(quizId);
  if (!questions.length) return { ok: false, reason: "no_questions" };

  const byId = new Map(answers.map((a) => [a.questionId, a]));
  const graded = questions.map((q) => ({ q, g: gradeQuestion(q, byId.get(q.questionId)) }));

  const pending = graded.filter((x) => x.g.isCorrect === null);
  const hasPendingReview = pending.length > 0;
  const gradedQuestions = graded.filter((x) => x.g.isCorrect !== null);
  const score = gradedQuestions.reduce((acc, x) => acc + (x.g.pointsEarned ?? 0), 0);
  const maxScore = gradedQuestions.reduce((acc, x) => acc + x.q.pointsPossible, 0);
  const totalMax = questions.reduce((acc, q) => acc + q.pointsPossible, 0);
  const percentage =
    !hasPendingReview && totalMax > 0
      ? Math.round((score / totalMax) * 1000) / 10
      : maxScore > 0
        ? Math.round((score / maxScore) * 1000) / 10
        : null;
  const passingScore = quiz.passing_score == null ? null : num(quiz.passing_score);
  const isPassed =
    !hasPendingReview && percentage != null && passingScore != null
      ? percentage >= passingScore
      : null;
  const status = hasPendingReview ? "submitted" : "graded";
  const attemptNumber = priorAttempts + 1;
  const showCorrect = Boolean(quiz.show_correct_answers);
  const showResults = quiz.show_results_to_learner !== false;

  const answersJson: Record<string, unknown> = {};
  for (const { q, g } of graded) answersJson[q.questionId] = g.learnerAnswer;

  const client = await getPg();
  try {
    await client.query("BEGIN");
    const attemptInsert = await client.query(
      `INSERT INTO lms.quiz_attempts
         (tenant_id, quiz_id, learner_user_id, enrollment_id, attempt_number,
          submitted_at, time_spent_seconds, score, max_score, percentage,
          is_passed, status, answers, metadata)
       VALUES ($1, $2, $3, $4, $5, now(), $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id`,
      [
        String(quiz.tenant_id),
        quizId,
        learnerUserId,
        enrollment.id,
        attemptNumber,
        timeSpentSeconds ?? null,
        score,
        hasPendingReview ? maxScore : totalMax,
        percentage,
        isPassed,
        status,
        JSON.stringify(answersJson),
        JSON.stringify({
          pendingReviewCount: pending.length,
          totalMaxScore: totalMax,
          gradedBy: "learning-loop",
        }),
      ],
    );
    const attemptId = String(attemptInsert.rows[0].id);

    for (const { q, g } of graded) {
      await client.query(
        `INSERT INTO lms.quiz_attempt_answers
           (tenant_id, attempt_id, question_id, learner_answer, is_correct,
            points_earned, max_points, is_flagged_for_review)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          String(quiz.tenant_id),
          attemptId,
          q.questionId,
          JSON.stringify(g.learnerAnswer),
          g.isCorrect,
          g.pointsEarned ?? 0, // column is NOT NULL; pending review earns 0 until graded
          q.pointsPossible,
          g.flaggedForReview,
        ],
      );
    }

    // GRADE — the grade_book write happens only for a fully auto-graded
    // attempt; an attempt with text answers lands its grade when a human
    // grades them (no grader surface exists yet — stated, not faked).
    let gradeLanded = false;
    if (!hasPendingReview) {
      await client.query(
        `INSERT INTO lms.grade_book
           (tenant_id, course_id, learner_user_id, enrollment_id, category,
            item_name, score, max_score, is_ai_graded, is_released, metadata)
         VALUES ($1, $2, $3, $4, 'quiz', $5, $6, $7, false, $8, $9)`,
        [
          String(quiz.tenant_id),
          String(quiz.course_id),
          learnerUserId,
          enrollment.id,
          String(quiz.title ?? "Quiz"),
          score,
          totalMax,
          showResults,
          JSON.stringify({ quizId, attemptId, attemptNumber }),
        ],
      );
      gradeLanded = true;
    }

    await client.query("COMMIT");

    // §13.6 — a graded attempt can be the last requirement under the
    // course's completion rule; reconcile the course-level state.
    await reconcileProgress({
      tenantId: String(quiz.tenant_id),
      enrollmentId: enrollment.id,
      learnerUserId,
      courseId: String(quiz.course_id),
    });

    // §6.16.12.10 — xAPI statement for the quiz attempt.
    await recordXapiStatement({
      userId: learnerUserId,
      verb: "answered",
      objectType: "quiz",
      objectId: quizId,
      objectName: String(quiz.title ?? "Quiz"),
      tenantId: String(quiz.tenant_id),
      result: {
        completion: true,
        success: isPassed,
        score: { ...(percentage != null ? { scaled: Math.round((percentage / 100) * 1000) / 1000 } : {}), raw: score, max: totalMax },
      },
      context: { courseId: String(quiz.course_id), attemptId },
    });

    return {
      ok: true,
      result: {
        attemptId,
        attemptNumber,
        status,
        score,
        maxScore: hasPendingReview ? maxScore : totalMax,
        percentage,
        isPassed,
        hasPendingReview,
        gradeLanded,
        results: graded.map(({ q, g }) => ({
          questionId: q.questionId,
          isCorrect: g.isCorrect,
          pointsEarned: g.pointsEarned,
          pointsPossible: q.pointsPossible,
          explanation: showResults ? q.explanation : null,
          correctAnswerText: showCorrect
            ? (() => {
                const ids = correctOptionIds(q.correctAnswer);
                if (ids.length) {
                  return ids
                    .map((id) => q.options.find((o) => o.id === id)?.text ?? id)
                    .join(", ");
                }
                const texts = acceptedTexts(q.correctAnswer);
                return texts.length ? texts.join(" / ") : null;
              })()
            : null,
          yourAnswerText: g.yourAnswerText,
        })),
      },
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[learning-loop] submitQuizAttempt failed", err);
    return { ok: false, reason: "write_failed" };
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// WATCH — Mux lesson-video playback (content_blocks convention: a block
// of type "video" carries content = { muxAssetRowId: "<lms.mux_video_
// assets row id>" }). Playback is signed (policy "signed"): the learner
// receives short-lived stream URLs minted per request, after the same
// enrollment gate every other lesson read uses. When the deployment's
// signing key cannot sign (the 2026-10-16 stored key is corrupt — see
// lib/mux.ts), the answer is an honest signing_unavailable, never a
// dead URL.
// ---------------------------------------------------------------------------

export type MuxPlaybackResult =
  | {
      ok: true;
      status: string;
      hlsUrl: string;
      mp4Url: string;
      durationSeconds: number | null;
    }
  | {
      ok: false;
      reason:
        | "not_found"
        | "not_enrolled"
        | "not_ready"
        | "signing_unavailable"
        | "store_missing";
    };

export async function getMuxLessonPlayback(
  learnerUserId: string,
  assetRowId: string,
): Promise<MuxPlaybackResult> {
  let rows: Record<string, any>[];
  try {
    rows = await pgQuery<Record<string, any>>(
      `SELECT a.id, a.status, a.mux_playback_id, a.duration_seconds,
              a.lesson_id, l.course_id
         FROM lms.mux_video_assets a
         LEFT JOIN lms.lessons l ON l.id = a.lesson_id
        WHERE a.id = $1
        LIMIT 1`,
      [assetRowId],
    );
  } catch (e) {
    if ((e as { code?: string })?.code === "42P01") {
      return { ok: false, reason: "store_missing" };
    }
    throw e;
  }
  const asset = rows[0];
  if (!asset || !asset.lesson_id || !asset.course_id) {
    return { ok: false, reason: "not_found" };
  }
  const enrollment = await activeEnrollment(learnerUserId, String(asset.course_id));
  if (!enrollment) return { ok: false, reason: "not_enrolled" };
  if (asset.status !== "ready" || !asset.mux_playback_id) {
    return { ok: false, reason: "not_ready" };
  }
  const playbackId = String(asset.mux_playback_id);
  try {
    const token = signMuxToken(playbackId, { expiresInSeconds: 60 * 30 });
    return {
      ok: true,
      status: asset.status,
      hlsUrl: `https://stream.mux.com/${playbackId}.m3u8?token=${token}`,
      mp4Url: `https://stream.mux.com/${playbackId}/medium.mp4?token=${token}`,
      durationSeconds:
        asset.duration_seconds == null ? null : num(asset.duration_seconds),
    };
  } catch (e) {
    if (e instanceof MuxSigningKeyError) {
      return { ok: false, reason: "signing_unavailable" };
    }
    throw e;
  }
}
