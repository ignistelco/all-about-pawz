import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  createListing,
  listOwnListings,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.2 — Service listings: the vet's own consult types
// with their durations (clinical.vet_service_listings). GET lists the
// vet's listings; POST adds one. Active listings present on the
// §14.1 public storefront. Identity: the pawz-auth session's auth
// user id → veterinarians.user_id (the roster record), the same
// resolution as §14.3 availability.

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
    const listings = await listOwnListings(client, vet)
    return { kind: "ok" as const, listings }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") return NOT_A_VET
  return NextResponse.json({ listings: result.listings })
}

function parseListingBody(body: any) {
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : ""
  const durationMinutes = Number(body?.durationMinutes)
  const description =
    typeof body?.description === "string" && body.description.trim()
      ? body.description.trim().slice(0, 1000)
      : null
  const sortOrder = Number.isFinite(Number(body?.sortOrder)) ? Number(body?.sortOrder) : 0
  return { name, durationMinutes, description, sortOrder }
}

export async function POST(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const body = await req.json().catch(() => null)
  const input = parseListingBody(body)
  if (!input.name) {
    return NextResponse.json(
      { error: "Name the consult type (for example, “Video consult”)." },
      { status: 400 },
    )
  }
  if (
    !Number.isInteger(input.durationMinutes) ||
    input.durationMinutes < 5 ||
    input.durationMinutes > 480
  ) {
    return NextResponse.json(
      { error: "Give the consult's duration in minutes (5–480)." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const created = await createListing(client, vet, user?.authUserId ?? null, req, input)
    return { kind: "done" as const, created }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") return NOT_A_VET
  if (!result.created.ok) {
    return NextResponse.json(
      { error: "You already offer a consult type with that name." },
      { status: 409 },
    )
  }
  return NextResponse.json({ listing: result.created.listing }, { status: 201 })
}
