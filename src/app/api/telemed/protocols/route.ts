import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"
import { listProtocols } from "@/lib/telemedicine/protocols"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §9.4 — the clinician protocol library: browse the
// active clinical.vet_knowledge_base entries the triage engine
// grounds on. Care-team gated (a telemedicine veterinarian), like
// the labs queue — these are clinical documents, not public content.

export async function GET(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const category = req.nextUrl.searchParams.get("category")
  const q = req.nextUrl.searchParams.get("q")
  try {
    const result = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, user.authUserId)
      if (!vet) return { kind: "not_a_vet" as const }
      const out = await listProtocols(client, { category, q })
      return { kind: "ok" as const, ...out }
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
    return NextResponse.json({
      protocols: result.protocols,
      categories: result.categories,
    })
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
