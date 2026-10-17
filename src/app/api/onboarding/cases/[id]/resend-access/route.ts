import { NextRequest, NextResponse } from "next/server"
import {
  EngineUnavailable,
  authorizeCase,
  issueOtp,
  rotateApplicantToken,
  sendResumeEmail,
} from "../../../_lib"

// POST /api/onboarding/cases/[id]/resend-access — re-send the applicant's
// access emails (resume link + a fresh email verification code). Used when
// the creation-time send failed or the email never arrived. Authorized by
// the case's current applicant token (or the applicant's session): the
// token ROTATES, so the previously emailed link stops working and exactly
// one live link exists; the new token is returned to the authorized caller
// so their open tab keeps working. Delivery results are reported plainly.
export const dynamic = "force-dynamic"

const lastSentAt = new Map<string, number>()
const COOLDOWN_MS = 30_000

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  try {
    const auth = await authorizeCase(req, id)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    const { kase } = auth
    if (!kase.email) return NextResponse.json({ error: "This application has no email address on file." }, { status: 400 })

    const now = Date.now()
    const last = lastSentAt.get(id) ?? 0
    if (now - last < COOLDOWN_MS) {
      return NextResponse.json(
        { error: "We just sent a fresh link and code — please give it a moment to arrive, then try again." },
        { status: 429 },
      )
    }

    const rotated = await rotateApplicantToken(id)
    if (!rotated) {
      return NextResponse.json({ error: "We couldn't refresh your access link just now. Please try again in a moment." }, { status: 500 })
    }
    lastSentAt.set(id, now)

    const resume = await sendResumeEmail(id, kase.email, rotated.token).catch(() => ({ sent: false }))
    let otpSent = false
    try {
      otpSent = (await issueOtp(id, "email", kase.email)).sent
    } catch { otpSent = false }

    return NextResponse.json({
      ok: true,
      applicantToken: rotated.token,
      applicantTokenExpiresAt: rotated.expiresAt,
      emailDelivery: { resumeSent: resume.sent, otpSent },
    })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases/[id]/resend-access POST]", e)
    return NextResponse.json({ error: "Could not resend your access email right now. Please try again later." }, { status: 500 })
  }
}
