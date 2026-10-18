import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import OnboardingWizard from "@/components/onboarding/OnboardingWizard"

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
  return (
    <div className="min-h-[70vh] bg-white">
      <OnboardingWizard caseId={caseId} />
    </div>
  )
}
