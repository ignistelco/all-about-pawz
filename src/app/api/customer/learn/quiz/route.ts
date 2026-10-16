import { NextRequest, NextResponse } from "next/server";
import { sessionForPortal } from "@/lib/portal-session-scope";
import {
  getQuizDetail,
  submitQuizAttempt,
  type SubmittedAnswer,
} from "@/lib/lms/learning-loop";

// ============================================================================
// /api/customer/learn/quiz — the Quick Check endpoint (Tree §6.16.3.3).
//   GET  ?id=<quizId>   → quiz + questions (correct answers are never in
//                         this payload), the learner's attempts so far,
//                         and whether another attempt is available.
//   POST { quizId, answers: [{ questionId, selected?, text? }],
//          timeSpentSeconds? }
//                       → grades objective questions server-side, records
//                         the attempt in lms.quiz_attempts /
//                         lms.quiz_attempt_answers, and lands the grade
//                         in lms.grade_book when fully auto-graded.
// Learner-scoped at the lib level (enrollment in the quiz's course).
// Errors are plain-language; raw error text never reaches the client.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const id = String(req.nextUrl.searchParams.get("id") || "");
    if (!UUID_RE.test(id)) return noStore({ error: "quiz_not_found" }, 404);

    const result = await getQuizDetail(user.authUserId, id);
    if (!result.ok) {
      return result.reason === "not_found"
        ? noStore({ error: "quiz_not_found" }, 404)
        : noStore({ error: "not_enrolled" }, 403);
    }
    return noStore({ quiz: result.quiz });
  } catch (err) {
    console.error("[GET /api/customer/learn/quiz]", err);
    return noStore({ error: "Failed to load this quiz" }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const body = (await req.json().catch(() => null)) as {
      quizId?: unknown;
      answers?: unknown;
      timeSpentSeconds?: unknown;
    } | null;
    const quizId = String(body?.quizId || "");
    if (!UUID_RE.test(quizId)) return noStore({ error: "quiz_not_found" }, 404);

    const rawAnswers = Array.isArray(body?.answers) ? body.answers : [];
    const answers: SubmittedAnswer[] = rawAnswers
      .filter(
        (a): a is Record<string, unknown> =>
          !!a && typeof a === "object" && UUID_RE.test(String((a as any).questionId || "")),
      )
      .slice(0, 200)
      .map((a) => ({
        questionId: String(a.questionId),
        selected: Array.isArray(a.selected)
          ? a.selected.map(String).slice(0, 50)
          : a.selected != null
            ? String(a.selected)
            : undefined,
        text: a.text != null ? String(a.text).slice(0, 20000) : undefined,
      }));
    const timeSpentSeconds =
      body?.timeSpentSeconds != null && Number.isFinite(Number(body.timeSpentSeconds))
        ? Math.max(0, Math.round(Number(body.timeSpentSeconds)))
        : undefined;

    const outcome = await submitQuizAttempt(user.authUserId, quizId, answers, timeSpentSeconds);
    if (!outcome.ok) {
      switch (outcome.reason) {
        case "not_found":
          return noStore({ error: "quiz_not_found" }, 404);
        case "not_enrolled":
          return noStore({ error: "not_enrolled" }, 403);
        case "attempt_limit":
          return noStore({ error: "attempt_limit" }, 409);
        case "not_available":
          return noStore({ error: "quiz_not_available" }, 409);
        case "no_questions":
          return noStore({ error: "quiz_has_no_questions" }, 422);
        default:
          return noStore({ error: "Failed to record your attempt" }, 500);
      }
    }
    return noStore({ result: outcome.result });
  } catch (err) {
    console.error("[POST /api/customer/learn/quiz]", err);
    return noStore({ error: "Failed to record your attempt" }, 500);
  }
}
