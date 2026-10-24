import { NextRequest, NextResponse } from "next/server"
import { sessionUserFromRequest } from "../../_lib"
import { getOnboardingCase } from "@/lib/onboarding/self-serve-seller"
import {
  completeSelfServeGroomerLeads,
  getSelfServeGroomerProfileByUser,
  parseGroomerInput,
} from "@/lib/onboarding/self-serve-groomer"

// /api/onboarding/self-serve/groomer — the self-serve grooming
// LEADS partner door's API (owner rulings 2026-10-23: partners are
// lead purchasers or Leashed subscribers, never applicants under
// review). The typed door (/onboarding?type=groomer) creates the
// case bound to the signed-in person; this route serves the
// self-serve flow on that case:
//
//   GET  ?caseId=…        flow state: the case and the submitted
//                         packet if completion already ran.
//   POST { caseId, … }    completion — provisions the partner with
//                         NO admin action and NO review state
//                         (packet, portal write set, identity
//                         grant, desk ticket).
//
// Ownership is enforced here, never trusted from the client.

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
  if (String(kase.type) !== "groomer") {
    return { error: "This application isn't a grooming partner application.", status: 400 as const }
  }
  return { session, kase }
}

export async function GET(req: NextRequest) {
  const caseId = req.nextUrl.searchParams.get("caseId") || ""
  const gate = await ownCase(req, caseId)
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status })
  const { session, kase } = gate

  const profile = await getSelfServeGroomerProfileByUser(session.id)
  const mine = profile && String(profile.case_id || "") === caseId ? profile : null
  return NextResponse.json({
    ok: true,
    case: { id: kase.id, type: kase.type, email: session.email, name: session.name },
    completed: mine && mine.completion_ticket_ref
      ? {
          businessName: mine.business_name,
          model: mine.model,
          services: mine.services,
          serviceArea: mine.service_area,
          ticketRef: mine.completion_ticket_ref,
          tenantSlug: mine.leashed_slug,
          subscriptionStatus: mine.subscription_status,
        }
      : null,
  })
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  const caseId = typeof b.caseId === "string" ? b.caseId.trim().slice(0, 60) : ""
  const gate = await ownCase(req, caseId)
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status })
  const { session } = gate

  const parsed = parseGroomerInput(b)
  if (!parsed.input) return NextResponse.json({ error: parsed.error }, { status: 400 })

  try {
    const result = await completeSelfServeGroomerLeads({
      caseId,
      userId: session.id,
      email: session.email,
      input: parsed.input,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    console.error("[self-serve/groomer POST]", e)
    return NextResponse.json(
      { error: "We couldn't finish your setup. Your answers are saved on this application — try again in a moment." },
      { status: 500 },
    )
  }
}
