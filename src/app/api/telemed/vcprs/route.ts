import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  establishVcpr,
  isVcprMethod,
  listVetVcprs,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/vcprs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §2.1 — VCPR records (the virtual_vcprs store's first
// writer). POST establishes a VCPR: from one of the vet's own COMPLETED
// consults, or as a direct recording of an encounter the vet attests
// (in person, or virtual where the patient's state rule allows it).
// GET lists the vet's own established records. Identity: the pawz-auth
// session's auth user id → veterinarians.user_id (the roster record).

async function vetOrResponse() {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  return { user }
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const sessionId = body?.sessionId ? String(body.sessionId).trim() : null
  const clientId = body?.clientId ? String(body.clientId).trim() : null
  const petId = body?.petId ? String(body.petId).trim() : null
  const stateCode = body?.stateCode
    ? String(body.stateCode).trim().toUpperCase()
    : null
  const methodRaw = body?.method ? String(body.method).trim() : ""
  if (!isVcprMethod(methodRaw)) {
    return NextResponse.json(
      {
        error:
          "Say how this VCPR was established: method must be in_person or virtual.",
      },
      { status: 400 },
    )
  }
  if (sessionId) {
    if (!UUID_RE.test(sessionId)) {
      return NextResponse.json(
        { error: "That consult session id isn't valid." },
        { status: 400 },
      )
    }
  } else {
    if (!clientId || !UUID_RE.test(clientId) || !petId || !UUID_RE.test(petId)) {
      return NextResponse.json(
        {
          error:
            "A direct VCPR recording needs the client and pet it covers — or establish it from a completed consult instead.",
        },
        { status: 400 },
      )
    }
    if (!stateCode || !/^[A-Z]{2}$/.test(stateCode)) {
      return NextResponse.json(
        { error: "Say which state's rule this VCPR was established under." },
        { status: 400 },
      )
    }
  }
  const method = methodRaw
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const established = await establishVcpr(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      { sessionId, clientId, petId, stateCode, method },
    )
    return { kind: "done" as const, established }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  const { established } = result
  if (!established.ok) {
    switch (established.error) {
      case "consult_not_completed":
        return NextResponse.json(
          {
            error: `A VCPR is established from a completed consult — this consult is ${established.status}.`,
          },
          { status: 409 },
        )
      case "state_rule_missing":
        return NextResponse.json(
          {
            error:
              "No VCPR rule is on file for that state, so a VCPR can't be recorded under it yet.",
          },
          { status: 422 },
        )
      case "virtual_not_allowed": {
        const rule = established.rule
        return NextResponse.json(
          {
            error: `${rule?.stateName ?? "That state"} doesn’t allow a new veterinarian-client-patient relationship (VCPR) to be established by video/phone${rule?.notes ? ` — ${rule.notes}` : ""}. A virtual VCPR can’t be recorded for that state; establish it in person.`,
            code: "VCPR_NOT_ALLOWED_IN_STATE",
            rule,
          },
          { status: 422 },
        )
      }
      default:
        return NextResponse.json(
          { error: "That consult isn't on your roster." },
          { status: 404 },
        )
    }
  }
  return NextResponse.json({
    vcpr: established.vcpr,
    alreadyEstablished: established.alreadyEstablished,
  })
}

export async function GET() {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const vcprs = await listVetVcprs(client, vet)
    return { kind: "ok" as const, vcprs }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  return NextResponse.json({ vcprs: result.vcprs })
}
