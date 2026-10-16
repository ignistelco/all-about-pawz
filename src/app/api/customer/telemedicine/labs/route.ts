import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import {
  CareStoreMissingError,
  listLabsForOwner,
} from "@/lib/telemedicine/care-stores"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §4.2 — the owner's view of their pets' lab results
// (clinical.lab_results, migration 20261083). Read-only for owners:
// results are entered by the care team; the owner sees status,
// summary, and structured values for their own pets only.

export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  if (!identity.crmCustomerId) {
    return NextResponse.json({ labs: [] })
  }
  try {
    const labs = await withPg((client) =>
      listLabsForOwner(client, identity.crmCustomerId!),
    )
    if (!labs) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    return NextResponse.json({ labs })
  } catch (err) {
    if (err instanceof CareStoreMissingError) {
      return NextResponse.json(
        {
          error:
            "Lab results aren't available yet — the lab store hasn't been set up. Please check back soon.",
          code: "STORE_NOT_PROVISIONED",
        },
        { status: 503 },
      )
    }
    throw err
  }
}
