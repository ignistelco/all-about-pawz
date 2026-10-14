import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  advanceInsuranceClaim,
  resolveTelemedVet,
  rxSessionUser,
  type AdvanceInsuranceClaimAction,
} from "@/lib/telemedicine/insurance"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/insurance-claims/[id]/advance — record the claim's
// progression and the insurer's decision as the filing vet learns of
// them (§7.1): the insurer takes the claim under review; the claim is
// approved, partially approved (approved amount required), or denied
// (denial reason required) — decided_at stamped on decisions. The
// store's 'paid' state is not reachable here: payment reconciliation
// belongs to §8.3 under the money model (see insurance.ts's header).
// Body: { action: "review" | "approve" | "partial_approve" | "deny",
//         amountApprovedCents?, denialReason?, notes? }.

const ACTIONS: AdvanceInsuranceClaimAction[] = [
  "review",
  "approve",
  "partial_approve",
  "deny",
]

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const action = String(body?.action || "").trim() as AdvanceInsuranceClaimAction
  if (!ACTIONS.includes(action)) {
    return NextResponse.json(
      { error: "Action must be review, approve, partial_approve, or deny." },
      { status: 400 },
    )
  }
  let amountApprovedCents: number | null = null
  if (body?.amountApprovedCents !== undefined && body?.amountApprovedCents !== null) {
    const n = Number(body.amountApprovedCents)
    if (!Number.isInteger(n) || n < 0) {
      return NextResponse.json(
        { error: "The approved amount must be a whole number of cents, 0 or more." },
        { status: 400 },
      )
    }
    amountApprovedCents = n
  }
  const denialReason = body?.denialReason
    ? String(body.denialReason).trim().slice(0, 2000)
    : null
  const notes = body?.notes ? String(body.notes).trim().slice(0, 2000) : null
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const advanced = await advanceInsuranceClaim(
      client,
      vet,
      user.authUserId ?? null,
      req,
      id,
      action,
      { amountApprovedCents, denialReason, notes },
    )
    return { kind: "advanced" as const, advanced }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  const { advanced } = result
  if (!advanced.ok) {
    if (advanced.error === "not_found") {
      return NextResponse.json({ error: "That claim isn't yours." }, { status: 404 })
    }
    if (advanced.error === "amount_required") {
      return NextResponse.json(
        { error: "A partial approval needs the approved amount." },
        { status: 400 },
      )
    }
    if (advanced.error === "reason_required") {
      return NextResponse.json(
        { error: "A denial needs the insurer's reason." },
        { status: 400 },
      )
    }
    return NextResponse.json(
      {
        error: `A ${advanced.status} claim can't move that way — check its current state.`,
      },
      { status: 409 },
    )
  }
  return NextResponse.json({ claim: advanced.claim })
}
