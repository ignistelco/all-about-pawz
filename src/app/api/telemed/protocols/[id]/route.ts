import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"
import { getProtocol } from "@/lib/telemedicine/protocols"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §9.4 — one protocol document, full text. Care-team
// gated like the list; an inactive or unknown entry is a 404.

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Protocol not found." }, { status: 404 })
  }
  try {
    const result = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, user.authUserId)
      if (!vet) return { kind: "not_a_vet" as const }
      const protocol = await getProtocol(client, id)
      return { kind: "ok" as const, protocol }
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
    if (!result.protocol) {
      return NextResponse.json({ error: "Protocol not found." }, { status: 404 })
    }
    return NextResponse.json({ protocol: result.protocol })
  } catch {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
