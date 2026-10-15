import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  removeShift,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.3 — remove one of the vet's own declared availability
// windows. A window carrying a booked consult is refused (409): the
// consult stands (§2's domain), the window is its record. Identity: the
// pawz-auth session's auth user id → veterinarians.user_id (the roster
// record); a window that isn't the caller's reads as not found.

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json(
      { error: "That availability window isn't valid." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const removed = await removeShift(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      id,
    )
    return { kind: "done" as const, removed }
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
  if (!result.removed.ok) {
    if (result.removed.error === "booked") {
      return NextResponse.json(
        {
          error:
            "That window has a consult booked on it — it stands as the consult's record and can't be removed here.",
        },
        { status: 409 },
      )
    }
    return NextResponse.json(
      { error: "That availability window wasn't found." },
      { status: 404 },
    )
  }
  return NextResponse.json({ removed: true })
}
