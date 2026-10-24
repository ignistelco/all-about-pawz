import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  createPackage,
  listOwnPackages,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.4 — Pricing, packages & follow-up plans: the vet's
// own authored offers (clinical.vet_care_packages). The consult fee
// itself is admin-set (telemedicine/pricing.ts) and is NOT editable
// here — a package is an offer presented beside it on the §14.1
// storefront. GET lists the vet's packages; POST adds one.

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

const SERVER_ERROR = NextResponse.json(
  { error: "Something went wrong. Please try again." },
  { status: 500 },
)

export async function GET() {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const packages = await listOwnPackages(client, vet)
    return { kind: "ok" as const, packages }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") return NOT_A_VET
  return NextResponse.json({ packages: result.packages })
}

const str = (v: unknown, cap: number) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, cap) : null

export async function POST(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const body = await req.json().catch(() => null)
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : ""
  if (!name) {
    return NextResponse.json(
      { error: "Name the package (for example, “Recovery follow-up plan”)." },
      { status: 400 },
    )
  }
  const priceCents = Number(body?.priceCents)
  if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 100_000_00) {
    return NextResponse.json(
      { error: "Give the package price (zero is allowed for an included plan)." },
      { status: 400 },
    )
  }
  const followUpCount = Number(body?.followUpCount ?? 0)
  if (!Number.isInteger(followUpCount) || followUpCount < 0 || followUpCount > 52) {
    return NextResponse.json(
      { error: "Say how many follow-up consults the plan includes (0–52)." },
      { status: 400 },
    )
  }
  const validityRaw = body?.validityDays
  const validityDays =
    validityRaw === null || validityRaw === undefined || validityRaw === ""
      ? null
      : Number(validityRaw)
  if (
    validityDays !== null &&
    (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 730)
  ) {
    return NextResponse.json(
      { error: "Give the plan's validity in days (1–730), or leave it open." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const created = await createPackage(client, vet, user?.authUserId ?? null, req, {
      name,
      description: str(body?.description, 1000),
      includes: str(body?.includes, 1000),
      priceCents,
      followUpCount,
      validityDays,
    })
    return { kind: "done" as const, created }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") return NOT_A_VET
  if (!result.created.ok) {
    return NextResponse.json(
      { error: "You already offer a package with that name." },
      { status: 409 },
    )
  }
  return NextResponse.json({ package: result.created.pkg }, { status: 201 })
}
