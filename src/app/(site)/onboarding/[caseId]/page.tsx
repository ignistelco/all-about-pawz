import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { pgQuery } from "@/lib/pg"
import OnboardingWizard from "@/components/onboarding/OnboardingWizard"
import SelfServeSellerFlow from "@/components/onboarding/SelfServeSellerFlow"
import SelfServeVetFlow from "@/components/onboarding/SelfServeVetFlow"
import SelfServePharmacyFlow from "@/components/onboarding/SelfServePharmacyFlow"
import { SelfServeGroomerFlow, SelfServeLeashedFlow } from "@/components/onboarding/SelfServeGroomerFlows"

export const metadata: Metadata = {
  title: "Your Application | All About Pawz",
  robots: { index: false, follow: false },
}

// An application is reachable only through its owner's session — the
// door's rule applied to the direct URL: no session, no case content,
// not even the shell. The visitor lands on the door, signs in, and the
// door walks them back here; the wizard's API then enforces that the
// session OWNS this case.
export default async function OnboardingWizardPage({
  params,
}: {
  params: Promise<{ caseId: string }>
}) {
  const { caseId } = await params
  const session = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  if (!session) {
    redirect(`/onboarding?case=${encodeURIComponent(caseId)}`)
  }
  // Seller cases run the SELF-SERVE flow (owner ruling 2026-10-22: the
  // seller gets into their portal; no admin gate). The FSM wizard
  // remains the surface for every other type, and for seller cases
  // that aren't the signed-in person's own (its API enforces ownership
  // exactly as before).
  const rows = await pgQuery<{ type: string; user_id: string }>(
    `SELECT type, user_id::text AS user_id FROM public.onboarding_cases WHERE id = $1::uuid LIMIT 1`,
    [caseId],
  ).catch(() => [] as { type: string; user_id: string }[])
  const kase = rows[0]
  const isOwnSellerCase =
    kase &&
    (kase.type === "individual_seller" || kase.type === "business_seller") &&
    session &&
    String(kase.user_id) === String(session.sub)
  // Veterinarian cases run the SELF-SERVE vet flow (owner rulings
  // 2026-10-23: DONE = IN; signup never blocked; state coverage grays
  // activities, never entry).
  const isOwnVetCase =
    kase &&
    kase.type === "veterinarian" &&
    session &&
    String(kase.user_id) === String(session.sub)
  // Pharmacy cases run the SELF-SERVE pharmacy flow (owner ruling
  // 2026-10-23: four doors, DONE = IN — supersedes the Phase-1
  // manual posture).
  const isOwnPharmacyCase =
    kase &&
    kase.type === "pharmacy" &&
    session &&
    String(kase.user_id) === String(session.sub)
  // Grooming cases run the SELF-SERVE flows (owner rulings
  // 2026-10-23: partners are lead purchasers or Leashed subscribers,
  // never under review). Type "groomer" = the leads partner; type
  // "franchise" (internal key; the customer-facing label is "Leashed
  // software partner") = the Leashed subscription.
  const isOwnGroomerCase =
    kase &&
    kase.type === "groomer" &&
    session &&
    String(kase.user_id) === String(session.sub)
  const isOwnLeashedCase =
    kase &&
    kase.type === "franchise" &&
    session &&
    String(kase.user_id) === String(session.sub)
  return (
    <div className="min-h-[70vh] bg-white">
      {isOwnSellerCase ? (
        <SelfServeSellerFlow caseId={caseId} />
      ) : isOwnVetCase ? (
        <SelfServeVetFlow caseId={caseId} />
      ) : isOwnPharmacyCase ? (
        <SelfServePharmacyFlow caseId={caseId} />
      ) : isOwnGroomerCase ? (
        <SelfServeGroomerFlow caseId={caseId} />
      ) : isOwnLeashedCase ? (
        <SelfServeLeashedFlow caseId={caseId} />
      ) : (
        <OnboardingWizard caseId={caseId} />
      )}
    </div>
  )
}
