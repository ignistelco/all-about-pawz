import type { Metadata } from "next"
import { Suspense } from "react"
import OnboardingStart from "@/components/onboarding/OnboardingStart"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Apply to Partner | All About Pawz",
  description:
    "One application for sellers, groomers, pharmacies, veterinarians, manufacturers, and franchises. We email you a link and a verification code to start; answers save as you go.",
  alternates: { canonical: `${SITE_URL}/onboarding` },
}

export default function OnboardingStartPage() {
  return (
    <div className="bg-stone-50">
      <section className="mx-auto w-full max-w-[1100px] px-5 pb-16 pt-14">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">Partner application</p>
        <h1 className="mt-3 text-4xl font-black text-stone-950 sm:text-5xl">
          Partner with All About Pawz
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-stone-700">
          One application, whatever you&apos;re joining as. Pick your account type, confirm your email,
          and then work through the steps for your path — who you are, your credentials, insurance,
          tax and payment details, agreements, and training where it applies. Every answer saves as
          you go, and the link we email you reopens your application at any time.
        </p>
        <div className="mt-8 max-w-3xl">
          <Suspense fallback={<p className="text-sm text-stone-600">Loading…</p>}>
            <OnboardingStart />
          </Suspense>
        </div>
      </section>
    </div>
  )
}
