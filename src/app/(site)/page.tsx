import Link from "next/link"
import { CalendarDays, Heart, CheckCircle2, Mail } from "lucide-react"
import { PawGlyph, Divider } from "@/components/site/brand"
import { LandingAppointmentModal } from "@/components/site/islands/landing-appointment-modal"
import { HomeHeroCopy, HomeHeroSubtitle, HomeTestimonial } from "@/components/site/islands/home-islands"
import { FeaturedServicesGrid } from "@/components/site/islands/featured-services-grid"
import { NewsletterForm } from "@/components/site/islands/newsletter-form"
import { HomeShopBento } from "@/components/site/islands/home-shop-bento"
import { HomePawzsly } from "@/components/site/islands/home-pawzsly"
import { SITE_URL } from "@/lib/site-url"
import { resolveSiteTenant } from "@/lib/site-tenant"
import { resolveSiteTemplate } from "@/lib/site-templates-db"
import { TEMPLATE_HOME_SLUG, templatePageFor } from "@/lib/site-templates"
import TemplateComposition from "@/components/site/template-composition"

const STEPS = [
  { Icon: CalendarDays, title: "BOOK ONLINE", body: ["Choose your", "service & time."] },
  { Icon: Heart, title: "WE PAMPER", body: ["Your pup enjoys a", "luxury experience."] },
  { Icon: PawGlyph, title: "HAPPY & FRESH", body: ["They leave looking", "and feeling their best."] },
  { Icon: CheckCircle2, title: "SEE YOU AGAIN", body: ["We look forward to", "your next visit!"] },
]

export const metadata = {
  title: "Luxury Dog Grooming & Spa | All About Pawz",
  description: "All About Pawz delivers spa-level dog grooming — breed-specific haircuts, baths, and nail care in a calm, luxury salon.",
  alternates: { canonical: `${SITE_URL}/` },
}

export default async function HomePage() {
  // CSR architecture: this page is a static shell — hero copy, services band,
  // and the testimonial are client islands that fetch after paint.
  //
  // S6 template switch: the tenant resolves from the request host
  // (resolveSiteTenant, S5 keystone) and its template_key picks the
  // composition. "house" is the current master design below, unchanged.
  // "salon" is a different arrangement of the SAME islands over the SAME
  // data, styled from the tenant's brand columns. Both compositions
  // render complete with zero CMS rows: every island used here either
  // carries built-in defaults (hero copy, services), renders nothing
  // when its data is absent (testimonial, appointment modal), or is
  // fully static (shop bento, Pawzsly band, newsletter form).
  const tenant = await resolveSiteTenant()
  const resolved = await resolveSiteTemplate(tenant)
  // Custom (admin-authored) templates render from their blocks through
  // the generic composition renderer; code templates keep the bespoke
  // compositions below. A multi-page template renders its 'home' page
  // here; without one, the template's blocks render as before.
  if (resolved.kind === "custom") {
    const homePage = templatePageFor(resolved.template, TEMPLATE_HOME_SLUG)
    return (
      <TemplateComposition
        tenant={tenant}
        template={resolved.template}
        blocks={homePage ? homePage.blocks : resolved.template.pages ? [] : undefined}
      />
    )
  }
  const template = resolved.template

  if (template.key === "salon") {
    const primary = tenant.primaryColor || "oklch(0.6 0.093 62)"
    const headingFont = tenant.brandFont ? { fontFamily: tenant.brandFont } : undefined
    return (
      <>
        <LandingAppointmentModal />

        {/* SALON HERO — centered copy on cream under a brand-color rule,
            the photo as a full-width strip below instead of the house
            split column. Copy is the same HomeHeroCopy / HomeHeroSubtitle
            islands (built-in defaults when no CMS settings exist). */}
        <section className="marble bg-cream px-8 pb-14 pt-16 text-center lg:px-12" style={{ borderTop: `4px solid ${primary}` }}>
          <p className="eyebrow" style={{ color: primary }}>{tenant.name.toUpperCase()}</p>
          <div className="flex flex-col items-center" style={headingFont}>
            <HomeHeroCopy />
          </div>
          <div className="mt-6 flex justify-center"><Divider /></div>
          <div className="flex flex-col items-center text-center">
            <HomeHeroSubtitle />
          </div>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link href="/book/appointment" className="btn-gold">BOOK APPOINTMENT</Link>
            <Link href="/book/consultation" className="btn-ghost">SCHEDULE CONSULT</Link>
          </div>
          {(tenant.supportPhone || tenant.supportEmail) && (
            <p className="mt-6 text-[12px] leading-[1.7] text-ink-soft">
              {tenant.supportPhone}
              {tenant.supportPhone && tenant.supportEmail ? " · " : ""}
              {tenant.supportEmail}
            </p>
          )}
        </section>
        <div className="relative h-[300px] lg:h-[380px]">
          <img src="/Home/home-hero-poodle.png" alt="White poodle standing in the All About Pawz luxury dog grooming salon" width={1448} height={1086} className="absolute inset-0 h-full w-full object-cover" />
        </div>

        {/* SHOP FIRST — the bento leads in salon, ahead of services. */}
        <HomeShopBento />

        {/* Tele-triage banner — same island, earlier slot than house. */}
        <HomePawzsly />

        {/* SERVICES BAND — same dark band and grid island, mirrored:
            the grid leads and the headline rail sits on the right. */}
        <section className="bg-ink px-8 py-12 lg:px-12">
          <div className="grid items-center gap-10 lg:grid-cols-[2.4fr_0.85fr]">
            <FeaturedServicesGrid />
            <div className="lg:border-l lg:border-gold/25 lg:pl-10">
              <p className="eyebrow-dark">OUR SERVICES</p>
              <h2 className="mt-3 font-display text-[30px] leading-[1.18] text-on-dark">Every Pup.<br />Every Breed.<br />Every Detail.</h2>
              <p className="mt-4 max-w-[290px] text-[12px] leading-[1.75] text-on-dark-muted">
                From breed-specific haircuts to relaxing spa baths, we offer a full range of grooming services tailored to your dog&apos;s unique needs.
              </p>
              <Link href="/services" className="btn-gold mt-6">VIEW ALL SERVICES</Link>
            </div>
          </div>
        </section>

        {/* PAWZITIVE DIFFERENCE — photo LEFT, copy RIGHT (house mirrors it). */}
        <section className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr]">
          <div className="relative min-h-[300px]">
            <img src="/Home/home-3rd-banner.png" alt="All About Pawz dog grooming salon interior with reception desk and boutique pet products" width={1018} height={269} className="absolute inset-0 h-full w-full object-cover" />
          </div>
          <div className="marble flex flex-col justify-center bg-cream px-8 py-14 lg:px-12">
            <p className="eyebrow">MORE THAN GROOMING</p>
            <h2 className="mt-3 font-display text-[30px] leading-[1.15] text-ink">It&apos;s the Pawzitive Difference.</h2>
            <p className="mt-4 max-w-[400px] text-[12.5px] leading-[1.8] text-ink-soft">
              We treat every pup like our own and every parent like family. That&apos;s why our clients stay with us and refer their friends.
            </p>
            <HomeTestimonial />
          </div>
        </section>

        {/* CLOSING BAND — same three parts as house, reordered:
            newsletter first, the pup second, the steps last. */}
        <section className="marble grid grid-cols-1 gap-8 bg-cream px-8 py-12 lg:grid-cols-[0.8fr_0.95fr_1.5fr] lg:px-12">
          <div>
            <div className="flex gap-3">
              <Mail className="mt-0.5 h-5 w-5 shrink-0 text-black" strokeWidth={1.2} />
              <div>
                <h3 className="text-[10px] font-bold tracking-[0.14em] text-ink">STAY IN THE LOOP</h3>
                <p className="mt-1 text-[11.5px] leading-[1.6] text-ink-soft">Exclusive tips, special offers,<br />and paw-some updates.</p>
              </div>
            </div>
            <NewsletterForm />
          </div>
          <div className="flex items-center gap-4 lg:border-l lg:border-gold/25 lg:pl-8">
            <img src="/Home/home_footer.png" alt="Fluffy cavapoo dog wearing a bandana after a professional groom at All About Pawz" width={287} height={492} className="h-[170px] w-[150px] shrink-0 object-contain" />
            <div>
              <p className="script text-[27px] leading-[1.15]">Your pup<br />deserves this.</p>
              <Link href="/book" className="btn-dark mt-4">BOOK APPOINTMENT</Link>
            </div>
          </div>
          <div className="lg:border-l lg:border-gold/25 lg:pl-8">
            <p className="eyebrow">READY TO EXPERIENCE</p>
            <h2 className="mt-3 font-display text-[27px] leading-[1.2] text-ink">The All About Pawz Difference?</h2>
            <p className="mt-2 text-[12.5px] text-ink-soft">We can&apos;t wait to pamper your pup.</p>
            <div className="mt-7 flex flex-wrap items-start gap-x-4 gap-y-6">
              {STEPS.map(({ Icon, title, body }, i) => (
                <div key={title} className="flex items-start gap-4">
                  <div className="flex gap-3">
                    <Icon className="mt-0.5 h-6 w-6 shrink-0 text-black" strokeWidth={1.2} />
                    <div>
                      <h3 className="text-[10px] font-bold tracking-[0.14em] text-ink">{title}</h3>
                      <p className="mt-1 text-[11.5px] leading-[1.6] text-ink-soft">
                        {body.map((l) => <span key={l} className="block">{l}</span>)}
                      </p>
                    </div>
                  </div>
                  {i < STEPS.length - 1 && <span className="mt-2 hidden text-black xl:block">→</span>}
                </div>
              ))}
            </div>
          </div>
        </section>
      </>
    )
  }

  return (
    <>
      {/* Landing appointment modal — the owner's ruling: a signed-in customer
          with an upcoming visit gets the large confirm / pre check / cancel /
          reschedule modal at the very top. Renders nothing for anonymous
          visitors (the island 401-checks itself). */}
      <LandingAppointmentModal />

      {/* No utility strip here — the sticky header already carries account
          + bag on every page; the old TopUtilityBar stacked a duplicate
          SIGN IN + BAG directly under it (owner flagged the double chrome). */}

      {/* HERO — site standard, symmetric with the 3rd section: identical
          grid split [1fr_1.25fr], identical gutters, centered text, image
          filling the full column. The image columns line up exactly; the
          photo's bottom edge meets the black services band (scissors). */}
      <section className="grid grid-cols-1 lg:grid-cols-[1fr_1.25fr]">
        <div className="marble flex flex-col justify-center bg-cream px-8 py-16 lg:px-12">
          <p className="eyebrow">LUXURY GROOMING</p>
          <HomeHeroCopy />
          <div className="mt-6"><Divider /></div>
          <HomeHeroSubtitle />
          <div className="mt-8 flex flex-wrap gap-4">
            <Link href="/book/appointment" className="btn-gold">BOOK APPOINTMENT</Link>
            <Link href="/book/consultation" className="btn-ghost">SCHEDULE CONSULT</Link>
          </div>
        </div>
        <div className="relative min-h-[300px]">
          <img src="/Home/home-hero-poodle.png" alt="White poodle standing in the All About Pawz luxury dog grooming salon" width={1448} height={1086} className="absolute inset-0 h-full w-full object-cover" />
        </div>
      </section>

      {/* SERVICES BAND */}
      <section className="bg-ink px-8 py-12 lg:px-12">
        <div className="grid items-center gap-10 lg:grid-cols-[0.85fr_2.4fr]">
          <div className="lg:border-r lg:border-gold/25 lg:pr-10">
            <p className="eyebrow-dark">OUR SERVICES</p>
            <h2 className="mt-3 font-display text-[30px] leading-[1.18] text-on-dark">Every Pup.<br />Every Breed.<br />Every Detail.</h2>
            <p className="mt-4 max-w-[290px] text-[12px] leading-[1.75] text-on-dark-muted">
              From breed-specific haircuts to relaxing spa baths, we offer a full range of grooming services tailored to your dog&apos;s unique needs.
            </p>
            <Link href="/services" className="btn-gold mt-6">VIEW ALL SERVICES</Link>
          </div>
          <FeaturedServicesGrid />
        </div>
      </section>

      {/* PAWZITIVE DIFFERENCE — RESTORED to its original slot right after
          the services band (the owner's ruling: it must NOT sit below the
          shop grid). Original constraint: text left, image right FILLING the
          full column height (object-cover, absolute inset). */}
      <section className="grid grid-cols-1 lg:grid-cols-[1fr_1.25fr]">
        <div className="marble flex flex-col justify-center bg-cream px-8 py-14 lg:px-12">
          <p className="eyebrow">MORE THAN GROOMING</p>
          <h2 className="mt-3 font-display text-[30px] leading-[1.15] text-ink">It&apos;s the Pawzitive Difference.</h2>
          <p className="mt-4 max-w-[400px] text-[12.5px] leading-[1.8] text-ink-soft">
            We treat every pup like our own and every parent like family. That&apos;s why our clients stay with us and refer their friends.
          </p>
          <HomeTestimonial />
        </div>
        <div className="relative min-h-[300px]">
          <img src="/Home/home-3rd-banner.png" alt="All About Pawz dog grooming salon interior with reception desk and boutique pet products" width={1018} height={269} className="absolute inset-0 h-full w-full object-cover" />
        </div>
      </section>


      {/* Tele-triage banner: opens the Pawzsly side card in place. */}
      <HomePawzsly />

      {/* SHOP VISUALS — the full-bleed pet-type bento. */}
      <HomeShopBento />

      {/* CTA BAND — RESTORED VERBATIM (was deleted without authorization in
          dab9d63; the owner's ruling: nothing gets removed unless told). It
          closes the page as the final call to action, above the footer. */}
      <section className="marble grid grid-cols-1 gap-8 bg-cream px-8 py-12 lg:grid-cols-[1.5fr_0.95fr_0.8fr] lg:px-12">
        <div>
          <p className="eyebrow">READY TO EXPERIENCE</p>
          <h2 className="mt-3 font-display text-[27px] leading-[1.2] text-ink">The All About Pawz Difference?</h2>
          <p className="mt-2 text-[12.5px] text-ink-soft">We can&apos;t wait to pamper your pup.</p>
          <div className="mt-7 flex flex-wrap items-start gap-x-4 gap-y-6">
            {STEPS.map(({ Icon, title, body }, i) => (
              <div key={title} className="flex items-start gap-4">
                <div className="flex gap-3">
                  <Icon className="mt-0.5 h-6 w-6 shrink-0 text-black" strokeWidth={1.2} />
                  <div>
                    <h3 className="text-[10px] font-bold tracking-[0.14em] text-ink">{title}</h3>
                    <p className="mt-1 text-[11.5px] leading-[1.6] text-ink-soft">
                      {body.map((l) => <span key={l} className="block">{l}</span>)}
                    </p>
                  </div>
                </div>
                {i < STEPS.length - 1 && <span className="mt-2 hidden text-black xl:block">→</span>}
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-4 lg:border-l lg:border-gold/25 lg:pl-8">
          <img src="/Home/home_footer.png" alt="Fluffy cavapoo dog wearing a bandana after a professional groom at All About Pawz" width={287} height={492} className="h-[170px] w-[150px] shrink-0 object-contain" />
          <div>
            <p className="script text-[27px] leading-[1.15]">Your pup<br />deserves this.</p>
            <Link href="/book" className="btn-dark mt-4">BOOK APPOINTMENT</Link>
          </div>
        </div>
        <div className="lg:border-l lg:border-gold/25 lg:pl-8">
          <div className="flex gap-3">
            <Mail className="mt-0.5 h-5 w-5 shrink-0 text-black" strokeWidth={1.2} />
            <div>
              <h3 className="text-[10px] font-bold tracking-[0.14em] text-ink">STAY IN THE LOOP</h3>
              <p className="mt-1 text-[11.5px] leading-[1.6] text-ink-soft">Exclusive tips, special offers,<br />and paw-some updates.</p>
            </div>
          </div>
          <NewsletterForm />
        </div>
      </section>

    </>
  )
}
