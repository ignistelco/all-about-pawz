import { redirect } from "next/navigation"

// Legacy step address — onboarding is the Tree A ten-step wizard now.
export default function LegacyStepRedirect() {
  redirect("/seller/catalog/listings/new/single")
}
