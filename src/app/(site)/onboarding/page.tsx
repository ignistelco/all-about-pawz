import type { Metadata } from "next"
import { Suspense } from "react"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import OnboardingDoor from "@/components/onboarding/OnboardingDoor"
import { APPLICANT_TYPES, type ApplicantType } from "@/components/onboarding/types"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Apply to Partner | All About Pawz",
  description:
    "Partner with All About Pawz — sellers, groomers, pharmacies, veterinarians, manufacturers, and Leashed software partners. Sign in to start your application; answers save as you go.",
  alternates: { canonical: `${SITE_URL}/onboarding` },
}

// The application door. There is no type chooser here — anywhere in this
// app: the category page the applicant came from WAS the choice, and it
// arrives as ?type=…. Bare arrivals (no path, no case) go to the partners
// hub, the page whose job is presenting the categories. What this page
// does is the Booking rule — authenticate first: with no session it is a
// sign-in screen and nothing else; with a session it walks straight into
// the person's application. A resume link (?case=…) lands here too:
// sign-in first, then the case.
export default async function OnboardingDoorPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; case?: string }>
}) {
  const sp = await searchParams
  const resumeCase = typeof sp.case === "string" && sp.case ? sp.case : null
  const typeParam = typeof sp.type === "string" ? sp.type : null
  const typeEntry = APPLICANT_TYPES.find((t) => t.value === typeParam)

  if (!resumeCase && !typeEntry) {
    redirect("/partners")
  }

  const session = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)

  // Signed in with a case to resume: straight into the application — the
  // case page and its API enforce that the session owns it.
  if (resumeCase && session) {
    redirect(`/onboarding/${resumeCase}`)
  }

  const type = (typeEntry?.value ?? null) as ApplicantType | null
  const typeLabel = typeEntry?.label ?? "Partner"

  return (
    <div className="bg-white">
      <section className="mx-auto w-full max-w-[1100px] px-5 pb-16 pt-14">
        <Suspense fallback={<p className="py-16 text-sm text-stone-600">Loading…</p>}>
          <OnboardingDoor type={type} typeLabel={typeLabel} caseId={resumeCase} authed={Boolean(session)} />
        </Suspense>
      </section>
    </div>
  )
}
