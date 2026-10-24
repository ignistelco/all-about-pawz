import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  deleteListing,
  resolveTelemedVet,
  rxSessionUser,
  updateListing,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.2 — one of the vet's own service listings:
// PATCH edits it (including the active flag that controls whether
// it presents on the storefront), DELETE removes it. Scoped to the
// signed-in vet's own rows in SQL — another vet's listing is a 404.

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const NOT_A_VET = NextResponse.json(
  { error: "This account is not a telemedicine veterinarian." },
  { status: 403 },
)

const NOT_FOUND = NextResponse.json(
  { error: "That listing wasn't found." },
  { status: 404 },
)

const SERVER_ERROR = NextResponse.json(
  { error: "Something went wrong. Please try again." },
  { status: 500 },
)

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ listingId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { listingId } = await params
  if (!UUID_RE.test(listingId)) return NOT_FOUND
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  }
  const patch: Record<string, unknown> = {}
  if (typeof body.name === "string") patch.name = body.name.trim().slice(0, 120)
  if (body.description !== undefined) {
    patch.description =
      typeof body.description === "string" && body.description.trim()
        ? body.description.trim().slice(0, 1000)
        : null
  }
  if (body.durationMinutes !== undefined) {
    const d = Number(body.durationMinutes)
    if (!Number.isInteger(d) || d < 5 || d > 480) {
      return NextResponse.json(
        { error: "Give the consult's duration in minutes (5–480)." },
        { status: 400 },
      )
    }
    patch.durationMinutes = d
  }
  if (body.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder))) {
    patch.sortOrder = Number(body.sortOrder)
  }
  if (typeof body.isActive === "boolean") patch.isActive = body.isActive
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  }
  if (patch.name !== undefined && patch.name === "") {
    return NextResponse.json(
      { error: "Name the consult type (for example, “Video consult”)." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const updated = await updateListing(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      listingId,
      patch as any,
    )
    return { kind: "done" as const, updated }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") return NOT_A_VET
  if (!result.updated.ok) {
    return result.updated.error === "duplicate"
      ? NextResponse.json(
          { error: "You already offer a consult type with that name." },
          { status: 409 },
        )
      : NOT_FOUND
  }
  return NextResponse.json({ listing: result.updated.listing })
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ listingId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { listingId } = await params
  if (!UUID_RE.test(listingId)) return NOT_FOUND
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const removed = await deleteListing(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      listingId,
    )
    return { kind: "done" as const, removed }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") return NOT_A_VET
  if (!result.removed.ok) return NOT_FOUND
  return NextResponse.json({ ok: true })
}
