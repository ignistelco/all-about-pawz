import { redirect } from "next/navigation"

// Legacy step address — deep-link into the seller onboarding wizard at Step 10.
export default function OnboardingDeepLinkRedirect() {
  redirect("/seller/onboarding/wizard?step=10")
}
