import { NextRequest, NextResponse } from "next/server"
import { emailOk, partnerAppRateLimited, str } from "@/lib/partner-applications"
import {
  EngineUnavailable,
  createdId,
  engineHas,
  gatesForType,
  getCase,
  issueOtp,
  newApplicantToken,
  questionsForType,
  sendResumeEmail,
  storeAnswer,
  storeApplicantToken,
} from "../_lib"

// POST /api/onboarding/cases — public case creation (rate-limited like the
// partner-application intakes). Body { type (a U1 value), email }.
// Creates the case in DRAFT, classifies it (G0 → CLASSIFIED), issues the
// applicant access token (SHA-256 hash stored on the case — the plaintext
// is returned exactly once, here), records the classification answer the
// start page collected, and SENDS the two emails the start page promises:
// the resume link (this token) and the email verification code. Delivery
// results ride in the response — a failed send is surfaced to the
// applicant with a resend, never silently swallowed.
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
  const email = str(b.email, 200)
  if (!U1_TYPES.has(type)) {
    return NextResponse.json(
      { error: "type must be one of: individual_seller, business_seller, groomer, pharmacy, veterinarian, manufacturer, franchise." },
      { status: 400 },
    )
  }
  if (!email || !emailOk(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })

  try {
    if (!engineHas("createOnboardingCase")) throw new EngineUnavailable("missing lib function createOnboardingCase")
    const { createOnboardingCase, classifyCase, transitionCase } = await import("@/lib/onboarding").then((m) => m as any)

    // Token first: its hash rides in the creation metadata so the credential
    // exists even before the 20261137 columns are applied; the dedicated
    // columns are written right after as the primary store.
    const issued = newApplicantToken()
    const created = await createOnboardingCase({
      type,
      email,
      metadata: { applicantTokenHash: issued.hash, applicantTokenExpiresAt: issued.expiresAt, source: "applicant_api" },
    })
    const caseId = createdId(created)
    if (!caseId) throw new Error("engine returned no case id")

    if (typeof classifyCase === "function") await classifyCase(caseId, type)
    else if (typeof transitionCase === "function") await transitionCase(caseId, "CLASSIFIED", { actor: "applicant_api", reason: "G0 classify" })

    const tokenStored = await storeApplicantToken(caseId, issued.hash, issued.expiresAt).catch(() => false)
    const found = await getCase(caseId).catch(() => null)
    // The start page IS the classification question's UI: the type the
    // applicant picked is its answer, recorded on the case like any other.
    if (found) await storeAnswer(caseId, found.gates, "G0", "U1", type).catch(() => {})
    const questions = questionsForType(type)
    const gates = gatesForType(type)

    // The promised emails — resume link + verification code — really go
    // out now, through the house sender. Results are reported, not hidden.
    const resume = await sendResumeEmail(caseId, email, issued.token).catch(() => ({ sent: false }))
    let otpSent = false
    try {
      otpSent = (await issueOtp(caseId, "email", email)).sent
    } catch { otpSent = false }

    return NextResponse.json({
      ok: true,
      id: caseId,
      type,
      state: found?.kase.state ?? "CLASSIFIED",
      applicantToken: issued.token,
      applicantTokenExpiresAt: issued.expiresAt,
      tokenStored,
      emailDelivery: { resumeSent: resume.sent, otpSent },
      gates,
      gateMap: questions.reduce<Record<string, string[]>>((acc, q) => {
        ;(acc[q.gate] ??= []).push(q.id)
        return acc
      }, {}),
      questions: questions.map((q) => ({
        id: q.id,
        gate: q.gate,
        type: q.type,
        label: q.label,
        required: q.required,
        options: q.options,
        vendor: q.vendor,
        conditionalOn: q.conditionalOn,
      })),
    })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases POST]", e)
    return NextResponse.json({ error: "Could not start your application right now. Please try again later." }, { status: 500 })
  }
}
