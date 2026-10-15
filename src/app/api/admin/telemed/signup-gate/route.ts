import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { readSignupGateDesk } from "@/lib/telemedicine/signup-gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ===========================================================================
// GET /api/admin/telemed/signup-gate — THE VCPR GATE AT SIGN-UP
// (Sunny's ruling, 2026-10-14): the desk read for the populations the
// intake gate produces. The credentialing queue holds telemedicine
// applications that were NOT converted; converted applicants are read
// distinctly as referral partners + the telemedicine waitlist — a
// converted application never appears as a pending telemedicine
// credential. ?state=XX narrows the waitlist to one state (the
// re-check seam for the day a state's rule changes; no automatic
// promotion exists — see signup-gate.ts). Admin-gated; read-only.
// ===========================================================================

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const waitlistState = req.nextUrl.searchParams.get("state") || undefined
  const out = await withPg((client) =>
    readSignupGateDesk(client, tenant, waitlistState),
  ).catch(() => null)
  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  return NextResponse.json(out)
}
