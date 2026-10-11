import { NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { hasFreeShipping } from "@/lib/shipping-club"

export const dynamic = "force-dynamic"

export async function GET() {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null }))
  const member = user?.email ? await hasFreeShipping(user.email).catch(() => false) : false
  return NextResponse.json({ signedIn: Boolean(user?.email), member }, { headers: { "Cache-Control": "private, no-store" } })
}
