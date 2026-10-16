import { NextRequest, NextResponse } from "next/server";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { getLessonDetail, setLessonProgress } from "@/lib/lms/learning-loop";

// ============================================================================
// /api/customer/learn/lesson — the lesson viewer endpoint (Tree §6.16.3.1).
//   GET  ?id=<lessonId>            → lesson content (body + blocks),
//                                    progress, prev/next, quick checks.
//   POST { lessonId, action }      → action: "start" | "complete" writes
//                                    lms.lesson_progress for the learner.
// Learner-scoped at the lib level: the signed-in learner must be enrolled
// in the lesson's course. Errors are plain-language; raw error text never
// reaches the client.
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
    if (!UUID_RE.test(id)) return noStore({ error: "lesson_not_found" }, 404);

    const result = await getLessonDetail(user.authUserId, id);
    if (!result.ok) {
      return result.reason === "not_found"
        ? noStore({ error: "lesson_not_found" }, 404)
        : noStore({ error: "not_enrolled" }, 403);
    }
    return noStore({ lesson: result.lesson });
  } catch (err) {
    console.error("[GET /api/customer/learn/lesson]", err);
    return noStore({ error: "Failed to load this lesson" }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer");
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const body = (await req.json().catch(() => null)) as {
      lessonId?: unknown;
      action?: unknown;
    } | null;
    const lessonId = String(body?.lessonId || "");
    const action = String(body?.action || "");
    if (!UUID_RE.test(lessonId)) return noStore({ error: "lesson_not_found" }, 404);
    if (action !== "start" && action !== "complete") {
      return noStore({ error: "unknown_action" }, 400);
    }

    const result = await setLessonProgress(
      user.authUserId,
      lessonId,
      action as "start" | "complete",
    );
    if (!result.ok) {
      if (result.reason === "not_found") {
        return noStore({ error: "lesson_not_found" }, 404);
      }
      if (result.reason === "not_enrolled") {
        return noStore({ error: "not_enrolled" }, 403);
      }
      return noStore({ error: "Failed to save your progress" }, 500);
    }
    return noStore({
      status: result.status,
      progressPercentage: result.progressPercentage,
    });
  } catch (err) {
    console.error("[POST /api/customer/learn/lesson]", err);
    return noStore({ error: "Failed to save your progress" }, 500);
  }
}
