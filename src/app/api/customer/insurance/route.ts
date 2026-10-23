import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { requestIp, requestUserAgent, writeTelemedAudit } from "@/lib/telemedicine/audit"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/insurance — the customer's insurance surface (§4.4).
// The claims machinery is clinical.telemed_insurance_claims (the same
// store the vet files into and the desk settles) — this route is the
// pet owner's side of it:
//   GET   → my claims + my completed consults that can still take a
//           claim + the platform's insurance partners (carrier door)
//   POST  → file a claim against one of MY completed consults
//           (status 'draft', the same first state the vet flow uses)
//   PATCH → { claimId, action: "submit" } sends a draft claim
//           (draft → submitted, submitted_at stamped)
// Ownership rides client_id = the session's CRM customer, in SQL.
// ============================================================================

async function myClaims(client: any, customerId: string) {
  const { rows } = await client.query(
    `SELECT c.id, c.session_id, c.pet_id, c.insurer_name, c.policy_number,
            c.claim_number, c.amount_claimed_cents, c.amount_approved_cents,
            c.status, c.submitted_at, c.decided_at, c.denial_reason, c.notes,
            c.created_at, p.name AS pet_name
       FROM clinical.telemed_insurance_claims c
       LEFT JOIN public.crm_pets p ON p.id = c.pet_id
      WHERE c.tenant_id = $1 AND c.client_id = $2::uuid
      ORDER BY c.created_at DESC
      LIMIT 100`,
    [MASTER_TENANT(), customerId],
  )
  return rows
}

export async function GET() {
  const { identity } = await telemedSession()
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const out = await withPg(async (client) => {
    const claims = await myClaims(client, identity.crmCustomerId!)
    const eligible = await client.query(
      `SELECT s.id, s.scheduled_at, s.created_at, p.name AS pet_name,
              s.gross_consult_fee_cents, s.currency
         FROM clinical.consultation_sessions s
         LEFT JOIN public.crm_pets p ON p.id = s.pet_id
        WHERE s.tenant_id = $1 AND s.client_id = $2::uuid AND s.status = 'completed'
          AND NOT EXISTS (
            SELECT 1 FROM clinical.telemed_insurance_claims c
             WHERE c.session_id = s.id AND c.tenant_id = $1
          )
        ORDER BY s.created_at DESC
        LIMIT 50`,
      [MASTER_TENANT(), identity.crmCustomerId],
    )
    const partners = await client.query(
      `SELECT name, website, claims_portal_url FROM clinical.insurance_partners
        WHERE tenant_id = $1 AND status = 'active'
        ORDER BY name`,
      [MASTER_TENANT()],
    )
    return { claims, eligible: eligible.rows, partners: partners.rows }
  })
  return NextResponse.json(out)
}

export async function POST(req: NextRequest) {
  const { user, identity } = await telemedSession()
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const body = await req.json().catch(() => ({}))
  const sessionId = String(body?.sessionId || "")
  const insurerName = String(body?.insurerName || "").trim().slice(0, 200)
  const policyNumber = body?.policyNumber ? String(body.policyNumber).trim().slice(0, 100) : null
  const amountClaimedCents = Number.isFinite(Number(body?.amountClaimedCents))
    ? Math.max(0, Math.round(Number(body.amountClaimedCents)))
    : null
  const notes = body?.notes ? String(body.notes).slice(0, 1000) : null
  if (!sessionId || !insurerName) {
    return NextResponse.json({ error: "Pick the consult and name the insurer." }, { status: 400 })
  }

  const claim = await withPg(async (client) => {
    const s = await client.query(
      `SELECT id, pet_id::text AS pet_id, status FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2::uuid AND client_id = $3::uuid LIMIT 1`,
      [MASTER_TENANT(), sessionId, identity.crmCustomerId],
    )
    const session = s.rows[0]
    if (!session) return { error: "That consult isn't on your account.", status: 404 as const }
    if (session.status !== "completed") {
      return { error: "Claims can only be filed against a completed consult.", status: 409 as const }
    }
    const ins = await client.query(
      `INSERT INTO clinical.telemed_insurance_claims
         (tenant_id, session_id, pet_id, client_id, insurer_name,
          policy_number, claim_number, amount_claimed_cents, notes, status)
       VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, $6, NULL, $7, $8, 'draft')
       RETURNING id`,
      [MASTER_TENANT(), sessionId, session.pet_id, identity.crmCustomerId, insurerName, policyNumber, amountClaimedCents, notes],
    )
    return { id: String(ins.rows[0].id) }
  })
  if ((claim as any)?.error) {
    return NextResponse.json({ error: (claim as any).error }, { status: (claim as any).status || 400 })
  }
  await writeTelemedAudit(null, {
    tenantId: MASTER_TENANT(),
    actorId: user?.authUserId || null,
    actorType: "pet_owner",
    action: "insurance_claim.filed",
    consultationSessionId: sessionId,
    details: { claim_id: (claim as any).id, insurer: insurerName },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  const claims = await withPg((client) => myClaims(client, identity.crmCustomerId!))
  return NextResponse.json({ claims }, { status: 201 })
}

export async function PATCH(req: NextRequest) {
  const { user, identity } = await telemedSession()
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const body = await req.json().catch(() => ({}))
  const claimId = String(body?.claimId || "")
  if (body?.action !== "submit" || !claimId) {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 })
  }
  const updated = await withPg(async (client) => {
    const { rowCount } = await client.query(
      `UPDATE clinical.telemed_insurance_claims
          SET status = 'submitted', submitted_at = now(), updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid AND client_id = $3::uuid AND status = 'draft'`,
      [MASTER_TENANT(), claimId, identity.crmCustomerId],
    )
    return rowCount || 0
  })
  if (!updated) {
    return NextResponse.json({ error: "That claim isn't a draft on your account." }, { status: 409 })
  }
  await writeTelemedAudit(null, {
    tenantId: MASTER_TENANT(),
    actorId: user?.authUserId || null,
    actorType: "pet_owner",
    action: "insurance_claim.submitted",
    details: { claim_id: claimId },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  const claims = await withPg((client) => myClaims(client, identity.crmCustomerId!))
  return NextResponse.json({ claims })
}
