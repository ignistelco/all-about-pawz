import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { partnerAppRateLimited } from "@/lib/partner-applications"
import {
  EngineUnavailable,
  createdId,
  engineHas,
  findOpenCaseForUser,
  getCase,
  linkAndMaybeVerifyAccount,
  markEmailVerifiedFromSession,
  sessionUserFromRequest,
  storeAnswer,
} from "@/app/api/onboarding/_lib"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/directory/claim { referralId } — claim-your-profile for the
// referral directory (Sunny's vet-acquisition model: capture every
// practice, list it free, and let the practice claim its own listing
// into onboarding).
//
// A claim BINDS the listing to the signed-in person's veterinarian
// application: find-or-create their case through the same door
// machinery POST /api/onboarding/cases runs, stamp the case metadata
// with the referral id, and hand back the application URL. The
// listing itself is stamped claimed (claimed_at /
// claimed_application_id on clinical.vet_referrals) when that
// application COMPLETES — see completeSelfServeVet — so a bare click
// never locks a practice to a stranger; the completed, license-
// attested application is the claim.
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  }

  // The door rule: no session, no claim.
  const session = sessionUserFromRequest(req)
  if (!session) {
    return NextResponse.json(
      { error: "Sign in first — claiming a listing starts once you're signed in." },
      { status: 401 },
    )
  }

  const b = (await req.json().catch(() => null)) as { referralId?: unknown } | null
  const referralId = String(b?.referralId || "")
  if (!/^[0-9a-f-]{36}$/i.test(referralId)) {
    return NextResponse.json({ error: "Invalid listing." }, { status: 400 })
  }

  const refs = await pgQuery<{ id: string; claimed_at: string | null }>(
    `SELECT id::text AS id, claimed_at::text AS claimed_at
       FROM clinical.vet_referrals
      WHERE tenant_id = $1 AND id = $2::uuid AND is_active = true
      LIMIT 1`,
    [TENANT_ID(), referralId],
  ).catch(() => [] as { id: string; claimed_at: string | null }[])
  const ref = refs[0]
  if (!ref) {
    return NextResponse.json({ error: "That listing isn't in the directory." }, { status: 404 })
  }
  if (ref.claimed_at) {
    return NextResponse.json(
      { error: "already_claimed", detail: "This practice has already claimed its listing." },
      { status: 409 },
    )
  }

  try {
    if (!engineHas("createOnboardingCase")) {
      throw new EngineUnavailable("missing lib function createOnboardingCase")
    }
    const { createOnboardingCase, classifyCase, transitionCase } = await import(
      "@/lib/onboarding"
    ).then((m) => m as any)

    // Find-or-resume, exactly like the door: an in-flight veterinarian
    // application is the person's application — bind the claim to it.
    const open = await findOpenCaseForUser(session.id, "veterinarian")
    if (open) {
      await pgQuery(
        `UPDATE public.onboarding_cases
            SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb, updated_at = now()
          WHERE id = $1::uuid`,
        [
          open.id,
          JSON.stringify({ source: "directory_claim", referral_id: referralId }),
        ],
      )
      return NextResponse.json({
        ok: true,
        caseId: open.id,
        resumed: true,
        next: `/onboarding/${open.id}`,
      })
    }

    const created = await createOnboardingCase({
      type: "veterinarian",
      email: session.email,
      userId: session.id,
      metadata: { source: "directory_claim", referral_id: referralId },
    })
    const caseId = createdId(created)
    if (!caseId) throw new Error("engine returned no case id")

    if (typeof classifyCase === "function") await classifyCase(caseId, "veterinarian")
    else if (typeof transitionCase === "function") {
      await transitionCase(caseId, "CLASSIFIED", {
        actor: "directory_claim",
        reason: "G0 classify from arrival",
      })
    }

    const { initializeFsm } = await import("@/lib/onboarding/fsm").catch(() => ({
      initializeFsm: null,
    }))
    if (initializeFsm) await initializeFsm(caseId, { actor: "system:directory_claim" }).catch(() => {})

    const found = await getCase(caseId)
    if (found) {
      await storeAnswer(caseId, found.gates, "G0", "U1", "veterinarian").catch(() => {})
      await storeAnswer(caseId, found.gates, "G2", "U5", session.email).catch(() => {})
      if (session.name) await storeAnswer(caseId, found.gates, "G3", "U2", session.name).catch(() => {})
      await markEmailVerifiedFromSession(caseId).catch(() => {})
      const fresh = await getCase(caseId)
      if (fresh) {
        await linkAndMaybeVerifyAccount(caseId, fresh.kase, fresh.gates, session.id).catch(() => {})
      }
    }

    return NextResponse.json({ ok: true, caseId, next: `/onboarding/${caseId}` })
  } catch (err) {
    console.error("directory claim failed", err)
    return NextResponse.json(
      { error: "We couldn't start the claim just now. Please try again." },
      { status: 500 },
    )
  }
}
