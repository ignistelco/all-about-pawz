import { NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";

// /api/customer/learn/shell — data for the Learn shell (§6.16.1):
// learner identity for the profile selector, the course/subject selector
// list, live lms.quick_actions for the Quick Actions panel, and a recent
// activity feed merged from the learner's own enrollments, lesson
// progress, assignment submissions and quiz attempts. Every query is
// scoped to the signed-in learner; empty tables return empty lists.

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const iso = (v: unknown): string | null => v == null ? null : v instanceof Date ? v.toISOString() : String(v);
const str = (v: unknown): string | null => (v == null ? null : String(v));

interface Activity { id: string; kind: string; title: string; detail: string | null; at: string | null; href: string }

export async function GET() {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
    const userId = user.authUserId;

    const [profileRows, courseRows, enrolledRows] = await Promise.all([
      pgQuery<Record<string, any>>(`SELECT preferred_name, avatar_url FROM lms.learner_profiles WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1`, [userId]).catch(() => []),
      pgQuery<Record<string, any>>(`SELECT id, title, code, category, course_type FROM lms.courses WHERE is_published ORDER BY sort_order, title`).catch(() => []),
      pgQuery<Record<string, any>>(`SELECT course_id FROM lms.enrollments WHERE learner_user_id = $1 AND status NOT IN ('dropped','withdrawn','cancelled')`, [userId]).catch(() => []),
    ]);
    const enrolledIds = new Set(enrolledRows.map((r) => String(r.course_id)));
    const courses = courseRows.map((c) => ({ id: String(c.id), title: String(c.title || ""), code: str(c.code), category: str(c.category), courseType: str(c.course_type), enrolled: enrolledIds.has(String(c.id)) }));
    const subjects = [...new Set(courses.map((c) => c.category).filter(Boolean))] as string[];

    // lms.quick_actions — pgQuery never throws (failures surface as []),
    // so the owner column cannot be probed by trial query. Introspect the
    // table's real columns first, then query with the owner column that
    // actually exists (user_id or learner_user_id) and only the display
    // columns that exist. No owner column / no table → honest empty list.
    const qaCols = await pgQuery<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'lms' AND table_name = 'quick_actions'`,
      [],
    ).catch(() => []);
    const qaColSet = new Set(qaCols.map((c) => String(c.column_name)));
    const qaOwner = qaColSet.has("user_id") ? "user_id" : qaColSet.has("learner_user_id") ? "learner_user_id" : null;
    let quickActions: { id: string; label: string; actionType: string | null; targetUrl: string | null; sortOrder: number }[] = [];
    if (qaOwner && qaColSet.has("label")) {
      const sel = ["id", "label", ...["action_type", "target_url", "sort_order"].filter((c) => qaColSet.has(c))];
      const visible = qaColSet.has("is_visible") ? " AND COALESCE(is_visible, true)" : "";
      const order = qaColSet.has("sort_order") ? "sort_order, label" : "label";
      const qaRows = await pgQuery<Record<string, any>>(
        `SELECT ${sel.join(", ")} FROM lms.quick_actions WHERE ${qaOwner} = $1${visible} ORDER BY ${order} LIMIT 12`,
        [userId],
      ).catch(() => []);
      quickActions = qaRows.map((r) => ({ id: String(r.id), label: String(r.label || "Open"), actionType: str(r.action_type), targetUrl: str(r.target_url), sortOrder: num(r.sort_order) }));
    }

    const [enrollActs, lessonActs, subActs, quizActs] = await Promise.all([
      pgQuery<Record<string, any>>(`SELECT e.id, e.enrolled_at, e.last_activity_at, c.title AS course_title FROM lms.enrollments e JOIN lms.courses c ON c.id = e.course_id WHERE e.learner_user_id = $1 ORDER BY COALESCE(e.last_activity_at, e.enrolled_at) DESC LIMIT 10`, [userId]).catch(() => []),
      pgQuery<Record<string, any>>(`SELECT lp.id, lp.status, lp.progress_percentage, lp.completed_at, lp.updated_at, l.title AS lesson_title FROM lms.lesson_progress lp JOIN lms.lessons l ON l.id = lp.lesson_id WHERE lp.learner_user_id = $1 ORDER BY lp.updated_at DESC LIMIT 15`, [userId]).catch(() => []),
      pgQuery<Record<string, any>>(`SELECT s.id, s.status, s.submitted_at, a.title AS assignment_title FROM lms.artifact_submissions s JOIN lms.assignments a ON a.id = s.assignment_id WHERE s.learner_user_id = $1 ORDER BY s.submitted_at DESC NULLS LAST LIMIT 10`, [userId]).catch(() => []),
      pgQuery<Record<string, any>>(`SELECT qa.id, qa.quiz_id, qa.score, qa.max_score, qa.submitted_at, q.title AS quiz_title FROM lms.quiz_attempts qa JOIN lms.quizzes q ON q.id = qa.quiz_id WHERE qa.learner_user_id = $1 ORDER BY qa.submitted_at DESC NULLS LAST LIMIT 10`, [userId]).catch(() => []),
    ]);
    const activity: Activity[] = [
      ...enrollActs.map((r): Activity => ({ id: `enroll-${r.id}`, kind: "enrollment", title: `Enrolled in ${r.course_title || "a course"}`, detail: null, at: iso(r.last_activity_at) ?? iso(r.enrolled_at), href: "/customer/learn" })),
      ...lessonActs.map((r): Activity => ({ id: `lesson-${r.id}`, kind: "lesson", title: String(r.lesson_title || "Lesson"), detail: r.status === "completed" || r.completed_at ? "Completed" : `${Math.round(num(r.progress_percentage))}% complete`, at: iso(r.completed_at) ?? iso(r.updated_at), href: "/customer/learn/lessons" })),
      ...subActs.map((r): Activity => ({ id: `sub-${r.id}`, kind: "submission", title: String(r.assignment_title || "Assignment"), detail: r.status ? `Submission ${String(r.status).replaceAll("_", " ")}` : "Submitted", at: iso(r.submitted_at), href: "/customer/learn/assignments" })),
      ...quizActs.map((r): Activity => ({ id: `quiz-${r.id}`, kind: "quiz", title: String(r.quiz_title || "Quiz"), detail: r.score != null ? `Scored ${num(r.score)}${r.max_score != null ? ` of ${num(r.max_score)}` : ""}` : "Attempt recorded", at: iso(r.submitted_at), href: r.quiz_id ? `/customer/learn/quizzes/${r.quiz_id}` : "/customer/learn/quizzes" })),
    ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")).slice(0, 20);

    return noStore({
      learner: { name: user.name ?? null, email: user.email ?? null, preferredName: profileRows[0]?.preferred_name ?? null, avatarUrl: profileRows[0]?.avatar_url ?? null },
      courses, subjects, quickActions, activity,
    });
  } catch (err: any) {
    console.error("[GET /api/customer/learn/shell]", err);
    return NextResponse.json({ error: err?.message || "Failed to load learn shell" }, { status: 500 });
  }
}
