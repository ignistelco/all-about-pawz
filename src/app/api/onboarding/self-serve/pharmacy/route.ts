import { NextRequest, NextResponse } from "next/server"
import { sessionUserFromRequest } from "../../_lib"
import { getOnboardingCase } from "@/lib/onboarding/self-serve-seller"
import {
  completeSelfServePharmacy,
  getSelfServePharmacyProfileByUser,
  type SelfServePharmacyInput,
} from "@/lib/onboarding/self-serve-pharmacy"

// /api/onboarding/self-serve/pharmacy — the self-serve pharmacy
// door's API (owner ruling 2026-10-23: one engine, four doors;
// DONE = IN). The typed door (/onboarding?type=pharmacy) creates the
// case bound to the signed-in person; this route serves the
// self-serve flow on that case:
//
//   GET  ?caseId=…        flow state: the case and the submitted
//                         profile if completion already ran.
//   POST { caseId, … }    completion — provisions the pharmacy with
//                         NO admin action and NO review state
//                         (profile, portal write set, identity
//                         grant, desk ticket).
//
// Ownership is enforced here, never trusted from the client: the
// case's user_id must equal the session's user.

export const dynamic = "force-dynamic"

async function ownCase(req: NextRequest, caseId: string) {
  const session = sessionUserFromRequest(req)
  if (!session) return { error: "Sign in first — your application starts once you're signed in.", status: 401 as const }
  if (!caseId) return { error: "Missing case", status: 400 as const }
  const kase = await getOnboardingCase(caseId)
  if (!kase) return { error: "Application not found", status: 404 as const }
  if (String(kase.user_id) !== session.id) {
    return { error: "This application belongs to a different account.", status: 403 as const }
  }
  if (String(kase.type) !== "pharmacy") {
    return { error: "This application isn't a pharmacy application.", status: 400 as const }
  }
  return { session, kase }
}

export async function GET(req: NextRequest) {
  const caseId = req.nextUrl.searchParams.get("caseId") || ""
  const gate = await ownCase(req, caseId)
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status })
  const { session, kase } = gate

  const profile = await getSelfServePharmacyProfileByUser(session.id)
  const mine = profile && String(profile.case_id || "") === caseId ? profile : null
  return NextResponse.json({
    ok: true,
    case: { id: kase.id, type: kase.type, email: session.email, name: session.name },
    completed: mine
      ? {
          pharmacyName: mine.pharmacy_name,
          licenseState: mine.license_state,
          shipToStates: mine.ship_to_states,
          ticketRef: mine.completion_ticket_ref,
        }
      : null,
  })
}

function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.trim().slice(0, max) : ""
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  const caseId = str(b.caseId, 60)
  const gate = await ownCase(req, caseId)
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status })
  const { session } = gate

  const pharmacyName = str(b.pharmacyName, 160)
  if (!pharmacyName) return NextResponse.json({ error: "Enter the pharmacy's name." }, { status: 400 })
  const licenseState = str(b.licenseState, 2).toUpperCase()
  const licenseNumber = str(b.licenseNumber, 60)
  const licenseExpiresAt = str(b.licenseExpiresAt, 10)
  if (!licenseState || !licenseNumber || !licenseExpiresAt) {
    return NextResponse.json(
      { error: "Add the pharmacy's license state, license number, and expiration — those are the records for your file." },
      { status: 400 },
    )
  }

  const input: SelfServePharmacyInput = {
    pharmacyName,
    contactName: str(b.contactName, 160) || null,
    phone: str(b.phone, 40) || null,
    website: str(b.website, 200) || null,
    licenseNumber,
    licenseState,
    licenseExpiresAt,
    shipToStates: (Array.isArray(b.shipToStates) ? b.shipToStates : []).map((s: unknown) => str(s, 2).toUpperCase()),
  }

  try {
    const result = await completeSelfServePharmacy({
      caseId,
      userId: session.id,
      email: session.email,
      input,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    console.error("[self-serve/pharmacy POST]", e)
    return NextResponse.json(
      { error: "We couldn't finish your setup. Your answers are saved on this application — try again in a moment." },
      { status: 500 },
    )
  }
}
