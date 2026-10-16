import { redirect } from "next/navigation"

// Named section route — deep-link into the seller onboarding wizard at Step 4. No parallel flat flow remains.
export default function OnboardingDeepLinkRedirect() {
  redirect("/seller/onboarding/wizard?step=4")
}
