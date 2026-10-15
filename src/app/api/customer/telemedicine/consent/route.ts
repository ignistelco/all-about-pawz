import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { listClientConsentLog } from "@/lib/telemedicine/consent"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/consent — Telemedicine §10.3: the
// client's own consent log. Every consult they consented to (the
// booking flow stamps consent_telemedicine + consent_at on the
// session record), the recording-consent state, and the VCPR record
// the consent rode on — the "(includes VCPR log)" half of the leaf.
// Before this route the consent record had NO reader anywhere: the
// client gave consent at booking and could never see it again.
export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const entries = await withPg((client) => listClientConsentLog(client, identity))
  return NextResponse.json({ entries: entries ?? [] })
}
