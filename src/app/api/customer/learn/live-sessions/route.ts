import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { sessionForPortal } from "@/lib/portal-session-scope"

// ---------------------------------------------------------------------------
// GET /api/customer/learn/live-sessions — the learner's enrolled
// courses' live sessions, for the Learning Canvas video box. Zoom is
// the live-meeting provider for learning (owner ruling 2026-10-24);
// Mux is seller Go Live only and is never wired here. A session
// without a meeting_url is returned honestly as joinable:false — the
// canvas shows "No video link yet", never a Join link to nowhere.
// Scope is the learner's own enrollments, at the SQL level.
// ---------------------------------------------------------------------------

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}

export async function GET(_req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)
    const enrollmentRows = await pgQuery<{ course_id: string }>(
      `SELECT DISTINCT course_id FROM lms.enrollments
        WHERE learner_user_id = $1 AND status NOT IN ('dropped', 'withdrawn', 'cancelled')`,
      [user.authUserId],
    )
    const courseIds = enrollmentRows.map((r) => String(r.course_id))
    if (!courseIds.length) return noStore({ sessions: [] })
    const rows = await pgQuery<Record<string, any>>(
      `SELECT s.id::text AS id, s.title, s.session_type, s.status,
              s.starts_at::text AS starts_at, s.ends_at::text AS ends_at,
              s.meeting_url, s.meeting_provider, s.course_id::text AS course_id,
              c.title AS course_title
         FROM lms.live_sessions s
         JOIN lms.courses c ON c.id = s.course_id
        WHERE s.course_id = ANY($1::uuid[])
          AND s.status <> 'cancelled'
          AND s.ends_at >= now() - interval '2 hours'
        ORDER BY s.starts_at ASC NULLS LAST
        LIMIT 50`,
      [courseIds],
    )
    const sessions = rows.map((r) => {
      const url = r.meeting_url ? String(r.meeting_url) : null
      const provider =
        r.meeting_provider
          ? String(r.meeting_provider)
          : url && url.includes("zoom.us")
            ? "zoom"
            : null
      return {
        id: String(r.id),
        title: String(r.title ?? "Live session"),
        courseTitle: String(r.course_title ?? "Course"),
        courseId: String(r.course_id),
        sessionType: r.session_type ? String(r.session_type) : null,
        status: String(r.status ?? "scheduled"),
        startsAt: r.starts_at ? String(r.starts_at) : null,
        endsAt: r.ends_at ? String(r.ends_at) : null,
        meetingUrl: url,
        provider,
        joinable: Boolean(url),
      }
    })
    return noStore({ sessions })
  } catch (e: any) {
    return noStore({ error: e?.message || "Failed to load live sessions" }, 500)
  }
}
