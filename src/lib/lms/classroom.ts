// ============================================================================
// classroom — the data layer behind the owner's designed classroom
// canvas (src/components/classroom.tsx) and its API family
// (/api/identity, /api/courses, /api/school, /api/day, /api/workspace,
// /api/classroom), re-pointed from the island store (src/lib/db.ts —
// singular `course` table, visitor-cookie identity) onto the REAL lms
// schema with portal-session identity:
//
//   identity     — sessionForSiteFlow (the door-free pattern
//                  /api/customer/learn uses: customers AND employees on
//                  mandated training open the same canvas; every read
//                  below is keyed to the signed-in person's auth id).
//   courses      — lms.enrollments (active) joined to lms.courses.
//   companion    — lms.modules/lessons in AUTHORED order (module
//                  sort_order, then lesson sort_order), lesson bodies
//                  from lms.content_blocks (text blocks, falling back
//                  to lessons.content_body — the learning-loop fields),
//                  worked examples from example blocks, quick checks
//                  from the lesson's lms.quizzes + question_bank
//                  question strings (learning-loop's quick checks).
//   practice     — lms.assignments; an assignment whose type marks it
//                  a project becomes the companion's appliedProject.
//   day state    — lms.classroom_days / classroom_day_events /
//                  classroom_attempts / classroom_queue (migration
//                  20261120, write-only record until applied in
//                  Supabase). No pre-existing lms store fits: lms_
//                  sessions is the sign-in register, ai_teaching_
//                  sessions is tutor/consent-scoped. Until the tables
//                  land, day reads return no day and day writes answer
//                  an honest 503 — never a fabricated state.
//   professor    — turns persist in lms.conversations /
//                  conversation_messages (one thread per learner +
//                  course); replies are produced through the shared
//                  AI gateway (gatewayChat, feature
//                  "classroom_professor"), which records every call
//                  via lib/ai/log-invocation.
//   progress     — ADVANCE completes the current lesson through the
//                  learning-loop writer (lms.lesson_progress); quiz
//                  work lands in lms.quiz_attempts; assignment work
//                  lands in lms.artifact_submissions.
//   raise hand   — a lms.classroom_queue entry (what the canvas
//                  co-host view reads back) PLUS a durable
//                  lms.human_escalation_routing row (the store the
//                  admin Human Escalation Queue reads).
//
// NUMERIC COURSE IDS: the canvas keys courses by NUMBER (localStorage
// `classroom-${identityId}-course`). Each lms course uuid maps to a
// stable numeric surrogate — the first 8 hex chars of the uuid mod
// 2^31 — computed identically in every route, stateless. Resolving a
// number back scans the caller's own visible course set with the same
// function. /api/courses also carries the uuid as an extra field (the
// canvas ignores unknown fields); the classroom doors use it.
// ============================================================================

import { pgQuery, pgQueryStrict } from "@/lib/pg";
import {
  pinnedVersionForEnrollment,
  byCurriculumOrder,
  byBlockOrder,
} from "@/lib/lms/pinned";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";
import { setLessonProgress } from "@/lib/lms/learning-loop";
import { MASTER_TENANT_ID } from "@/lib/site-tenant-shared";

export const LMS_TENANT = MASTER_TENANT_ID;
const ACTIVE_ENROLLMENT = `status NOT IN ('dropped', 'withdrawn', 'cancelled')`;

export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);
export const str = (v: unknown): string | null => (v == null ? null : String(v));

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

export interface ClassroomLearner {
  userId: string;
  email: string | null;
  name: string;
}

export async function classroomLearner(): Promise<ClassroomLearner | null> {
  const { user } = await sessionForSiteFlow();
  if (!user) return null;
  const userId = user.authUserId;
  const profile = await pgQuery<{ preferred_name: string | null }>(
    `SELECT preferred_name FROM lms.learner_profiles
      WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1`,
    [userId],
  );
  const name =
    profile[0]?.preferred_name || user.name || user.email || "Learner";
  return { userId, email: user.email ?? null, name: String(name) };
}

export async function learnerTenant(userId: string, courseId?: string): Promise<string> {
  const rows = await pgQuery<{ tenant_id: string }>(
    courseId
      ? `SELECT tenant_id FROM lms.enrollments
          WHERE learner_user_id = $1 AND course_id = $2::uuid
          ORDER BY enrolled_at ASC LIMIT 1`
      : `SELECT tenant_id FROM lms.enrollments
          WHERE learner_user_id = $1 ORDER BY enrolled_at DESC LIMIT 1`,
    courseId ? [userId, courseId] : [userId],
  );
  return rows[0]?.tenant_id ? String(rows[0].tenant_id) : LMS_TENANT;
}

// ---------------------------------------------------------------------------
// Numeric course ids
// ---------------------------------------------------------------------------

export function numericCourseId(uuid: string): number {
  const hex = String(uuid).replace(/[^0-9a-f]/gi, "").slice(0, 8);
  const n = parseInt(hex || "0", 16);
  return Number.isFinite(n) ? n % 2147483648 : 0;
}

// ---------------------------------------------------------------------------
// Visible courses (the caller's active enrollments)
// ---------------------------------------------------------------------------

export interface VisibleCourse {
  uuid: string;
  numericId: number;
  tenantId: string;
  enrollmentId: string;
  enrollmentStatus: string;
  enrolledAt: string | null;
  title: string;
  code: string | null;
  category: string | null;
  courseType: string | null;
  difficultyLevel: string | null;
  description: string | null;
}

export async function visibleCourses(userId: string): Promise<VisibleCourse[]> {
  // Strict: a failed read must surface as an error at the caller, never
  // as an empty classroom (pgQuery's []-on-failure made a stalled DB
  // render as "you have no courses" — observed live 2026-10-25).
  const rows = await pgQueryStrict<Record<string, any>>(
    `SELECT e.id AS enrollment_id, e.status AS enrollment_status,
            e.enrolled_at, e.tenant_id,
            c.id AS course_id, c.title, c.code, c.category, c.course_type,
            c.difficulty_level, c.description
       FROM lms.enrollments e
       JOIN lms.courses c ON c.id = e.course_id
      WHERE e.learner_user_id = $1 AND e.${ACTIVE_ENROLLMENT}
      ORDER BY e.enrolled_at DESC`,
    [userId],
  );
  return rows.map((r) => ({
    uuid: String(r.course_id),
    numericId: numericCourseId(String(r.course_id)),
    tenantId: String(r.tenant_id || LMS_TENANT),
    enrollmentId: String(r.enrollment_id),
    enrollmentStatus: String(r.enrollment_status || ""),
    enrolledAt: iso(r.enrolled_at),
    title: String(r.title || ""),
    code: str(r.code),
    category: str(r.category),
    courseType: str(r.course_type),
    difficultyLevel: str(r.difficulty_level),
    description: str(r.description),
  }));
}

export async function resolveCourse(
  userId: string,
  numericId: number,
): Promise<VisibleCourse | null> {
  const courses = await visibleCourses(userId);
  return courses.find((c) => c.numericId === numericId) ?? null;
}

// ---------------------------------------------------------------------------
// Published catalog (courses the caller is NOT enrolled in)
// ---------------------------------------------------------------------------

export interface CatalogCourse {
  uuid: string;
  numericId: number;
  title: string;
  code: string | null;
  category: string | null;
  courseType: string | null;
  difficultyLevel: string | null;
  description: string | null;
  modules: number;
  enrollable: boolean;
}

// The published catalog a signed-in learner can start from — the canvas
// presents these inside the Courses tool for a learner who is not enrolled
// (owner's ruling 2026-10-22). `enrollable` mirrors the enroll write's own
// gate (a published curriculum version must exist); the enrollment itself
// runs through POST /api/customer/learn, the same write the portal uses.
export async function publishedCatalog(userId: string): Promise<CatalogCourse[]> {
  const rows = await pgQueryStrict<Record<string, any>>(
    `SELECT c.id AS course_id, c.title, c.code, c.category, c.course_type,
            c.difficulty_level, c.description, c.state_board_approved,
            (SELECT count(*) FROM lms.modules m WHERE m.course_id = c.id) AS module_count,
            EXISTS (SELECT 1 FROM lms.course_versions v
                     WHERE v.course_id = c.id AND v.status = 'published') AS enrollable
       FROM lms.courses c
      WHERE c.is_published = true
        AND NOT EXISTS (SELECT 1 FROM lms.enrollments e
                         WHERE e.course_id = c.id AND e.learner_user_id = $1
                           AND e.status NOT IN ('dropped', 'withdrawn', 'cancelled'))
      ORDER BY c.sort_order, c.title`,
    [userId],
  );
  return rows.map((r) => ({
    uuid: String(r.course_id),
    numericId: numericCourseId(String(r.course_id)),
    title: String(r.title || ""),
    code: str(r.code),
    category: str(r.category),
    courseType: str(r.course_type),
    difficultyLevel: str(r.difficulty_level),
    description: str(r.description),
    modules: Number(r.module_count || 0),
    enrollable: Boolean(r.enrollable),
    stateBoardApproved: r.state_board_approved == null ? null : Boolean(r.state_board_approved),
  }));
}

// ---------------------------------------------------------------------------
// Companion + work items (ONE loader, so /api/courses, /api/day,
// /api/workspace and /api/school derive identical keys)
// ---------------------------------------------------------------------------

export interface CompanionSection {
  title: string;
  lesson: string;
  workedExample: string;
  checks: string[];
}

export interface WorkItem {
  key: string;
  title: string;
  kind: "Assignment" | "Project" | "Quiz";
  prompt: string;
  assignmentId: string | null;
  quizId: string | null;
  questionId: string | null;
  lessonIndex: number | null;
}

export interface CourseWork {
  overview: string;
  sections: CompanionSection[];
  lessonIds: string[];
  practice: WorkItem[];
  project: WorkItem | null;
  checks: WorkItem[];
}

function blockText(block: Record<string, any>): string {
  const body = str(block.body);
  if (body) return body;
  const content = block.content;
  if (content && typeof content === "object") {
    const c = content as Record<string, unknown>;
    return str(c.body) ?? str(c.text) ?? str(c.content) ?? "";
  }
  if (typeof content === "string") return content;
  return "";
}

export async function loadCourseWork(
  courseUuid: string,
  learnerUserId?: string,
): Promise<CourseWork> {
  // Pinned-version serving (lib/lms/pinned): with a learner, the course
  // structure and lesson content come from the version their enrollment
  // pins — not the live tables a republish may have rewritten.
  // Assignments and quizzes are not versioned and keep reading live.
  // All reads strict: failure throws to the caller's error surface
  // instead of rendering as an empty course.
  const pinned = learnerUserId
    ? await pinnedVersionForEnrollment(learnerUserId, courseUuid)
    : null;
  const [courseRows, moduleRows, assignmentRows] = await Promise.all([
    pinned
      ? Promise.resolve([{ description: pinned.course?.description ?? null }])
      : pgQueryStrict<Record<string, any>>(
          `SELECT description FROM lms.courses WHERE id = $1::uuid LIMIT 1`,
          [courseUuid],
        ),
    pinned
      ? Promise.resolve(byCurriculumOrder(pinned.modules))
      : pgQueryStrict<Record<string, any>>(
          `SELECT id, title FROM lms.modules
            WHERE course_id = $1::uuid
            ORDER BY sort_order, title`,
          [courseUuid],
        ),
    pgQueryStrict<Record<string, any>>(
      `SELECT id, title, instructions, assignment_type
         FROM lms.assignments
        WHERE course_id = $1::uuid AND is_published
        ORDER BY due_date ASC NULLS LAST, title`,
      [courseUuid],
    ),
  ]);

  const sections: CompanionSection[] = [];
  const lessonIds: string[] = [];
  const checkItems: WorkItem[] = [];

  for (const mod of moduleRows) {
    const lessons = pinned
      ? byCurriculumOrder(
          pinned.lessons.filter((l) => String(l.module_id) === String(mod.id)),
        )
      : await pgQueryStrict<Record<string, any>>(
          `SELECT id, title, content_body, description
             FROM lms.lessons
            WHERE module_id = $1::uuid
            ORDER BY sort_order, title`,
          [String(mod.id)],
        );
    for (const lesson of lessons) {
      const lessonId = String(lesson.id);
      const lessonIndex = sections.length;
      const [blocks, quizzes] = await Promise.all([
        pinned
          ? Promise.resolve(
              byBlockOrder(
                pinned.blocks.filter((b) => String(b.lesson_id) === lessonId),
              ),
            )
          : pgQueryStrict<Record<string, any>>(
              `SELECT block_type, title, body, content
                 FROM lms.content_blocks
                WHERE lesson_id = $1::uuid
                ORDER BY sort_order, created_at`,
              [lessonId],
            ),
        pgQueryStrict<Record<string, any>>(
          `SELECT id, title FROM lms.quizzes
            WHERE lesson_id = $1::uuid
            ORDER BY created_at`,
          [lessonId],
        ),
      ]);

      const textParts = blocks
        .filter((b) => {
          const t = String(b.block_type || "").toLowerCase();
          return t === "" || t === "text" || t === "reading" || t === "content";
        })
        .map(blockText)
        .filter(Boolean);
      const body =
        textParts.join("\n\n") ||
        str(lesson.content_body) ||
        str(lesson.description) ||
        "";
      const example = blocks.find((b) => {
        const t = `${String(b.block_type || "")} ${String(b.title || "")}`.toLowerCase();
        return t.includes("example") || t.includes("worked");
      });

      const checks: string[] = [];
      for (const quiz of quizzes) {
        const questions = await pgQueryStrict<Record<string, any>>(
          `SELECT qb.id AS question_id, qb.question_text
             FROM lms.quiz_questions qq
             JOIN lms.question_bank qb ON qb.id = qq.question_id
            WHERE qq.quiz_id = $1::uuid AND qb.is_active
            ORDER BY qq.sort_order, qq.created_at`,
          [String(quiz.id)],
        );
        if (!questions.length) {
          const idx = checks.length;
          checks.push(String(quiz.title || "Quick check"));
          checkItems.push({
            key: `check-${lessonIndex}-${idx}`,
            title: String(quiz.title || "Quick check"),
            kind: "Quiz",
            prompt: String(quiz.title || "Quick check"),
            assignmentId: null,
            quizId: String(quiz.id),
            questionId: null,
            lessonIndex,
          });
        } else {
          for (const q of questions) {
            const idx = checks.length;
            const text = String(q.question_text || quiz.title || "Quick check");
            checks.push(text);
            checkItems.push({
              key: `check-${lessonIndex}-${idx}`,
              title: text,
              kind: "Quiz",
              prompt: text,
              assignmentId: null,
              quizId: String(quiz.id),
              questionId: String(q.question_id),
              lessonIndex,
            });
          }
        }
      }

      sections.push({
        title: String(lesson.title || ""),
        lesson: body,
        workedExample: example ? blockText(example) : "",
        checks,
      });
      lessonIds.push(lessonId);
    }
  }

  const isProject = (r: Record<string, any>) =>
    String(r.assignment_type || "").toLowerCase().includes("project");
  const projectRow = assignmentRows.find(isProject) ?? null;
  const practiceRows = assignmentRows.filter((r) => r !== projectRow);

  const practice: WorkItem[] = practiceRows.map((r, i) => ({
    key: `practice-${i}`,
    title: String(r.title || ""),
    kind: "Assignment" as const,
    prompt: str(r.instructions) || String(r.title || ""),
    assignmentId: String(r.id),
    quizId: null,
    questionId: null,
    lessonIndex: null,
  }));
  const project: WorkItem | null = projectRow
    ? {
        key: "project",
        title: String(projectRow.title || "Applied project"),
        kind: "Project" as const,
        prompt: str(projectRow.instructions) || String(projectRow.title || ""),
        assignmentId: String(projectRow.id),
        quizId: null,
        questionId: null,
        lessonIndex: null,
      }
    : null;

  return {
    overview: str(courseRows[0]?.description) ?? "",
    sections,
    lessonIds,
    practice,
    project,
    checks: checkItems,
  };
}

export function companionOf(work: CourseWork) {
  return {
    overview: work.overview,
    sections: work.sections,
    independentPractice: work.practice.map((p) => p.title),
    ...(work.project
      ? {
          appliedProject: {
            title: work.project.title,
            brief: work.project.prompt,
            deliverables: [] as string[],
          },
        }
      : {}),
  };
}

export function allWorkItems(work: CourseWork): WorkItem[] {
  return [...work.practice, ...(work.project ? [work.project] : []), ...work.checks];
}

export function currentCheck(work: CourseWork, lessonIndex: number): string {
  const section = work.sections[lessonIndex];
  return (
    section?.checks?.[0] ||
    `Explain the central idea of ${section?.title || "this lesson"} in your own words.`
  );
}

// ---------------------------------------------------------------------------
// Day store (lms.classroom_* — migration 20261120)
// ---------------------------------------------------------------------------

let storeProbe: { at: number; ready: boolean } | null = null;

export async function classroomStoreReady(): Promise<boolean> {
  if (storeProbe && Date.now() - storeProbe.at < 60_000) return storeProbe.ready;
  const rows = await pgQuery<{ n: number }>(
    `SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = 'lms'
        AND table_name IN ('classroom_days', 'classroom_day_events',
                           'classroom_attempts', 'classroom_queue')`,
    [],
  );
  const ready = num(rows[0]?.n) >= 4;
  storeProbe = { at: Date.now(), ready };
  return ready;
}

export interface DayRow {
  id: string;
  state: string;
  currentLesson: number;
  currentItem: string | null;
  cycleStep: number;
  activeWorkKind: string;
  activeWorkKey: string | null;
  activeWorkTitle: string | null;
  priorState: string | null;
  breakEndsAt: string | null;
  recap: string | null;
  homework: string | null;
  forecast: string | null;
}

function mapDay(r: Record<string, any>, course: VisibleCourse): DayRow & { courseId: number } {
  return {
    id: String(r.id),
    courseId: course.numericId,
    state: String(r.state || "CHECK_IN"),
    currentLesson: num(r.current_lesson),
    currentItem: str(r.current_item),
    cycleStep: num(r.cycle_step),
    activeWorkKind: String(r.active_work_kind || "LESSON"),
    activeWorkKey: str(r.active_work_key),
    activeWorkTitle: str(r.active_work_title),
    priorState: str(r.prior_state),
    breakEndsAt: iso(r.break_ends_at),
    recap: str(r.recap),
    homework: str(r.homework),
    forecast: str(r.forecast),
  };
}

async function latestDayRow(userId: string, courseUuid: string) {
  const rows = await pgQuery<Record<string, any>>(
    `SELECT * FROM lms.classroom_days
      WHERE learner_user_id = $1 AND course_id = $2::uuid
      ORDER BY opened_at DESC LIMIT 1`,
    [userId, courseUuid],
  );
  return rows[0] ?? null;
}

export async function recordDayEvent(
  tenantId: string,
  dayId: string,
  userId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await pgQuery(
    `INSERT INTO lms.classroom_day_events (tenant_id, day_id, learner_user_id, event_type, payload)
     VALUES ($1, $2::uuid, $3, $4::jsonb, $5::jsonb)`,
    [tenantId, dayId, userId, eventType, JSON.stringify(payload)],
  );
}

export async function getDaySnapshot(userId: string, course: VisibleCourse) {
  if (!(await classroomStoreReady())) return null;
  const row = await latestDayRow(userId, course.uuid);
  if (!row) return null;
  const dayId = String(row.id);
  const [eventRows, attemptRows, queueRows] = await Promise.all([
    pgQuery<Record<string, any>>(
      `SELECT id, event_type, payload, created_at FROM lms.classroom_day_events
        WHERE day_id = $1::uuid ORDER BY created_at ASC`,
      [dayId],
    ),
    pgQuery<Record<string, any>>(
      `SELECT id, lesson_index, item, attempt_no, response, score, passed,
              stage, misconception, feedback, evidence_summary, work_kind,
              work_key, created_at
         FROM lms.classroom_attempts
        WHERE day_id = $1::uuid ORDER BY created_at ASC`,
      [dayId],
    ),
    pgQuery<Record<string, any>>(
      `SELECT id, reason, status, context, created_at, resolved_at
         FROM lms.classroom_queue
        WHERE day_id = $1::uuid ORDER BY created_at DESC`,
      [dayId],
    ),
  ]);
  const attempts = attemptRows.map((a) => ({
    id: String(a.id),
    lessonIndex: num(a.lesson_index),
    item: str(a.item),
    attemptNo: num(a.attempt_no),
    response: String(a.response || ""),
    score: a.score == null ? null : num(a.score),
    passed: Boolean(a.passed),
    stage: str(a.stage),
    misconception: str(a.misconception),
    feedback: str(a.feedback),
    evidenceSummary: str(a.evidence_summary),
    workKind: String(a.work_kind || "LESSON"),
    workKey: str(a.work_key),
    createdAt: iso(a.created_at),
  }));
  return {
    day: mapDay(row, course),
    events: eventRows.map((e) => ({
      id: String(e.id),
      eventType: String(e.event_type || ""),
      payload: e.payload && typeof e.payload === "object" ? e.payload : {},
      createdAt: iso(e.created_at),
    })),
    attempts,
    queue: queueRows.map((q) => ({
      id: String(q.id),
      reason: String(q.reason || ""),
      status: String(q.status || "OPEN"),
      context: q.context && typeof q.context === "object" ? q.context : {},
      createdAt: iso(q.created_at),
      resolvedAt: iso(q.resolved_at),
    })),
    metrics: {
      demonstratedLessons: new Set(
        attempts.filter((a) => a.passed && a.workKind === "LESSON").map((a) => a.lessonIndex),
      ).size,
      evidenceCount: attempts.filter((a) => a.passed).length,
    },
  };
}

export async function openDay(
  userId: string,
  course: VisibleCourse,
  mode: string,
  work: CourseWork,
): Promise<string | null> {
  const existing = await latestDayRow(userId, course.uuid);
  if (existing && String(existing.state) !== "CLOSED") return String(existing.id);
  const rows = await pgQuery<{ id: string }>(
    `INSERT INTO lms.classroom_days
       (tenant_id, learner_user_id, course_id, enrollment_id, mode, state,
        current_lesson, current_item, active_work_kind)
     VALUES ($1, $2, $3::uuid, $4::uuid, $5, 'CHECK_IN', 0, $6, 'LESSON')
     RETURNING id`,
    [course.tenantId, userId, course.uuid, course.enrollmentId, mode, currentCheck(work, 0)],
  );
  const id = rows[0]?.id ? String(rows[0].id) : null;
  if (id) {
    await recordDayEvent(course.tenantId, id, userId, "DAY_OPENED", { mode });
  }
  return id;
}

export async function commandDay(
  tenantId: string,
  userId: string,
  dayId: string,
  patch: {
    state?: string;
    currentLesson?: number;
    currentItem?: string | null;
    cycleStep?: number;
    activeWorkKind?: string;
    activeWorkKey?: string | null;
    activeWorkTitle?: string | null;
    sentiment?: string | null;
    priorState?: string | null;
    breakEndsAt?: string | null;
    recap?: string | null;
    homework?: string | null;
    forecast?: string | null;
    closed?: boolean;
  },
  eventType: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const sets: string[] = ["updated_at = now()"];
  const params: unknown[] = [];
  const col = (name: string, value: unknown) => {
    params.push(value);
    sets.push(`${name} = $${params.length}`);
  };
  if (patch.state !== undefined) col("state", patch.state);
  if (patch.currentLesson !== undefined) col("current_lesson", patch.currentLesson);
  if (patch.currentItem !== undefined) col("current_item", patch.currentItem);
  if (patch.cycleStep !== undefined) col("cycle_step", patch.cycleStep);
  if (patch.activeWorkKind !== undefined) col("active_work_kind", patch.activeWorkKind);
  if (patch.activeWorkKey !== undefined) col("active_work_key", patch.activeWorkKey);
  if (patch.activeWorkTitle !== undefined) col("active_work_title", patch.activeWorkTitle);
  if (patch.sentiment !== undefined) col("sentiment", patch.sentiment);
  if (patch.priorState !== undefined) col("prior_state", patch.priorState);
  if (patch.breakEndsAt !== undefined) col("break_ends_at", patch.breakEndsAt);
  if (patch.recap !== undefined) col("recap", patch.recap);
  if (patch.homework !== undefined) col("homework", patch.homework);
  if (patch.forecast !== undefined) col("forecast", patch.forecast);
  if (patch.closed) sets.push("closed_at = now()");
  params.push(dayId, userId);
  await pgQuery(
    `UPDATE lms.classroom_days SET ${sets.join(", ")}
      WHERE id = $${params.length - 1}::uuid AND learner_user_id = $${params.length}`,
    params,
  );
  if (eventType) await recordDayEvent(tenantId, dayId, userId, eventType, payload);
}

export async function breakLockedCourse(userId: string): Promise<VisibleCourse | null> {
  if (!(await classroomStoreReady())) return null;
  const rows = await pgQuery<{ course_id: string }>(
    `SELECT course_id FROM lms.classroom_days
      WHERE learner_user_id = $1 AND state = 'BREAK_LOCKED'
      ORDER BY opened_at DESC LIMIT 1`,
    [userId],
  );
  if (!rows[0]) return null;
  const courses = await visibleCourses(userId);
  return courses.find((c) => c.uuid === String(rows[0].course_id)) ?? null;
}

// ---------------------------------------------------------------------------
// Professor conversation (lms.conversations / conversation_messages)
// ---------------------------------------------------------------------------

async function professorConversationId(
  userId: string,
  tenantId: string,
  course: VisibleCourse,
  create = false,
): Promise<string | null> {
  const found = await pgQuery<{ id: string }>(
    `SELECT c.id FROM lms.conversations c
       JOIN lms.conversation_participants p
         ON p.conversation_id = c.id AND p.user_id = $1 AND p.left_at IS NULL
      WHERE c.created_by = $1 AND NOT c.is_archived
        AND c.metadata->>'source' = 'classroom_canvas'
        AND c.metadata->>'courseId' = $2
      ORDER BY c.created_at ASC LIMIT 1`,
    [userId, course.uuid],
  );
  if (found[0]) return String(found[0].id);
  if (!create) return null;
  // A failed create throws (pgQueryStrict): returning null would read as
  // "no conversation exists" and silently drop the professor thread.
  const created = await pgQueryStrict<{ id: string }>(
    `INSERT INTO lms.conversations
       (tenant_id, conversation_type, title, created_by, is_archived,
        last_message_at, metadata)
     VALUES ($1, 'course', $2, $3, false, now(), $4::jsonb)
     RETURNING id`,
    [
      tenantId,
      `${course.title} — Classroom`,
      userId,
      JSON.stringify({ source: "classroom_canvas", courseId: course.uuid }),
    ],
  );
  const id = created[0]?.id ? String(created[0].id) : null;
  if (!id) return null;
  await pgQueryStrict(
    `INSERT INTO lms.conversation_participants (tenant_id, conversation_id, user_id, role)
     VALUES ($1, $2::uuid, $3, 'member')`,
    [tenantId, id, userId],
  ).catch(() => undefined);
  return id;
}

export interface ProfessorMessage {
  id: string;
  role: "learner" | "professor";
  content: string;
  createdAt: string | null;
}

export async function listProfessorMessages(
  userId: string,
  course: VisibleCourse,
): Promise<ProfessorMessage[]> {
  const conversationId = await professorConversationId(userId, course.tenantId, course);
  if (!conversationId) return [];
  const rows = await pgQuery<Record<string, any>>(
    `SELECT id, sender_id, message_type, body, created_at
       FROM lms.conversation_messages
      WHERE conversation_id = $1::uuid
      ORDER BY created_at ASC
      LIMIT 200`,
    [conversationId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    // Professor turns are stored as message_type 'system' (the
    // column's CHECK vocabulary) under the thread owner's id —
    // sender_id is NOT NULL, so a system turn cannot ride a NULL
    // sender; the type carries the role.
    role: String(r.message_type || "") === "system" ? ("professor" as const) : ("learner" as const),
    content: String(r.body || ""),
    createdAt: iso(r.created_at),
  }));
}

export async function appendProfessorMessage(
  userId: string,
  tenantId: string,
  course: VisibleCourse,
  role: "learner" | "professor",
  content: string,
): Promise<boolean> {
  const conversationId = await professorConversationId(userId, tenantId, course, true);
  if (!conversationId) return false;
  try {
    if (role === "learner") {
      await pgQueryStrict(
        `INSERT INTO lms.conversation_messages
           (tenant_id, conversation_id, sender_id, message_type, body)
         VALUES ($1, $2::uuid, $3, 'text', $4)`,
        [tenantId, conversationId, userId, content],
      );
    } else {
      // Professor turns are 'system' messages (the message_type
      // CHECK's vocabulary) under the thread owner's id — sender_id
      // is NOT NULL on lms.conversation_messages.
      await pgQueryStrict(
        `INSERT INTO lms.conversation_messages
           (tenant_id, conversation_id, sender_id, message_type, body)
         VALUES ($1, $2::uuid, $3, 'system', $4)`,
        [tenantId, conversationId, userId, content],
      ).catch(async () => {
        await pgQueryStrict(
          `INSERT INTO lms.conversation_messages (conversation_id, sender_id, body)
           VALUES ($1::uuid, $2, $3)`,
          [conversationId, userId, content],
        );
      });
    }
    await pgQuery(
      `UPDATE lms.conversations SET last_message_at = now(), updated_at = now()
        WHERE id = $1::uuid`,
      [conversationId],
    );
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Assignment states + submissions (artifact_submissions / quiz_attempts)
// ---------------------------------------------------------------------------

export type AssignmentStateMap = Map<string, string>; // workKey -> status

export async function assignmentStates(
  userId: string,
  courses: VisibleCourse[],
): Promise<{ states: Map<string, Map<string, string>>; submissions: any[] }> {
  const byCourse = new Map<string, Map<string, string>>();
  const submissions: any[] = [];
  for (const course of courses) {
    const work = await loadCourseWork(course.uuid);
    const states = new Map<string, string>();
    const subRows = await pgQuery<Record<string, any>>(
      `SELECT s.assignment_id, s.status, s.submitted_at, a.title AS assignment_title
         FROM lms.artifact_submissions s
         JOIN lms.assignments a ON a.id = s.assignment_id
        WHERE s.learner_user_id = $1 AND a.course_id = $2::uuid
        ORDER BY s.created_at DESC`,
      [userId, course.uuid],
    );
    const seenAssignment = new Set<string>();
    for (const s of subRows) {
      const assignmentId = String(s.assignment_id);
      if (seenAssignment.has(assignmentId)) continue;
      seenAssignment.add(assignmentId);
      const item = [...work.practice, ...(work.project ? [work.project] : [])].find(
        (w) => w.assignmentId === assignmentId,
      );
      if (!item) continue;
      const status = String(s.status || "");
      states.set(item.key, status === "draft" ? "In Progress" : "Submitted");
      if (status !== "draft") {
        submissions.push({
          courseId: course.numericId,
          assignmentKey: item.key,
          courseTitle: course.title,
          kind: item.kind,
          title: item.title,
          status: "Submitted",
        });
      }
    }
    const attemptRows = await pgQuery<Record<string, any>>(
      `SELECT qa.quiz_id, q.title AS quiz_title
         FROM lms.quiz_attempts qa
         JOIN lms.quizzes q ON q.id = qa.quiz_id
        WHERE qa.learner_user_id = $1 AND q.course_id = $2::uuid
        ORDER BY qa.created_at DESC`,
      [userId, course.uuid],
    );
    const seenQuiz = new Set<string>();
    for (const a of attemptRows) {
      const quizId = String(a.quiz_id);
      if (seenQuiz.has(quizId)) continue;
      seenQuiz.add(quizId);
      const firstCheck = work.checks.find((w) => w.quizId === quizId);
      if (!firstCheck) continue;
      if (!states.has(firstCheck.key)) states.set(firstCheck.key, "Submitted");
      submissions.push({
        courseId: course.numericId,
        assignmentKey: firstCheck.key,
        courseTitle: course.title,
        kind: "Quiz",
        title: String(a.quiz_title || firstCheck.title),
        status: "Submitted",
      });
    }
    byCourse.set(course.uuid, states);
  }
  return { states: byCourse, submissions };
}

// ---------------------------------------------------------------------------
// Raise hand — durable escalation + (when the day store is live) queue
// ---------------------------------------------------------------------------

export async function raiseHandEscalation(
  userId: string,
  tenantId: string,
  reason: string,
  context: Record<string, unknown>,
): Promise<string | null> {
  // A failed escalation write throws: returning null would let the caller
  // record a handoff whose human-escalation row never landed.
  const rows = await pgQueryStrict<{ id: string }>(
    `INSERT INTO lms.human_escalation_routing
       (tenant_id, session_id, learner_user_id, escalation_type, priority,
        assigned_role, status, escalation_context, metadata)
     VALUES ($1, NULL, $2, 'confusion', 'normal', 'instructor', 'pending',
             $3::jsonb, $4::jsonb)
     RETURNING id`,
    [
      tenantId,
      userId,
      JSON.stringify({ source: "classroom_canvas_raise_hand", reason, ...context }),
      JSON.stringify({ source: "classroom_canvas_raise_hand" }),
    ],
  );
  return rows[0]?.id ? String(rows[0].id) : null;
}

export { setLessonProgress };
