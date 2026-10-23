import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { auditAction, getActorIdFromRequest } from "@/lib/quick-actions/audit"
import { resolveAdminActor, requestIp } from "@/lib/admin/actor"
import {
  ADMIN_SESSION_STASH_COOKIE,
  resolveImpersonationIdentity,
  type ImpersonationTargetType,
} from "@/lib/admin/impersonation"
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  signSession,
  type ResolvedPortalUser,
} from "@/lib/pawz-auth"

// ---------------------------------------------------------------------------
// GET /api/admin/impersonation/enter?sessionId= — K1 · the session leg's
// door. Entering is a deliberate act SEPARATE from starting the record:
//
//   · gated to the administration module, like every K1 act;
//   · the record must be ACTIVE and owned by the calling admin (the
//     admin_email on the record must be the caller's) — nobody enters
//     another admin's impersonation;
//   · the target must have a resolvable portal identity
//     (lib/admin/impersonation resolveImpersonationIdentity) — no
//     identity, no entry, and the refusal says why;
//   · the minted token is MARKED (SessionPayload.impersonation carries
//     the record id + the admin's email + the target), lives ONE HOUR,
//     and the admin's own session cookie is stashed in
//     pawz_admin_session so ending restores it exactly.
//
// The response is a redirect to the target portal's home with both
// cookies set. The banner (root layout) renders from the mark; ending
// runs through POST /api/impersonation/session.
// ---------------------------------------------------------------------------

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const IMPERSONATION_TTL_SECONDS = 60 * 60

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write")
  if (gate) return gate
  const tenant = resolveTenantId(req)
  const sessionId = (req.nextUrl.searchParams.get("sessionId") || "").trim()
  if (!UUID_RE.test(sessionId)) {
    return NextResponse.json({ error: "sessionId must be an impersonation session id" }, { status: 400 })
  }

  const out = await withPg(async (client) => {
    const actor = await resolveAdminActor(client, tenant)
    const { rows } = await client.query(
      `SELECT id::text AS id, target_type, target_id, target_label, reason,
              status, admin_email
         FROM public.admin_impersonation_sessions
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [sessionId, tenant],
    )
    const rec = rows[0]
    if (!rec) return { kind: "missing" as const }
    if (rec.status !== "active") return { kind: "ended" as const }
    if (!actor.email || String(rec.admin_email).toLowerCase() !== actor.email.toLowerCase()) {
      return { kind: "not_owner" as const }
    }
    const identity = await resolveImpersonationIdentity(
      client, tenant, TENANT_ID(),
      rec.target_type as ImpersonationTargetType, String(rec.target_id),
    )
    if (!identity) return { kind: "no_identity" as const, targetType: String(rec.target_type) }
    return {
      kind: "ok" as const,
      actorEmail: actor.email,
      record: {
        targetType: String(rec.target_type),
        targetId: String(rec.target_id),
        targetLabel: rec.target_label ? String(rec.target_label) : null,
        reason: String(rec.reason),
      },
      identity,
    }
  })
  if (!out) {
    return NextResponse.json({ error: "Database unavailable — no session was minted." }, { status: 503 })
  }
  if (out.kind === "missing") {
    return NextResponse.json({ error: "No impersonation session with that id exists in this tenant." }, { status: 404 })
  }
  if (out.kind === "ended") {
    return NextResponse.json({ error: "That impersonation session has already ended." }, { status: 409 })
  }
  if (out.kind === "not_owner") {
    return NextResponse.json(
      { error: "Only the admin who started this impersonation record can enter it." },
      { status: 403 },
    )
  }
  if (out.kind === "no_identity") {
    return NextResponse.json(
      {
        error:
          `That ${out.targetType} has no resolvable portal identity to enter as ` +
          "(no linked auth identity on the target's record). The governed record stands; " +
          "entering is refused rather than minting a session that resolves to nobody.",
      },
      { status: 409 },
    )
  }

  const user: ResolvedPortalUser = {
    authUserId: out.identity.authUserId,
    email: out.identity.email,
    name: out.identity.name,
    role: out.identity.role,
    scope: out.identity.scope,
    membershipRole: out.identity.membershipRole,
    homeTenantId: tenant,
    impersonation: {
      sessionId,
      byEmail: out.actorEmail,
      targetType: out.record.targetType,
      targetId: out.record.targetId,
    },
  }
  const token = signSession(user, IMPERSONATION_TTL_SECONDS)

  const actorId = await getActorIdFromRequest(req).catch(() => null)
  await auditAction({
    action: "k1_impersonation_enter",
    domain: "crm",
    tableName: "admin_impersonation_sessions",
    recordId: sessionId,
    afterData: {
      tenant_id: tenant,
      target_type: out.record.targetType,
      target_id: out.record.targetId,
      target_label: out.record.targetLabel,
      ttl_seconds: IMPERSONATION_TTL_SECONDS,
    },
    actorUserId: actorId,
    ipAddress: requestIp(req),
  })

  const host = req.headers.get("x-forwarded-host") || req.nextUrl.host
  const cookieOpts = sessionCookieOptions(host)
  const res = NextResponse.redirect(new URL(out.identity.portalPath, req.nextUrl.origin))
  // Stash the admin's own session first (only when one is present), then
  // replace the live session cookie with the marked impersonation token.
  const adminToken = req.cookies.get(SESSION_COOKIE_NAME)?.value
  if (adminToken) {
    res.cookies.set(ADMIN_SESSION_STASH_COOKIE, adminToken, cookieOpts)
  }
  res.cookies.set(SESSION_COOKIE_NAME, token, { ...cookieOpts, maxAge: IMPERSONATION_TTL_SECONDS })
  return res
}
