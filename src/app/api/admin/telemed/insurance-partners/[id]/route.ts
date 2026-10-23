import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { requireModuleApi } from "@/lib/admin/modules"
import { updateInsurancePartner } from "@/lib/telemedicine/insurance-partners"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §7.2 — edit one insurance partner (fields + status).

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const { id } = await params
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 })
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() || null : undefined)
  const patch: Parameters<typeof updateInsurancePartner>[2] = {}
  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim()
  if ("contactName" in body) patch.contactName = str(body.contactName) ?? null
  if ("contactEmail" in body) patch.contactEmail = str(body.contactEmail) ?? null
  if ("contactPhone" in body) patch.contactPhone = str(body.contactPhone) ?? null
  if ("website" in body) patch.website = str(body.website) ?? null
  if ("claimsPortalUrl" in body) patch.claimsPortalUrl = str(body.claimsPortalUrl) ?? null
  if ("notes" in body) patch.notes = str(body.notes) ?? null
  if (body.status === "active" || body.status === "inactive") patch.status = body.status

  try {
    const partner = await withPg((client) => updateInsurancePartner(client, id, patch))
    if (partner === undefined) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    if (!partner) {
      return NextResponse.json({ error: "Partner not found." }, { status: 404 })
    }
    return NextResponse.json({ partner })
  } catch {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
}
