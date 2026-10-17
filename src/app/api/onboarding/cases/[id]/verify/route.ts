import { NextRequest, NextResponse } from "next/server"
import {
  EngineUnavailable,
  authorizeCase,
  checkOtp,
  linkAndMaybeVerifyAccount,
  verificationFlags,
} from "../../../_lib"

// POST /api/onboarding/cases/[id]/verify — OTP verification for G2.
// Body { channel: 'email' | 'phone', code }. Codes are 6 digits, hash-stored,
// 10-minute expiry, 5 attempts. Email success confirms the Supabase auth
// user created at U7 (if any) and moves the case to ACCOUNT_VERIFIED.
// The phone channel answers an honest pending_vendor when no SMS send ever
// happened (Twilio leg unconfigured) — a code is never "verified" blind.
export const dynamic = "force-dynamic"

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const b = await req.json().catch(() => null)
  const channel = b?.channel === "phone" ? "phone" : b?.channel === "email" ? "email" : null
  const code = typeof b?.code === "string" ? b.code.trim() : ""
  if (!channel || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "channel ('email' | 'phone') and a 6-digit code are required." }, { status: 400 })
  }
  try {
    const auth = await authorizeCase(req, id)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    const { kase, gates } = auth

    const r = await checkOtp(id, channel, code)
    if (!r.ok) {
      return NextResponse.json(
        { ok: false, error: r.error, ...(r.pendingVendor ? { status: "pending_vendor" } : {}) },
        { status: r.status },
      )
    }

    let accountVerified = false
    if (channel === "email" && kase.userId) {
      const linked = await linkAndMaybeVerifyAccount(id, kase, gates, kase.userId)
      accountVerified = linked.verified
    }
    const flags = await verificationFlags(id)
    const fresh = await authorizeCase(req, id).catch(() => null)
    return NextResponse.json({
      ok: true,
      channel,
      verified: true,
      accountVerified,
      state: fresh && fresh.ok ? fresh.kase.state : kase.state,
      verification: flags,
      ...(channel === "email" && !kase.userId ? { accountPending: "password", note: "Email verified. Submit U7 (password) to create the account and finish G2." } : {}),
    })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases/[id]/verify POST]", e)
    return NextResponse.json({ error: "Verification failed right now. Please try again later." }, { status: 500 })
  }
}
