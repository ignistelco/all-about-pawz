import { NextRequest, NextResponse } from "next/server"
import { partnerAppRateLimited } from "@/lib/partner-applications"
import { requestIp, requestUserAgent } from "@/lib/telemedicine/audit"
import { submitVetApplication } from "@/lib/partner-wizard/vet-submit"
import { attachIntakeCase } from "@/app/api/onboarding/_lib"

// POST /api/partner-applications/vet — public veterinary-partner intake.
// Thin wrapper since Crew C: the insert + VCPR attestation verdict +
// conversion live in lib/partner-wizard/vet-submit.ts, shared verbatim
// with the 10-step wizard's final submit. Behavior unchanged (incl.
// the 42703 fallback and honest 503 when the table is missing).
export const dynamic = "force-dynamic"
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (partnerAppRateLimited(ip)) return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 })
  const b = await req.json().catch(() => null)
  const r = await submitVetApplication(b, { ipAddress: requestIp(req), userAgent: requestUserAgent(req) })
  // Onboarding engine: attach a case to the submitted application
  // (failure-isolated). The legacy telemedicine signup-gate may already
  // have stamped this application 'converted_referral' from its intake
  // VCPR attestation — that conversion is attestation-based and does NOT
  // pre-decide the engine path: the attestation (and the conversion fact)
  // ride on the case as metadata/answers, and the engine's state_rules
  // eligibility after V1 (E4) is the authoritative branch.
  let onboardingCaseId: string | null = null
  if (r.httpStatus === 200 && typeof r.body.id === "string" && typeof b?.email === "string") {
    onboardingCaseId = await attachIntakeCase({
      kind: "vet",
      applicationId: r.body.id,
      email: b.email,
      partnerType: typeof b.partner_type === "string" ? b.partner_type : null,
      metadata: {
        vcprAttestations: (r.body.attestedStates as unknown) ?? null,
        attestationVersion: (r.body.attestationVersion as unknown) ?? null,
        legacySignupGateConverted: r.body.converted === true,
      },
    })
  }
  return NextResponse.json(
    onboardingCaseId ? { ...r.body, onboardingCaseId } : r.body,
    { status: r.httpStatus },
  )
}
