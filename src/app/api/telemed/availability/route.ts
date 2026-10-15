import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  declareShift,
  listOwnShifts,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.3 — Availability & scheduling: the vet's own bookable
// windows (vet_shifts — this store's first writer and reader). POST
// declares a window; GET lists the vet's declared windows with each
// one's derived bookable state. Declared windows only PRESENT — as
// bookable, on the §14.1 storefront — once the vet's credential is
// VERIFIED and their roster status is active. Identity: the pawz-auth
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

const NOT_A_VET = NextResponse.json(
  { error: "This account is not a telemedicine veterinarian." },
  { status: 403 },
)

const MAX_WINDOW_MS = 24 * 60 * 60 * 1000

export async function POST(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const stateCode = body?.stateCode
    ? String(body.stateCode).trim().toUpperCase()
    : ""
  if (!/^[A-Z]{2}$/.test(stateCode)) {
    return NextResponse.json(
      { error: "Say which state this availability covers (two letters)." },
      { status: 400 },
    )
  }
  const start = new Date(String(body?.startTime ?? ""))
  const end = new Date(String(body?.endTime ?? ""))
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return NextResponse.json(
      { error: "Say when the window starts and ends." },
      { status: 400 },
    )
  }
  if (end.getTime() <= start.getTime()) {
    return NextResponse.json(
      { error: "A window must end after it starts." },
      { status: 400 },
    )
  }
  if (start.getTime() <= Date.now()) {
    return NextResponse.json(
      { error: "A window that has already begun can't be offered." },
      { status: 400 },
    )
  }
  if (end.getTime() - start.getTime() > MAX_WINDOW_MS) {
    return NextResponse.json(
      { error: "Declare windows of at most 24 hours." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const declared = await declareShift(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      { stateCode, startTime: start, endTime: end },
    )
    return { kind: "done" as const, declared }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") return NOT_A_VET
  if (!result.declared.ok) {
    return result.declared.error === "invalid_window"
      ? NextResponse.json(
          { error: "A window must end after it starts." },
          { status: 400 },
        )
      : NextResponse.json(
          { error: "That window couldn't be declared." },
          { status: 500 },
        )
  }
  return NextResponse.json({ shift: result.declared.shift }, { status: 201 })
}

export async function GET() {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const shifts = await listOwnShifts(client, vet)
    return { kind: "ok" as const, shifts }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") return NOT_A_VET
  return NextResponse.json({ shifts: result.shifts })
}
