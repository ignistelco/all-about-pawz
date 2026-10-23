import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { auditAction } from "@/lib/quick-actions/audit"
import { ADMIN_SESSION_STASH_COOKIE } from "@/lib/admin/impersonation"
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  verifySessionToken,
} from "@/lib/pawz-auth"

// ---------------------------------------------------------------------------
// /api/impersonation/session — K1 · the live impersonation session's own
// endpoint. The caller here is NOT an admin session — it is the marked
// impersonation token itself — so authority is the token's signed
// impersonation claim plus its governed record
// (admin_impersonation_sessions), never a client-supplied id.
//
//   GET  — the banner's read: is this session an impersonation, whose
//          record governs it, and is that record still active? A record
//          ended from the desk reports record_status 'ended' here, and
//          the banner forces its exit control on sight.
//   POST — end: state-guarded record close (ended_by = the admin of
//          record), audit, then the cookie swap back: the stashed admin
//          session (pawz_admin_session, set at enter) becomes
//          pawz_session again; without a stash the session cookie is
//          cleared and the admin signs in fresh.
// ---------------------------------------------------------------------------

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function claimOf(req: NextRequest) {
  const payload = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value)
  return payload?.impersonation ?? null
}

export async function GET(req: NextRequest) {
  const claim = claimOf(req)
  if (!claim) return NextResponse.json({ impersonation: null })
  const record = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT target_label, reason, status, started_at
         FROM public.admin_impersonation_sessions
        WHERE id = $1::uuid`,
      [claim.sessionId],
    )
    return rows[0] ?? null
  }).catch(() => null)
  return NextResponse.json({
    impersonation: {
      session_id: claim.sessionId,
      by_email: claim.byEmail,
      target_type: claim.targetType,
      target_id: claim.targetId,
      target_label: record?.target_label ?? null,
      reason: record?.reason ?? null,
      started_at: record?.started_at ?? null,
      record_status: record ? String(record.status) : "missing",
    },
  })
}

export async function POST(req: NextRequest) {
  const claim = claimOf(req)
  if (!claim) {
    return NextResponse.json({ error: "This session is not an impersonation session." }, { status: 400 })
  }
  const ended = await withPg(async (c) => {
    const { rows } = await c.query(
      `UPDATE public.admin_impersonation_sessions
          SET status = 'ended', ended_at = now(), ended_by = $1, updated_at = now()
        WHERE id = $2::uuid AND status = 'active'
        RETURNING id::text AS id`,
      [claim.byEmail, claim.sessionId],
    )
    return rows.length > 0
  }).catch(() => false)

  await auditAction({
    action: "k1_impersonation_exit",
    domain: "crm",
    tableName: "admin_impersonation_sessions",
    recordId: claim.sessionId,
    afterData: {
      ended_by: claim.byEmail,
      target_type: claim.targetType,
      target_id: claim.targetId,
      record_was_active: ended,
    },
    actorUserId: null,
    ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
  }).catch(() => null)

  const host = req.headers.get("x-forwarded-host") || req.nextUrl.host
  const cookieOpts = sessionCookieOptions(host)
  const res = NextResponse.json({ ok: true, redirect: "/admin", record_ended: ended })
  const stash = req.cookies.get(ADMIN_SESSION_STASH_COOKIE)?.value
  if (stash) {
    res.cookies.set(SESSION_COOKIE_NAME, stash, cookieOpts)
  } else {
    res.cookies.set(SESSION_COOKIE_NAME, "", { ...cookieOpts, maxAge: 0 })
  }
  res.cookies.set(ADMIN_SESSION_STASH_COOKIE, "", { ...cookieOpts, maxAge: 0 })
  return res
}
