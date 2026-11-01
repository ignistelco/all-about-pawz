import { NextRequest, NextResponse } from "next/server"
import { sessionUserFromRequest } from "../../_lib"
import { getOnboardingCase } from "@/lib/onboarding/self-serve-seller"
import {
  completeSelfServeGroomerLeashed,
  getSelfServeGroomerProfileByUser,
  parseGroomerInput,
} from "@/lib/onboarding/self-serve-groomer"

// /api/onboarding/self-serve/leashed — the self-serve Leashed
// software partner door's API (owner rulings 2026-10-23: groomers
// are Leashed subscribers; a paying subscriber is provisioned by
// their subscription, never reviewed; there is no franchise — the
// case type key is internal, the customer-facing label is "Leashed
// software partner"). The typed door (/onboarding?type=…) creates
// the case bound to the signed-in person; this route serves the
// self-serve flow on that case:
//
//   GET  ?caseId=…        flow state: the case and, once provisioned,
//                         the workspace slug + subscription status.
//   POST { caseId, … }    completion — provisionBusinessTenant runs
//                         (tenant, grants, marketplace face, Stripe
//                         customer + 30-day free-trial subscription)
//                         with NO admin action and NO review state.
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
  if (String(kase.type) !== "franchise") {
    return { error: "This application isn't a Leashed software application.", status: 400 as const }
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
    completed: mine && mine.leashed_tenant_id
      ? {
          businessName: mine.business_name,
          model: mine.model,
          services: mine.services,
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
  const loc = parsed.input.location
  if (!loc.line1 || !loc.city || !loc.state || !loc.postalCode) {
    return NextResponse.json(
      { error: "Add your shop's location (street, city, state, ZIP) — your workspace is set up around it." },
      { status: 400 },
    )
  }

  try {
    const result = await completeSelfServeGroomerLeashed({
      caseId,
      userId: session.id,
      email: session.email,
      input: parsed.input,
    })
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error || "We couldn't provision your workspace yet.", code: result.code },
        { status: 502 },
      )
    }
    return NextResponse.json({ ...result, ok: true })
  } catch (e) {
    console.error("[self-serve/leashed POST]", e)
    return NextResponse.json(
      { error: "We couldn't finish your setup. Your answers are saved on this application — try again in a moment." },
      { status: 500 },
    )
  }
}
