import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { requireModuleApi } from "@/lib/admin/modules"
import { CareStoreMissingError } from "@/lib/telemedicine/care-stores"
import {
  createInsurancePartner,
  listInsurancePartners,
} from "@/lib/telemedicine/insurance-partners"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §7.2 — the insurance-partner register
// (clinical.insurance_partners, migration 20261085). Admin-maintained
// reference data for the claims desk; the care team reads the active
// list through /api/telemed/insurance-partners.

function notProvisioned() {
  return NextResponse.json(
    {
      error:
        "The insurance partners store hasn't been set up yet (migration 20261085).",
      code: "STORE_NOT_PROVISIONED",
    },
    { status: 503 },
  )
}

export async function GET() {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  try {
    const partners = await withPg((client) => listInsurancePartners(client))
    if (!partners) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json({ partners })
  } catch (err) {
    if (err instanceof CareStoreMissingError) return notProvisioned()
    throw err
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  if (!name) {
    return NextResponse.json({ error: "Partner name is required." }, { status: 400 })
  }
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)
  try {
    const partner = await withPg((client) =>
      createInsurancePartner(client, {
        name,
        contactName: str(body?.contactName),
        contactEmail: str(body?.contactEmail),
        contactPhone: str(body?.contactPhone),
        website: str(body?.website),
        claimsPortalUrl: str(body?.claimsPortalUrl),
        notes: str(body?.notes),
      }),
    )
    if (!partner) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json({ partner }, { status: 201 })
  } catch (err) {
    if (err instanceof CareStoreMissingError) return notProvisioned()
    throw err
  }
}
