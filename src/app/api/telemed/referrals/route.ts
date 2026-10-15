import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  createReferral,
  isReferralUrgency,
  listVetReferrals,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/referrals"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine module 5 — the vet's referrals face (§5). POST authors a
// referral-out from one of the vet's own COMPLETED consults (the
// telemed_referrals store's first writer); GET lists the vet's own
// authored referrals. Identity: the pawz-auth session's auth user id →
// veterinarians.user_id (the roster record).

async function vetOrResponse() {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  return { user }
}

export async function POST(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const sessionId = String(body?.sessionId || "").trim()
  const practiceId = body?.practiceId ? String(body.practiceId).trim() : null
  const externalPracticeName = body?.externalPracticeName
    ? String(body.externalPracticeName).trim().slice(0, 300)
    : null
  const specialty = body?.specialty ? String(body.specialty).trim().slice(0, 200) : null
  const reason = String(body?.reason || "").trim()
  const urgencyRaw = body?.urgency ? String(body.urgency).trim().toUpperCase() : null
  if (!sessionId) {
    return NextResponse.json({ error: "A consult session is required." }, { status: 400 })
  }
  if (Boolean(practiceId) === Boolean(externalPracticeName)) {
    return NextResponse.json(
      {
        error:
          "Name exactly one target: a network practice or an external practice name.",
      },
      { status: 400 },
    )
  }
  if (reason.length < 2) {
    return NextResponse.json(
      { error: "Say why you are referring this patient." },
      { status: 400 },
    )
  }
  if (urgencyRaw && !isReferralUrgency(urgencyRaw)) {
    return NextResponse.json(
      { error: "Urgency must be EMERGENCY, URGENT, ROUTINE, or INFO." },
      { status: 400 },
    )
  }
  const urgency =
    urgencyRaw && isReferralUrgency(urgencyRaw) ? urgencyRaw : undefined
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const created = await createReferral(client, vet, user?.authUserId ?? null, req, {
      sessionId,
      practiceId,
      externalPracticeName,
      specialty,
      reason: reason.slice(0, 2000),
      urgency,
    })
    return { kind: "created" as const, created }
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
  const { created } = result
  if (!created.ok) {
    if (created.error === "consult_not_completed") {
      return NextResponse.json(
        {
          error: `Referrals are written from a completed consult — this consult is ${created.status}.`,
        },
        { status: 409 },
      )
    }
    if (created.error === "practice_not_found") {
      return NextResponse.json(
        { error: "That practice isn't in the referral network." },
        { status: 404 },
      )
    }
    return NextResponse.json({ error: "That consult isn't on your roster." }, { status: 404 })
  }
  return NextResponse.json({ referral: created.referral })
}

export async function GET(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const sessionId = req.nextUrl.searchParams.get("sessionId")
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const referrals = await listVetReferrals(client, vet, sessionId)
    return { kind: "ok" as const, referrals }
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
  return NextResponse.json({ referrals: result.referrals })
}
