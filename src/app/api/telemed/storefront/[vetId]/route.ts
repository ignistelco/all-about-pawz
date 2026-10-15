import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  getPublicVetPresentation,
  rxSessionUser,
} from "@/lib/telemedicine/sell-list"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §14.1 — the PUBLIC vet profile / storefront read: a
// vet's presentation (name, bio, photo, specialties) plus their
// upcoming bookable availability windows (§14.3). The credentialing
// gate is the read itself: only a vet whose credential is VERIFIED
// and whose roster status is active presents at all — anyone else is
// a 404 here, indistinguishable from a vet who doesn't exist. Any
// signed-in account may read a storefront (the portal's session
// posture); the data face is the presentation fields only — no
// credentialing, payment or contact details ever ride it.

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ vetId: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { vetId } = await params
  if (!UUID_RE.test(vetId)) {
    return NextResponse.json(
      { error: "That veterinarian wasn't found." },
      { status: 404 },
    )
  }
  const presentation = await withPg((client) =>
    getPublicVetPresentation(client, vetId),
  )
  if (!presentation) {
    return NextResponse.json(
      { error: "That veterinarian wasn't found." },
      { status: 404 },
    )
  }
  return NextResponse.json({ storefront: presentation })
}
