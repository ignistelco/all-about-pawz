import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  getMyConsult,
  MASTER_TENANT,
  moveConsultToShift,
  releaseShiftForConsult,
} from "@/lib/telemedicine/customer"
import { requestIp, requestUserAgent, writeTelemedAudit } from "@/lib/telemedicine/audit"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// PATCH /api/customer/telemedicine/consults/[id] — the customer's own
// actions on their consult (§3.2): the surface was view-only.
//   { action: "cancel" }                    → status 'cancelled'
//   { action: "reschedule", scheduledAt }   → scheduled_at moved
// Ownership is enforced by getMyConsult (tenant + client predicates in
// SQL). Terminal consults (completed / in progress / cancelled /
// no-show / failed, or with a finalized SOAP) refuse both actions.
// Every action lands in clinical.telemed_audit_log, like every other
// consult event.
// ============================================================================

const TERMINAL = new Set(["completed", "in_progress", "cancelled", "no_show", "failed"])

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { user, identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await ctx.params
  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || "")

  const consult = await withPg((client) => getMyConsult(client, identity, id))
  if (!consult) {
    return NextResponse.json({ error: "That consult isn't on your account." }, { status: 404 })
  }
  if (TERMINAL.has(consult.status) || (consult as any).soapFinalizedAt) {
    return NextResponse.json(
      { error: "This consult can no longer be changed — it has already happened or been closed." },
      { status: 409 },
    )
  }

  if (action === "cancel") {
    await withPg(async (client) => {
      await client.query(
        `UPDATE clinical.consultation_sessions
            SET status = 'cancelled', updated_at = now()
          WHERE tenant_id = $1 AND client_id = $2 AND id = $3`,
        [MASTER_TENANT(), identity.crmCustomerId, id],
      )
      // A cancelled consult frees its availability window for rebooking.
      await releaseShiftForConsult(client, id)
    })
    await writeTelemedAudit(null, {
      tenantId: MASTER_TENANT(),
      actorId: user?.authUserId || null,
      actorType: "pet_owner",
      action: "consult.cancelled_by_client",
      consultationSessionId: id,
      patientRef: (consult as any).petId ? String((consult as any).petId) : null,
      reason: typeof body?.reason === "string" ? body.reason.slice(0, 500) : null,
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
    const refreshed = await withPg((client) => getMyConsult(client, identity, id))
    return NextResponse.json({ consult: refreshed })
  }

  if (action === "reschedule") {
    const when = new Date(String(body?.scheduledAt || ""))
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
      return NextResponse.json({ error: "Pick a future date and time for the new appointment." }, { status: 400 })
    }
    // Slot rule, same as booking: a reschedule to a time outside the
    // assigned vet's declared windows (or onto another live consult)
    // is refused, and a successful move claims the new window.
    const moved = await withPg(async (client) =>
      moveConsultToShift(client, {
        consultId: id,
        vetId: consult.vetId,
        patientState: consult.patientState,
        newScheduledAt: when.toISOString(),
      }),
    )
    if (moved && !moved.ok) {
      return NextResponse.json(
        { error: moved.message, code: moved.error },
        { status: moved.error === "shift_not_found" ? 422 : 409 },
      )
    }
    await withPg(async (client) => {
      await client.query(
        `UPDATE clinical.consultation_sessions
            SET scheduled_at = $4, updated_at = now()
          WHERE tenant_id = $1 AND client_id = $2 AND id = $3`,
        [MASTER_TENANT(), identity.crmCustomerId, id, when.toISOString()],
      )
    })
    await writeTelemedAudit(null, {
      tenantId: MASTER_TENANT(),
      actorId: user?.authUserId || null,
      actorType: "pet_owner",
      action: "consult.rescheduled_by_client",
      consultationSessionId: id,
      patientRef: (consult as any).petId ? String((consult as any).petId) : null,
      details: { from: consult.scheduledAt, to: when.toISOString() },
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
    const refreshed = await withPg((client) => getMyConsult(client, identity, id))
    return NextResponse.json({ consult: refreshed })
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 })
}
