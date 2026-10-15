import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { listVetConsentLog } from "@/lib/telemedicine/consent"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/vcprs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §10.3 — the vet's consent log: the client consent
// records for consults with THIS vet (the consent the vet acts
// under — telemedicine consent + timestamp, recording consent, and
// the VCPR record the consent rode on). The same records the client
// reads at /api/customer/telemedicine/consent; the data graph's
// "Owner consent records → M5, M11" both-read surface. Identity: the
// pawz-auth session's auth user id → veterinarians.user_id.

async function vetOrResponse() {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  return { user }
}

export async function GET() {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const entries = await listVetConsentLog(client, vet)
    return { kind: "ok" as const, entries }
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
  return NextResponse.json({ entries: result.entries })
}
