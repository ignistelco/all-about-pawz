import type { Metadata } from "next"
import OnboardingWizard from "@/components/onboarding/OnboardingWizard"

export const metadata: Metadata = {
  title: "Your Application | All About Pawz",
  robots: { index: false, follow: false },
}

export default async function OnboardingWizardPage({
  params,
  searchParams,
}: {
  params: Promise<{ caseId: string }>
  searchParams: Promise<{ token?: string }>
}) {
  const { caseId } = await params
  const { token } = await searchParams
  return (
    <div className="min-h-[70vh] bg-stone-50">
      <OnboardingWizard caseId={caseId} tokenFromLink={token ?? null} />
    </div>
  )
}
