import { redirect } from "next/navigation"

// Onboarding is ONE sequential wizard now — the wizard root resumes at the first incomplete step.
export default function OnboardingDeepLinkRedirect() {
  redirect("/seller/onboarding/wizard")
}
