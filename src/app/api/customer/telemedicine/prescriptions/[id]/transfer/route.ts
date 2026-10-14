import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { requestRxRouting } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/customer/telemedicine/prescriptions/[id]/transfer — §19.5 Rx
// transfer request. The request is recorded on the prescription's own
// pharmacy routing fields (pharmacy_status = 'transfer_requested',
// pharmacy_partner = the pharmacy the customer names) — prescriptions is
// the designed Rx store and has no separate request table. Ownership is
// enforced in SQL through the consult-session join: a customer can only
// ever touch an Rx written under THEIR consults.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* a target pharmacy name is required below either way */
  }
  const target = String(body?.targetPharmacy || "").trim()
  if (target.length < 2) {
    return NextResponse.json(
      { error: "Name the pharmacy you want this prescription transferred to." },
      { status: 400 },
    )
  }
  const updated = await withPg((client) =>
    requestRxRouting(client, identity, id, "transfer_requested", target.slice(0, 200)),
  )
  if (!updated) {
    return NextResponse.json(
      { error: "That prescription isn’t on your account." },
      { status: 404 },
    )
  }
  return NextResponse.json({ prescription: updated })
}
