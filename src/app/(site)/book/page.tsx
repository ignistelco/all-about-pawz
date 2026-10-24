import Link from "next/link"
import { PageHeader } from "@/components/site/site-chrome"
import { HeroCtas } from "@/components/site/hero-ctas"
import { BookingEntryCard } from "@/components/site/islands/booking-entry-cards"
import { SITE_URL } from "@/lib/site-url"
import { resolveSiteTenant } from "@/lib/site-tenant"
import { resolveSiteTemplate } from "@/lib/site-templates-db"
import { TEMPLATE_BOOK_SLUG, templatePageFor } from "@/lib/site-templates"
import TemplateComposition from "@/components/site/template-composition"
// The five appointment-flow steps — what happens on the flow page.
const BOOKING_STEPS = [
  { n: "01", title: "SIGN IN", body: "Google or your email — one click and you're in." },
  { n: "02", title: "YOUR DOG", body: "Name, breed, birthday, and size in pounds." },
  { n: "03", title: "SERVICES", body: "Tap to add — your total updates as you go." },
  { n: "04", title: "TIME", body: "Pick a day, then a morning or afternoon slot." },
  { n: "05", title: "BOOK", body: "Review, pay in full or $25 deposit, done." },
]

// Consultation flow — how a free consult works before the first groom.
const CONSULT_STEPS = [
  { n: "01", title: "TELL US ABOUT YOUR PUP", body: "Breed, coat, and anything sensitive or new." },
  { n: "02", title: "WE REACH OUT", body: "A real conversation about goals and style." },
  { n: "03", title: "MEET & GREET", body: "Your pup visits the salon — no scissors in sight." },
  { n: "04", title: "THEIR CUSTOM PLAN", body: "The right package, the right price, zero guesswork." },
]

// BUILD-ZERO (owner doctrine, 2026-10-23): this page runs the same
// per-host tenant/template switch as the homepage (resolveSiteTenant →
// resolveSiteTemplate) — its composition is chosen from the request's
// Host and read from the database, so it must never be prerendered into
// the build's static export. Renders on demand; tenant/template reads
// keep their 60s caches.
export const dynamic = "force-dynamic"

export const metadata = {
  title: "Book an Appointment | All About Pawz",
  description: "Book a grooming appointment or request a free consultation in one simple flow — five quick steps and we take care of the rest.",
  alternates: { canonical: `${SITE_URL}/book` },
}

export default async function BookPage() {
  // S6 template switch: "house" is the current design below, unchanged.
  // "salon" rearranges the SAME sections over the SAME step data: a
  // centered brand-tinted hero, both entry cards together, then the two
  // step bands stacked full-width. Nothing here reads CMS rows — the
  // step lists are code constants and BookingEntryCard / HeroCtas are
  // static — so both compositions stand with zero CMS rows.
  const tenant = await resolveSiteTenant()
  const resolved = await resolveSiteTemplate(tenant)
  // Custom (admin-authored) templates render from their blocks on this
  // surface too — the booking entry points are blocks in the vocabulary.
  // A multi-page template renders its 'book' page here; without one, the
  // template's blocks render as before.
  if (resolved.kind === "custom") {
    const bookPage = templatePageFor(resolved.template, TEMPLATE_BOOK_SLUG)
    return (
      <>
        <PageHeader n="09" label="BOOK" />
        <TemplateComposition
          tenant={tenant}
          template={resolved.template}
          blocks={bookPage ? bookPage.blocks : resolved.template.pages ? [] : undefined}
        />
      </>
    )
  }
  const template = resolved.template

  if (template.key === "salon") {
    const primary = tenant.primaryColor || "oklch(0.6 0.093 62)"
    const headingFont = tenant.brandFont ? { fontFamily: tenant.brandFont } : undefined
    return (
      <>
        <PageHeader n="09" label="BOOK" />

        {/* SALON HERO — centered copy, brand rule on top, photo as a
            full-width strip below (house splits copy/photo side by side). */}
        <section className="marble bg-cream px-8 py-16 text-center lg:px-12" style={{ borderTop: `4px solid ${primary}` }}>
          <p className="eyebrow" style={{ color: primary }}>{tenant.name.toUpperCase()}</p>
          <h1 className="mx-auto mt-4 font-display text-[42px] leading-[1.08] text-ink lg:text-[52px]" style={headingFont}>Your Pup Deserves This.</h1>
          <p className="mx-auto mt-6 max-w-[430px] text-[12.5px] leading-[1.85] text-ink-soft">
            Book an appointment or request a free consultation — all in one simple flow. Five quick steps and we&apos;ll take care of the rest.
          </p>
          <div className="flex justify-center">
            <HeroCtas bookLabel="BOOK AN APPOINTMENT" consultLabel="SCHEDULE A CONSULTATION" />
          </div>
        </section>
        <div className="relative h-[280px] lg:h-[360px]">
          <img
            src="/Book/bookhero-v2.jpeg"
            alt="Gray poodle wearing a pumpkin bandana sitting in the All About Pawz grooming salon beneath the shop sign"
            width={1376}
            height={768}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>

        {/* ENTRY CARDS TOGETHER — house interleaves each card with its
            step band and a dog photo; salon presents both doors at once,
            over the two salon photos. */}
        <section className="grid grid-cols-1 lg:grid-cols-2">
          <div className="relative min-h-[300px]">
            <img
              src="/Book/bookdog-black.jpeg"
              alt="Black poodle resting on its plush cushion in the All About Pawz salon"
              width={1365}
              height={1024}
              className="absolute inset-0 h-full w-full object-cover"
            />
          </div>
          <div className="marble flex flex-col justify-center bg-cream px-8 py-14 lg:px-12">
            <BookingEntryCard type="appointment" />
          </div>
          <div className="marble flex flex-col justify-center bg-cream px-8 py-14 lg:px-12">
            <BookingEntryCard type="consultation" />
          </div>
          <div className="relative min-h-[300px]">
            <img
              src="/Book/bookdog-brown.jpeg"
              alt="Golden doodle in a bow tie sitting beneath the All About Pawz sign"
              width={606}
              height={455}
              className="absolute inset-0 h-full w-full object-cover"
            />
          </div>
        </section>

        {/* BOOKING STEPS — same dark band, stacked: headline on top,
            the five cards full-width below (house uses a side rail). */}
        <section className="bg-ink px-8 py-12 lg:px-12">
          <div className="text-center">
            <p className="eyebrow-dark">HOW BOOKING WORKS</p>
            <h2 className="mt-3 font-display text-[30px] leading-[1.18] text-on-dark">Five Steps. One Minute. Every Pup.</h2>
            <p className="mx-auto mt-4 max-w-[430px] text-[12px] leading-[1.75] text-on-dark-muted">
              Five simple steps, about a minute. Your progress saves as you go, so you can step away and pick up right where you left off.
            </p>
            <Link href="/book/appointment" className="btn-gold mt-6 inline-flex">START BOOKING</Link>
          </div>
          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {BOOKING_STEPS.map((s) => (
              <div key={s.n} className="border border-gold/25 px-5 py-5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-gold/40 text-[10.5px] font-bold tracking-[0.08em] text-black">{s.n}</span>
                <span className="mt-3 block text-[11px] font-bold tracking-[0.15em] text-black">{s.title}</span>
                <p className="mt-2 text-[11.5px] leading-[1.65] text-on-dark-muted">{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* CONSULT STEPS — same stacked treatment, set off from the
            booking band above by the tenant's brand-color rule. */}
        <section className="bg-ink px-8 py-12 lg:px-12" style={{ borderTop: `4px solid ${primary}` }}>
          <div className="text-center">
            <p className="eyebrow-dark">FREE CONSULTATIONS</p>
            <h2 className="mt-3 font-display text-[30px] leading-[1.18] text-on-dark">Every Pup. Every Question. Every Answer.</h2>
            <p className="mx-auto mt-4 max-w-[430px] text-[12px] leading-[1.75] text-on-dark-muted">
              New to grooming, a tricky coat, or just want to talk it through first? Request a free consultation with the card above — no deposit, no pressure.
            </p>
            <Link href="/book/consultation" className="btn-gold mt-6 inline-flex">REQUEST A CONSULTATION</Link>
          </div>
          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CONSULT_STEPS.map((s) => (
              <div key={s.n} className="border border-gold/25 px-5 py-5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-gold/40 text-[10.5px] font-bold tracking-[0.08em] text-black">{s.n}</span>
                <span className="mt-3 block text-[11px] font-bold tracking-[0.15em] text-black">{s.title}</span>
                <p className="mt-2 text-[11.5px] leading-[1.65] text-on-dark-muted">{s.body}</p>
              </div>
            ))}
          </div>
        </section>
      </>
    )
  }

  return (
    <>
      <PageHeader n="09" label="BOOK" />

      {/* HERO — site standard: centered text left, photo right filling the column. */}
      <section className="grid grid-cols-1 lg:min-h-[520px] lg:grid-cols-[1fr_1.25fr]">
        <div className="marble flex flex-col justify-center bg-cream px-8 py-16 lg:px-12">
          <h1 className="font-display text-[42px] leading-[1.08] text-ink lg:text-[52px]">Your Pup<br />Deserves This.</h1>
          <p className="mt-6 max-w-[330px] text-[12.5px] leading-[1.85] text-ink-soft">
            Book an appointment or request a free consultation — all in one simple flow. Five quick steps and we&apos;ll take care of the rest.
          </p>
          <HeroCtas bookLabel="BOOK AN APPOINTMENT" consultLabel="SCHEDULE A CONSULTATION" />
        </div>
        <div className="relative min-h-[300px]">
          <img
            src="/Book/bookhero-v2.jpeg"
            alt="Gray poodle wearing a pumpkin bandana sitting in the All About Pawz grooming salon beneath the shop sign"
            width={1376}
            height={768}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
      </section>

      {/* BLACK BAND — how booking works: the nine wizard steps as separated,
          numbered cards. Same band structure as the homepage services band. */}
      <section className="bg-ink px-8 py-12 lg:px-12">
        <div className="grid items-center gap-10 lg:grid-cols-[0.85fr_2.4fr]">
          <div className="lg:border-r lg:border-gold/25 lg:pr-10">
            <p className="eyebrow-dark">HOW BOOKING WORKS</p>
            <h2 className="mt-3 font-display text-[30px] leading-[1.18] text-on-dark">Five Steps.<br />One Minute.<br />Every Pup.</h2>
            <p className="mt-4 max-w-[290px] text-[12px] leading-[1.75] text-on-dark-muted">
              Five simple steps, about a minute. Your progress saves as you go, so you can step away and pick up right where you left off.
            </p>
            <Link href="/book/appointment" className="btn-gold mt-6 inline-flex">START BOOKING</Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {BOOKING_STEPS.map((s) => (
              <div key={s.n} className="border border-gold/25 px-5 py-5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-gold/40 text-[10.5px] font-bold tracking-[0.08em] text-black">{s.n}</span>
                <span className="mt-3 block text-[11px] font-bold tracking-[0.15em] text-black">{s.title}</span>
                <p className="mt-2 text-[11.5px] leading-[1.65] text-on-dark-muted">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BOOK ENTRY — black dog left, the appointment card right. The card
          links to the appointment flow page (/book/appointment). Photo
          fills its column top to bottom (site standard), bottom edge meeting
          the next section's rail. */}
      <section className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr]">
        <div className="relative min-h-[300px]">
          <img
            src="/Book/bookdog-black.jpeg"
            alt="Black poodle resting on its plush cushion in the All About Pawz salon"
            width={1365}
            height={1024}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
        <div className="marble flex flex-col justify-center bg-cream px-8 py-14 lg:px-12">
          <BookingEntryCard type="appointment" />
        </div>
      </section>

      {/* CONSULT BAND — how the free consultation works, in separated cards. */}
      <section className="bg-ink px-8 py-12 lg:px-12">
        <div className="grid items-center gap-10 lg:grid-cols-[0.85fr_2.4fr]">
          <div className="lg:border-r lg:border-gold/25 lg:pr-10">
            <p className="eyebrow-dark">FREE CONSULTATIONS</p>
            <h2 className="mt-3 font-display text-[30px] leading-[1.18] text-on-dark">Every Pup.<br />Every Question.<br />Every Answer.</h2>
            <p className="mt-4 max-w-[290px] text-[12px] leading-[1.75] text-on-dark-muted">
              New to grooming, a tricky coat, or just want to talk it through first? Request a free consultation with the card below — no deposit, no pressure.
            </p>
            <Link href="/book/consultation" className="btn-gold mt-6 inline-flex">REQUEST A CONSULTATION</Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CONSULT_STEPS.map((s) => (
              <div key={s.n} className="border border-gold/25 px-5 py-5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-gold/40 text-[10.5px] font-bold tracking-[0.08em] text-black">{s.n}</span>
                <span className="mt-3 block text-[11px] font-bold tracking-[0.15em] text-black">{s.title}</span>
                <p className="mt-2 text-[11.5px] leading-[1.65] text-on-dark-muted">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CONSULT ENTRY — consultation card LEFT, brown dog RIGHT (swapped per
          owner request: dog on the right, schedule consult on the left). The
          card links to the consultation flow page (/book/consultation) — its
          own flow, not the booking flow. Photo fills its column, tucked
          between the consult band and the footer. */}
      <section className="grid grid-cols-1 lg:grid-cols-[1fr_1.25fr]">
        <div className="marble flex flex-col justify-center bg-cream px-8 py-14 lg:px-12">
          <BookingEntryCard type="consultation" />
        </div>
        <div className="relative min-h-[300px]">
          <img
            src="/Book/bookdog-brown.jpeg"
            alt="Golden doodle in a bow tie sitting beneath the All About Pawz sign"
            width={606}
            height={455}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
      </section>
    </>
  )
}
