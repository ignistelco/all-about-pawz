import { redirect } from "next/navigation"

// Legacy step address — deep-link into the seller onboarding wizard at Step 3.
export default function OnboardingDeepLinkRedirect() {
  redirect("/seller/onboarding/wizard?step=3")
}
