import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  createInsuranceClaim,
  listVetInsuranceClaims,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/insurance"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §7.1 — the vet's insurance claims face. POST files a
// claim from one of the vet's own COMPLETED consults (the
// telemed_insurance_claims store's first writer); GET lists the vet's
// own filed claims. Identity: the pawz-auth session's auth user id →
// veterinarians.user_id (the roster record); claim ownership rides the
// claim's session, which must be the vet's own consult.

async function vetOrResponse() {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  return { user }
}

function centsOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 ? n : -1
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
  const insurerName = body?.insurerName
    ? String(body.insurerName).trim().slice(0, 200)
    : ""
  const policyNumber = body?.policyNumber
    ? String(body.policyNumber).trim().slice(0, 100)
    : null
  const claimNumber = body?.claimNumber
    ? String(body.claimNumber).trim().slice(0, 100)
    : null
  const notes = body?.notes ? String(body.notes).trim().slice(0, 2000) : null
  const amountClaimedCents = centsOrNull(body?.amountClaimedCents)
  if (!sessionId) {
    return NextResponse.json({ error: "A consult session is required." }, { status: 400 })
  }
  if (!insurerName) {
    return NextResponse.json(
      { error: "Name the insurer this claim is filed against." },
      { status: 400 },
    )
  }
  if (amountClaimedCents === -1) {
    return NextResponse.json(
      { error: "The claimed amount must be a whole number of cents, 0 or more." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const created = await createInsuranceClaim(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      { sessionId, insurerName, policyNumber, claimNumber, amountClaimedCents, notes },
    )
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
          error: `Claims are filed from a completed consult — this consult is ${created.status}.`,
        },
        { status: 409 },
      )
    }
    return NextResponse.json({ error: "That consult isn't on your roster." }, { status: 404 })
  }
  return NextResponse.json({ claim: created.claim })
}

export async function GET(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const sessionId = req.nextUrl.searchParams.get("sessionId")
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const claims = await listVetInsuranceClaims(client, vet, sessionId)
    return { kind: "ok" as const, claims }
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
  return NextResponse.json({ claims: result.claims })
}
