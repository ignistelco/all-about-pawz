import { NextRequest, NextResponse } from "next/server";
import { pgQuery } from "@/lib/pg";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";

// /api/customer/learn/search?q= — global search for the Learn shell
// (§6.16.1.1.4). Searches published courses (title/code/category) and
// published lessons in the learner's enrolled courses (title), real
// lms rows only.

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);
    const q = String(req.nextUrl.searchParams.get("q") || "").trim().slice(0, 100);
    if (q.length < 2) return noStore({ q, courses: [], lessons: [] });
    const like = `%${q.replace(/[%_]/g, "")}%`;
    const userId = user.authUserId;
    const [courseRows, lessonRows] = await Promise.all([
      pgQuery<Record<string, any>>(`SELECT id, title, code, category FROM lms.courses WHERE is_published AND (title ILIKE $1 OR code ILIKE $1 OR category ILIKE $1) ORDER BY title LIMIT 12`, [like]).catch(() => []),
      pgQuery<Record<string, any>>(`SELECT l.id, l.title, c.title AS course_title FROM lms.lessons l JOIN lms.modules m ON m.id = l.module_id JOIN lms.courses c ON c.id = m.course_id WHERE l.is_published AND m.is_published AND l.title ILIKE $1 AND m.course_id IN (SELECT course_id FROM lms.enrollments WHERE learner_user_id = $2 AND status NOT IN ('dropped','withdrawn','cancelled')) ORDER BY l.title LIMIT 12`, [like, userId]).catch(() => []),
    ]);
    return noStore({
      q,
      courses: courseRows.map((r) => ({ id: String(r.id), title: String(r.title || ""), code: r.code ? String(r.code) : null, category: r.category ? String(r.category) : null, href: "/customer/learn" })),
      lessons: lessonRows.map((r) => ({ id: String(r.id), title: String(r.title || ""), courseTitle: r.course_title ? String(r.course_title) : null, href: `/customer/learn/lessons/${r.id}` })),
    });
  } catch (err: any) {
    console.error("[GET /api/customer/learn/search]", err);
    return NextResponse.json({ error: err?.message || "Search failed" }, { status: 500 });
  }
}
