import Link from "next/link"
import { GraduationCap } from "lucide-react"
import { WaitlistForm } from "./waitlist-form"

// Shown wherever the LMS is not live yet: one honest holding page instead
// of a half-wired classroom.
export function EnrollingSoon({ inPortal = false }: { inPortal?: boolean }) {
  return (
    <div className={`mx-auto w-full max-w-xl px-6 text-center ${inPortal ? "py-12" : "py-24"}`}>
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-cream">
        <GraduationCap className="h-6 w-6 text-gold-deep" aria-hidden="true" />
      </div>
      <p className="mt-5 text-xs font-bold uppercase tracking-[0.25em] text-gold-deep">Learning Center</p>
      <h1 className="mt-2 text-3xl font-semibold text-ink" style={{ fontFamily: "var(--font-display)" }}>Enrolling soon</h1>
      <p className="mt-3 text-sm leading-relaxed text-ink-soft">
        Our courses and classroom are almost ready. Your customer account will be your learner account too, so you won’t need a separate sign-in.
      </p>
      <WaitlistForm />
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link href="/learn" className="rounded-md border border-border bg-white px-6 py-3 text-xs font-bold uppercase tracking-widest text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">Browse courses</Link>
        <Link href={inPortal ? "/customer/dashboard" : "/shop"} className="rounded-md border border-ink/20 px-6 py-3 text-xs font-bold uppercase tracking-widest text-ink hover:bg-cream">
          {inPortal ? "Back to dashboard" : "Shop"}
        </Link>
      </div>
    </div>
  )
}
