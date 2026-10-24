import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  deletePackage,
  resolveTelemedVet,
  rxSessionUser,
  updatePackage,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.4 — one of the vet's own care packages: PATCH
// edits it (including the active flag that controls whether it
// presents on the storefront), DELETE removes it. Scoped to the
// signed-in vet's own rows in SQL — another vet's package is a 404.

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const NOT_A_VET = NextResponse.json(
  { error: "This account is not a telemedicine veterinarian." },
  { status: 403 },
)

const NOT_FOUND = NextResponse.json(
  { error: "That package wasn't found." },
  { status: 404 },
)

const SERVER_ERROR = NextResponse.json(
  { error: "Something went wrong. Please try again." },
  { status: 500 },
)

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ packageId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { packageId } = await params
  if (!UUID_RE.test(packageId)) return NOT_FOUND
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  }
  const patch: Record<string, unknown> = {}
  if (typeof body.name === "string") {
    const name = body.name.trim().slice(0, 120)
    if (!name) {
      return NextResponse.json({ error: "Name the package." }, { status: 400 })
    }
    patch.name = name
  }
  const nullableStr = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, 1000) : null
  if (body.description !== undefined) patch.description = nullableStr(body.description)
  if (body.includes !== undefined) patch.includes = nullableStr(body.includes)
  if (body.priceCents !== undefined) {
    const p = Number(body.priceCents)
    if (!Number.isInteger(p) || p < 0 || p > 100_000_00) {
      return NextResponse.json(
        { error: "Give the package price (zero is allowed for an included plan)." },
        { status: 400 },
      )
    }
    patch.priceCents = p
  }
  if (body.followUpCount !== undefined) {
    const f = Number(body.followUpCount)
    if (!Number.isInteger(f) || f < 0 || f > 52) {
      return NextResponse.json(
        { error: "Say how many follow-up consults the plan includes (0–52)." },
        { status: 400 },
      )
    }
    patch.followUpCount = f
  }
  if (body.validityDays !== undefined) {
    if (body.validityDays === null || body.validityDays === "") {
      patch.validityDays = null
    } else {
      const v = Number(body.validityDays)
      if (!Number.isInteger(v) || v < 1 || v > 730) {
        return NextResponse.json(
          { error: "Give the plan's validity in days (1–730), or leave it open." },
          { status: 400 },
        )
      }
      patch.validityDays = v
    }
  }
  if (typeof body.isActive === "boolean") patch.isActive = body.isActive
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const updated = await updatePackage(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      packageId,
      patch as any,
    )
    return { kind: "done" as const, updated }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") return NOT_A_VET
  if (!result.updated.ok) {
    return result.updated.error === "duplicate"
      ? NextResponse.json(
          { error: "You already offer a package with that name." },
          { status: 409 },
        )
      : NOT_FOUND
  }
  return NextResponse.json({ package: result.updated.pkg })
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ packageId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { packageId } = await params
  if (!UUID_RE.test(packageId)) return NOT_FOUND
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const removed = await deletePackage(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      packageId,
    )
    return { kind: "done" as const, removed }
  })
  if (!result) return SERVER_ERROR
  if (result.kind === "not_a_vet") return NOT_A_VET
  if (!result.removed.ok) return NOT_FOUND
  return NextResponse.json({ ok: true })
}
