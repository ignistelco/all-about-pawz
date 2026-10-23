import type { Metadata } from "next"
import type { ElementType } from "react"
import Link from "next/link"
import {
  ArrowRight, Building2, Factory, Megaphone, Pill, Scissors, Stethoscope, Store, Network,
} from "lucide-react"
import { APPLICANT_TYPES, type ApplicantType } from "@/components/onboarding/types"

// Become a Partner — the second door into partnering (owner ruling
// 2026-10-17). The public category pages are the first door; this one is
// inside the customer portal, where the person is ALREADY signed in —
// so there is no sign-in step here at all: each path below is an entry
// that starts that path's application at step 1, bound to this account.
// Presenting the paths as a menu inside the account is the design; the
// applications themselves stay strictly one-path-at-a-time, exactly as
// they do from the public pages. An application already in flight
// resumes from the account drawer's status row, or by choosing its path
// here again — the door finds and resumes it, never duplicates it.
//
// The eighth door is the affiliate program (Journey L22): it is not a
// typed onboarding path — the program runs its own application and
// dashboard travel at /affiliate — so its door links there instead of
// into the engine, and says so in its call to action.

export const metadata: Metadata = {
  title: "Become a Partner | All About Pawz",
  robots: { index: false, follow: false },
}

const PATH_ICONS: Record<ApplicantType, ElementType> = {
  individual_seller: Store,
  business_seller: Building2,
  manufacturer: Factory,
  groomer: Scissors,
  pharmacy: Pill,
  veterinarian: Stethoscope,
  franchise: Network,
}

export default function BecomeAPartnerPage() {
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Become a Partner</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
          Work with All About Pawz — selling, grooming, pharmacy, veterinary care, manufacturing, a
          franchise, or promoting as an affiliate. You&apos;re already signed in, so choosing a path starts its application right away:
          one question at a time, and every answer saves as you go. Your account menu on the main
          site shows your application&apos;s status while it&apos;s in progress, and your partner tools
          appear in that same menu the moment you&apos;re approved.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {APPLICANT_TYPES.map((t) => {
          const Icon = PATH_ICONS[t.value]
          return (
            <Link
              key={t.value}
              href={`/onboarding?type=${t.value}`}
              className="group flex items-start gap-4 rounded-xl border border-border bg-card p-5 shadow-card transition-colors hover:border-primary"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-bar text-[15px] font-semibold text-foreground">{t.label}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
                <span className="mt-1 block text-[13px] leading-relaxed text-muted-foreground">{t.blurb}</span>
                <span className="mt-2.5 block text-[12px] font-semibold text-primary">Start your application</span>
              </span>
            </Link>
          )
        })}

        {/* The affiliate door (Journey L22) — the program's own travel:
            /affiliate carries its application, sign-in, and dashboard,
            so this door links there rather than into the typed engine. */}
        <Link
          href="/affiliate"
          className="group flex items-start gap-4 rounded-xl border border-border bg-card p-5 shadow-card transition-colors hover:border-primary"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Megaphone className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="font-bar text-[15px] font-semibold text-foreground">Affiliate</span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </span>
            <span className="mt-1 block text-[13px] leading-relaxed text-muted-foreground">
              Share pet products your audience loves, track clicks and commissions, and get paid for your impact.
            </span>
            <span className="mt-2.5 block text-[12px] font-semibold text-primary">See the affiliate program</span>
          </span>
        </Link>
      </div>

      <p className="max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
        Not sure which path fits? Each one also has its own page with the full details —{" "}
        <Link href="/partners" className="font-semibold text-foreground underline underline-offset-4">see the partner pages</Link>.
        Choosing a path there works exactly the same way.
      </p>
    </div>
  )
}
