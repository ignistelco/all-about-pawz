import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"
import {
  CareStoreMissingError,
  enterLabResult,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §4.2 — result entry for one lab order: the vet records
// the summary (and structured values when the lab reports them),
// moving the order pending → resulted (→ reviewed when the vet marks
// it reviewed in the same act).

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const resultSummary =
    typeof body?.resultSummary === "string" ? body.resultSummary.trim() : ""
  if (!resultSummary) {
    return NextResponse.json(
      { error: "A result summary is required." },
      { status: 400 },
    )
  }
  const results =
    body?.results && typeof body.results === "object" && !Array.isArray(body.results)
      ? (body.results as Record<string, unknown>)
      : undefined
  try {
    const outcome = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, user.authUserId)
      if (!vet) return { kind: "not_a_vet" as const }
      const lab = await enterLabResult(client, id, {
        resultSummary,
        results,
        markReviewed: body?.markReviewed === true,
      })
      return { kind: "ok" as const, lab }
    })
    if (!outcome) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (outcome.kind === "not_a_vet") {
      return NextResponse.json(
        { error: "This account is not a telemedicine veterinarian." },
        { status: 403 },
      )
    }
    if (!outcome.lab) {
      return NextResponse.json({ error: "Lab order not found." }, { status: 404 })
    }
    return NextResponse.json({ lab: outcome.lab })
  } catch (err) {
    if (err instanceof CareStoreMissingError) {
      return NextResponse.json(
        {
          error: "Lab results aren't available yet — the lab store hasn't been set up.",
          code: "STORE_NOT_PROVISIONED",
        },
        { status: 503 },
      )
    }
    throw err
  }
}
