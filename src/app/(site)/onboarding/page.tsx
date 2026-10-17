import type { Metadata } from "next"
import { Suspense } from "react"
import OnboardingStart from "@/components/onboarding/OnboardingStart"
import { SITE_URL } from "@/lib/site-url"

export const metadata: Metadata = {
  title: "Apply to Partner | All About Pawz",
  description:
    "One application for sellers, groomers, pharmacies, veterinarians, manufacturers, and franchises. Answers save as you go; resume any time from the link in your email.",
  alternates: { canonical: `${SITE_URL}/onboarding` },
}

export default function OnboardingStartPage() {
  return (
    <main className="bg-background">
      <section className="mx-auto w-full max-w-3xl px-5 pb-16 pt-14">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">Partner application</p>
        <h1 className="mt-3 font-display text-4xl font-bold text-stone-950 sm:text-5xl">
          Partner with All About Pawz
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-stone-700">
          One application, whatever you&apos;re joining as. Pick your account type, tell us who you are,
          and work through the verification steps for your path — identity, credentials, insurance,
          tax and payout, agreements, and training where it applies. Every step saves as you go.
        </p>
        <div className="mt-8">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
            <OnboardingStart />
          </Suspense>
        </div>
      </section>
    </main>
  )
}
