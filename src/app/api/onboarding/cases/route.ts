import { NextRequest, NextResponse } from "next/server"
import { partnerAppRateLimited, str } from "@/lib/partner-applications"
import {
  EngineUnavailable,
  createdId,
  engineHas,
  findOpenCaseForUser,
  getCase,
  linkAndMaybeVerifyAccount,
  markEmailVerifiedFromSession,
  sendApplicationResumeEmail,
  sessionUserFromRequest,
  storeAnswer,
} from "../_lib"

// POST /api/onboarding/cases — the auth-first door's case endpoint.
//
// Identity comes FIRST (the owner's Booking rule): the caller must hold
// the pawz-auth session — the one customer sign-in (Google or the emailed
// sign-in link). There is no anonymous start: without a session this
// answers 401 and nothing is created. The body carries ONLY { type } —
// the classification the applicant already made by arriving from their
// category's page. The case is born bound to the signed-in person
// (user_id + account email from the session, never from the request),
// classified from arrival (G0 is a recorded fact, not a question), with
// the account email recorded as the contact answer and verified by the
// authentication itself. A person with an in-flight application for the
// same path resumes THAT case instead of starting a duplicate. One
// email goes out: the resume link (which lands on the same sign-in and
// then inside the application).
export const dynamic = "force-dynamic"

const U1_TYPES = new Set([
  "individual_seller",
  "business_seller",
  "groomer",
  "pharmacy",
  "veterinarian",
  "manufacturer",
  "franchise",
])

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  }
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  const type = str(b.type, 60)
  if (!U1_TYPES.has(type)) {
    return NextResponse.json({ error: "That application isn't available." }, { status: 400 })
  }

  // The door: no session, no application. The sign-in screen is the only
  // thing an unauthenticated visitor can reach.
  const session = sessionUserFromRequest(req)
  if (!session) {
    return NextResponse.json(
      { error: "Sign in first — your application starts once you're signed in." },
      { status: 401 },
    )
  }

  try {
    if (!engineHas("createOnboardingCase")) throw new EngineUnavailable("missing lib function createOnboardingCase")
    const { createOnboardingCase, classifyCase, transitionCase } = await import("@/lib/onboarding").then((m) => m as any)

    // Find-or-resume: an in-flight application for this path is the
    // person's application — return it, never duplicate it.
    const open = await findOpenCaseForUser(session.id, type)
    if (open) {
      return NextResponse.json({ ok: true, id: open.id, type, state: open.state, resumed: true })
    }

    const created = await createOnboardingCase({
      type,
      email: session.email,
      userId: session.id,
      metadata: { source: "applicant_door" },
    })
    const caseId = createdId(created)
    if (!caseId) throw new Error("engine returned no case id")

    // G0 — classification is recorded from arrival (the category page was
    // the choice), and the classification answer is stored like any other.
    if (typeof classifyCase === "function") await classifyCase(caseId, type)
    else if (typeof transitionCase === "function") await transitionCase(caseId, "CLASSIFIED", { actor: "applicant_door", reason: "G0 classify from arrival" })

    // The question-flow machine starts with the case: START ─[select_type]→
    // TYPE_SET (fsm.ts). Best-effort like every door side-effect — the
    // machine position is backend bookkeeping, never a door failure.
    const { initializeFsm } = await import("@/lib/onboarding/fsm").catch(() => ({ initializeFsm: null }))
    if (initializeFsm) await initializeFsm(caseId, { actor: "system:applicant_door" }).catch(() => {})

    const found = await getCase(caseId).catch(() => null)
    if (found) {
      await storeAnswer(caseId, found.gates, "G0", "U1", type).catch(() => {})
      // G2's contact answer IS the authenticated account's email, and the
      // sign-in itself is the verification of that address.
      await storeAnswer(caseId, found.gates, "G2", "U5", session.email).catch(() => {})
      // The session also establishes the person's legal name — recorded
      // at birth like the email, so it is never a step for a bound case.
      if (session.name) await storeAnswer(caseId, found.gates, "G3", "U2", session.name).catch(() => {})
      await markEmailVerifiedFromSession(caseId).catch(() => {})
      const fresh = await getCase(caseId).catch(() => null)
      if (fresh) {
        await linkAndMaybeVerifyAccount(caseId, fresh.kase, fresh.gates, session.id).catch(() => {})
      }
    }

    // The one email the door sends: the resume link.
    const resume = await sendApplicationResumeEmail(caseId, session.email).catch(() => ({ sent: false }))

    // Leashed software signups also get the welcome + getting-started
    // email (owner directive 2026-10-21). Only on creation — a resumed
    // case returns above and never re-welcomes.
    let welcomeSent: boolean | undefined
    if (type === "franchise") {
      const { sendLeashedWelcomeEmail } = await import("@/app/api/onboarding/_lib")
      const w = await sendLeashedWelcomeEmail(caseId, session.email).catch(() => ({ sent: false }))
      welcomeSent = w.sent
    }

    const after = await getCase(caseId).catch(() => null)
    return NextResponse.json({
      ok: true,
      id: caseId,
      type,
      state: after?.kase.state ?? "CLASSIFIED",
      resumed: false,
      emailDelivery: { resumeSent: resume.sent, ...(welcomeSent !== undefined ? { welcomeSent } : {}) },
    })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases POST]", e)
    return NextResponse.json({ error: "Could not start your application right now. Please try again later." }, { status: 500 })
  }
}
