import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { teachSession, canAuthorCourse } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Contributor invitations (lms.collaborative_authors):
//   GET  — the caller's own pending invitations (their contributor inbox).
//   POST — an author of a course invites a contributor BY EMAIL. The
//          invitee must already hold an account: the row's user_id FK
//          is to auth.users, so resolution starts at auth.users itself
//          (the single login signup creates) and only then falls back
//          to portal_users / customers by email. Resolving only through
//          the fallbacks broke the normal case live: a contributor who
//          signs up gets an auth user plus CRM/portal-customer rows,
//          but no portal_users or salon customers row, so every invite
//          to them answered 404 "signs up first" forever. An invitation
//          to a stranger still cannot be written honestly — the route
//          says so instead of inventing a user. Status starts
//          'invited'; nothing about the invite publishes anything — the
//          contributor drafts, admin publish remains the gate.
export async function GET() {
  const actor = await teachSession()
  // The inbox is also for invitees who are not yet instructors/vets:
  // fall through to a plain session read when the Teach gate fails.
  let userId: string | null = actor?.authUserId ?? null
  if (!userId) {
    const { cookies } = await import("next/headers")
    const { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } = await import("@/lib/pawz-auth")
    const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
    const user = payload ? sessionFromPayload(payload) : null
    userId = user?.authUserId ?? null
  }
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const rows = await pgQuery<Record<string, any>>(
    `SELECT ca.id, ca.course_id, ca.role, ca.status, ca.invited_at,
            c.title AS course_title
       FROM lms.collaborative_authors ca
       JOIN lms.courses c ON c.id = ca.course_id
      WHERE ca.user_id = $1::uuid AND ca.status = 'invited'
      ORDER BY ca.invited_at DESC NULLS LAST`,
    [userId],
  )
  return NextResponse.json({
    invites: rows.map((r) => ({
      id: String(r.id), courseId: String(r.course_id), courseTitle: String(r.course_title || ""),
      role: r.role ? String(r.role) : null, status: String(r.status),
      invitedAt: r.invited_at ? String(r.invited_at) : null,
    })),
  })
}

export async function POST(req: NextRequest) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const courseId = String(body?.courseId || "")
  const email = String(body?.inviteeEmail || "").trim().toLowerCase()
  const role = String(body?.role || "contributor").trim().slice(0, 50) || "contributor"
  if (!/^[0-9a-f-]{36}$/i.test(courseId)) {
    return NextResponse.json({ error: "Pick the course to invite a contributor to." }, { status: 400 })
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Give the contributor's account email." }, { status: 400 })
  }
  // Role must satisfy the live CHECK (migration 20261178 widens it to
  // include 'contributor'); anything else would fail the insert with
  // a 500, so it is a 400 here.
  const ALLOWED_ROLES = ["contributor", "lead_author", "co_author", "reviewer", "co_instructor"]
  if (!ALLOWED_ROLES.includes(role)) {
    return NextResponse.json({ error: "Pick a contributor role: contributor, lead_author, co_author, reviewer, or co_instructor." }, { status: 400 })
  }
  if (!(await canAuthorCourse(actor, courseId))) {
    return NextResponse.json({ error: "That course isn't yours to author." }, { status: 404 })
  }
  // Resolve the invitee FIRST (auth.users is the login; the fallbacks
  // cover staff/salon identities), then check for an existing row by
  // the resolved id — the old order checked duplicates through the
  // fallback tables only, so it could neither find nor dedupe a
  // plain signed-up contributor.
  const authUser = await pgQuery<{ id: string }>(
    `SELECT id FROM auth.users WHERE lower(email) = $1 LIMIT 1`,
    [email],
  )
  let inviteeId = authUser[0]?.id ? String(authUser[0].id) : null
  if (!inviteeId) {
    const portalUser = await pgQuery<{ user_id: string }>(
      `SELECT user_id FROM public.portal_users WHERE lower(email) = $1 AND user_id IS NOT NULL LIMIT 1`,
      [email],
    )
    inviteeId = portalUser[0]?.user_id ? String(portalUser[0].user_id) : null
  }
  if (!inviteeId) {
    const cust = await pgQuery<{ userId: string }>(
      `SELECT "userId" FROM public.customers WHERE lower(email) = $1 AND "userId" IS NOT NULL LIMIT 1`,
      [email],
    )
    inviteeId = cust[0]?.userId ? String(cust[0].userId) : null
  }
  if (!inviteeId) {
    return NextResponse.json(
      { error: "No account with that email was found — the contributor signs up first, then you invite them." },
      { status: 404 },
    )
  }
  const existing = await pgQuery<{ id: string; status: string }>(
    `SELECT id, status FROM lms.collaborative_authors
      WHERE course_id = $1::uuid AND user_id = $2::uuid LIMIT 1`,
    [courseId, inviteeId],
  )
  if (existing[0]) {
    return NextResponse.json(
      { error: `That contributor already has a ${existing[0].status} row on this course.` },
      { status: 409 },
    )
  }
  const rows = await pgQuery<Record<string, any>>(
    `INSERT INTO lms.collaborative_authors
       (tenant_id, course_id, user_id, role, status, invited_by, invited_at, metadata)
     VALUES ($1, $2::uuid, $3::uuid, $4, 'invited', $5::uuid, now(), $6::jsonb)
     RETURNING id, course_id, user_id, role, status, invited_at`,
    [TENANT_ID(), courseId, inviteeId, role, actor.authUserId, JSON.stringify({ invited_email: email })],
  )
  if (!rows[0]) return NextResponse.json({ error: "That invitation couldn't be created." }, { status: 500 })
  return NextResponse.json(
    { invite: { id: String(rows[0].id), courseId: String(rows[0].course_id), role: String(rows[0].role), status: String(rows[0].status) } },
    { status: 201 },
  )
}
