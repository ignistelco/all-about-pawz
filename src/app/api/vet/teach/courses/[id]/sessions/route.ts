import { NextRequest, NextResponse } from "next/server"
import { teachSession, canAuthorCourse } from "@/lib/lms/teach"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"

// ---------------------------------------------------------------------------
// /api/vet/teach/courses/[id]/sessions — an instructor's live sessions
// for a course they author (Teach gate, same as every Teach write).
// A session is a Zoom meeting the instructor provides: meeting_url is
// the instructor's own Zoom link, pasted in — Teach never mints a
// meeting URL, because no LMS meeting provider is configured and a
// minted URL that goes nowhere would be a fabrication. A session
// with no link is listed honestly as having no video room yet; the
// Learning Canvas video box then shows "No video link yet".
// Gate shape (fixed 2026-10-24, continuation 11): teachSession()
// returns a TeachActor or null — the old code read s.ok / s.userId
// off it, so every call answered 403 with an empty error, and no
// instructor could ever list or schedule a session through this route.
// ---------------------------------------------------------------------------

type Params = { params: Promise<{ id: string }> }

const UUID = /^[0-9a-f-]{36}$/i

export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid course" }, { status: 400 })
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  if (!(await canAuthorCourse(actor, id))) {
    return NextResponse.json({ error: "Not yours to author" }, { status: 404 })
  }
  const rows = await pgQuery<Record<string, any>>(
    `SELECT id::text AS id, title, session_type, status,
            starts_at::text AS starts_at, ends_at::text AS ends_at,
            meeting_url, meeting_provider
       FROM lms.live_sessions
      WHERE tenant_id = $1 AND course_id = $2::uuid
      ORDER BY starts_at ASC NULLS LAST`,
    [TENANT_ID(), id],
  )
  return NextResponse.json({ ok: true, sessions: rows })
}

export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid course" }, { status: 400 })
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  if (!(await canAuthorCourse(actor, id))) {
    return NextResponse.json({ error: "Not yours to author" }, { status: 404 })
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const title = typeof body.title === "string" ? body.title.trim() : ""
  const startsAt = typeof body.startsAt === "string" ? body.startsAt.trim() : ""
  const endsAt = typeof body.endsAt === "string" ? body.endsAt.trim() : ""
  const meetingUrl = typeof body.meetingUrl === "string" ? body.meetingUrl.trim() : ""
  if (!title) return NextResponse.json({ error: "A session title is required." }, { status: 400 })
  if (!startsAt || Number.isNaN(Date.parse(startsAt))) {
    return NextResponse.json({ error: "A valid start time is required." }, { status: 400 })
  }
  if (meetingUrl && !/^https:\/\//.test(meetingUrl)) {
    return NextResponse.json({ error: "A meeting link must start with https://." }, { status: 400 })
  }
  // ends_at is NOT NULL in the live table, but the Teach form leaves
  // it blank for an open-ended class — default to one hour after the
  // start rather than inserting NULL and failing. The default is
  // visible in the returned session, never hidden.
  const endsAtValue =
    endsAt && !Number.isNaN(Date.parse(endsAt))
      ? endsAt
      : new Date(Date.parse(startsAt) + 60 * 60 * 1000).toISOString()
  // Zoom is the learning live-meeting provider (owner ruling 2026-10-24);
  // the URL the instructor pastes is their Zoom link either way.
  // 'live_class' is admitted by the live session_type CHECK as widened
  // by migration 20261178 (the old CHECK rejected it, as it rejected
  // the learner Meet schedule's 'learner_meeting').
  const provider = "zoom"
  const rows = await pgQuery<Record<string, any>>(
    `INSERT INTO lms.live_sessions
       (tenant_id, course_id, title, session_type, status, starts_at, ends_at,
        meeting_url, meeting_provider, instructor_user_id)
     VALUES ($1, $2::uuid, $3, 'live_class', 'scheduled', $4, NULLIF($5, '')::timestamptz,
             NULLIF($6, ''), $7, $8::uuid)
     RETURNING id::text AS id, title, status, starts_at::text AS starts_at,
               ends_at::text AS ends_at, meeting_url, meeting_provider`,
    [TENANT_ID(), id, title, startsAt, endsAtValue, meetingUrl || null, provider, actor.authUserId],
  )
  // pgQuery never throws — a failed insert surfaces as []. Answering
  // 201 with no session here is how the pre-fix route "succeeded"
  // while persisting nothing; a failed write is a 500, stated.
  if (!rows[0]) return NextResponse.json({ error: "That live session couldn't be created." }, { status: 500 })
  return NextResponse.json({ ok: true, session: rows[0] }, { status: 201 })
}
