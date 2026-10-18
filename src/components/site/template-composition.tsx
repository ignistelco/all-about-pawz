import Link from "next/link"
import type { SiteTenant } from "@/lib/site-tenant-shared"
import type { SiteTemplate, TemplateBlock } from "@/lib/site-templates"
import { HomeHeroCopy, HomeHeroSubtitle, HomeTestimonial } from "@/components/site/islands/home-islands"
import { FeaturedServicesGrid } from "@/components/site/islands/featured-services-grid"
import { HomePawzsly } from "@/components/site/islands/home-pawzsly"
import { GalleryGrid } from "@/components/site/islands/gallery-grid"
import { BookingEntryCard } from "@/components/site/islands/booking-entry-cards"
import { LandingAppointmentModal } from "@/components/site/islands/landing-appointment-modal"

// ---------------------------------------------------------------------------
// Generic composition renderer for CUSTOM (admin-authored) templates.
//
// A custom template is an ordered list of blocks chosen in the Template
// Builder; this component renders those blocks, in order, from the
// site's existing islands/sections — the same building blocks the code
// templates compose by hand. Every block renders complete with zero
// CMS rows (islands carry built-in defaults or render nothing), and a
// block's heading/eyebrow/body overrides (the builder's content
// fields) replace the default copy where the block supports them.
//
// Deliberately NO commerce blocks exist in the vocabulary: the shop is
// a master-tenant offering and franchise sites never carry it.
// ---------------------------------------------------------------------------

function BlockSection({
  tenant,
  block,
  primary,
}: {
  tenant: SiteTenant
  block: TemplateBlock
  primary: string
}) {
  const headingFont = tenant.brandFont ? { fontFamily: tenant.brandFont } : undefined

  switch (block.block) {
    case "hero":
      return (
        <section className="border-b border-neutral-200 bg-white px-6 pb-14 pt-16 text-center lg:px-12" style={{ borderTop: `4px solid ${primary}` }}>
          <p className="eyebrow" style={{ color: primary }}>{block.eyebrow || tenant.name.toUpperCase()}</p>
          <div className="flex flex-col items-center" style={headingFont}>
            {block.heading ? (
              <h1 className="mt-3 max-w-3xl font-display text-[34px] leading-[1.12] text-ink lg:text-[44px]">{block.heading}</h1>
            ) : (
              <HomeHeroCopy />
            )}
          </div>
          <div className="mt-4 flex flex-col items-center text-center">
            {block.body ? (
              <p className="max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">{block.body}</p>
            ) : (
              <HomeHeroSubtitle />
            )}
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
      )

    case "services":
      return (
        <section className="bg-ink px-8 py-12 lg:px-12">
          <div className="mb-8 text-center">
            <p className="eyebrow-dark">{block.eyebrow || "OUR SERVICES"}</p>
            <h2 className="mt-3 font-display text-[28px] leading-[1.18] text-on-dark" style={headingFont}>
              {block.heading || "Every Pup. Every Breed. Every Detail."}
            </h2>
            {block.body && <p className="mx-auto mt-3 max-w-xl text-[12.5px] leading-relaxed text-on-dark-muted">{block.body}</p>}
          </div>
          <FeaturedServicesGrid />
        </section>
      )

    case "difference":
      return (
        <section className="bg-white px-8 py-14 lg:px-12">
          <div className="mx-auto max-w-3xl text-center">
            <p className="eyebrow" style={{ color: primary }}>{block.eyebrow || "MORE THAN GROOMING"}</p>
            <h2 className="mt-3 font-display text-[30px] leading-[1.15] text-ink" style={headingFont}>
              {block.heading || "It's the Pawzitive Difference."}
            </h2>
            <p className="mx-auto mt-4 max-w-[520px] text-[13px] leading-[1.8] text-ink-soft">
              {block.body ||
                "We treat every pup like our own and every parent like family. That's why our clients stay with us and refer their friends."}
            </p>
          </div>
        </section>
      )

    case "testimonial":
      return (
        <section className="bg-white px-8 py-6 lg:px-12">
          {block.heading && (
            <h2 className="mb-4 text-center font-display text-[24px] text-ink" style={headingFont}>{block.heading}</h2>
          )}
          <HomeTestimonial />
        </section>
      )

    case "pawzsly":
      return <HomePawzsly />

    case "gallery":
      return (
        <section className="bg-white px-4 py-10 lg:px-12">
          <div className="mx-auto max-w-7xl">
            <h2 className="text-center font-display text-[24px] text-ink" style={headingFont}>
              {block.heading || "From the salon floor"}
            </h2>
            <GalleryGrid />
          </div>
        </section>
      )

    case "booking":
      return (
        <section className="bg-white px-8 py-12 lg:px-12">
          <div className="mx-auto max-w-4xl space-y-10">
            {block.heading && (
              <h2 className="text-center font-display text-[26px] text-ink" style={headingFont}>{block.heading}</h2>
            )}
            <BookingEntryCard type="appointment" />
            <BookingEntryCard type="consultation" />
          </div>
        </section>
      )

    case "contact":
      return (
        <section className="border-t border-neutral-200 bg-white px-8 py-12 text-center lg:px-12">
          <p className="eyebrow" style={{ color: primary }}>{block.eyebrow || "VISIT US"}</p>
          <h2 className="mt-3 font-display text-[26px] text-ink" style={headingFont}>{block.heading || tenant.name}</h2>
          {(tenant.supportPhone || tenant.supportEmail) && (
            <p className="mt-3 text-[13px] leading-[1.8] text-ink-soft">
              {tenant.supportPhone}
              {tenant.supportPhone && tenant.supportEmail ? " · " : ""}
              {tenant.supportEmail}
            </p>
          )}
          {block.body && <p className="mx-auto mt-2 max-w-md text-[12.5px] leading-relaxed text-ink-soft">{block.body}</p>}
        </section>
      )

    case "cta":
      return (
        <section className="px-8 py-14 text-center lg:px-12" style={{ backgroundColor: primary }}>
          <h2 className="font-display text-[28px] leading-[1.15] text-white" style={headingFont}>
            {block.heading || "Ready when you are."}
          </h2>
          {block.body && <p className="mx-auto mt-3 max-w-md text-[13px] leading-relaxed text-white/85">{block.body}</p>}
          <div className="mt-7">
            <Link href="/book/appointment" className="btn-gold">BOOK APPOINTMENT</Link>
          </div>
        </section>
      )

    default:
      return null
  }
}

export default function TemplateComposition({
  tenant,
  template,
  blocks: blocksOverride,
}: {
  tenant: SiteTenant
  template: SiteTemplate
  /** Render THIS block list instead of the template's own — the
   *  multi-page path: one page's composition of a multi-page template.
   *  Omitted, the template's (home-mirrored) blocks render, which is
   *  the legacy single-composition behavior. */
  blocks?: TemplateBlock[]
}) {
  const primary = tenant.primaryColor || "oklch(0.64 0.088 66)"
  const blocks = blocksOverride ?? template.blocks ?? []
  return (
    <article className="bg-white">
      <LandingAppointmentModal />
      {blocks.length === 0 ? (
        // A published template with no blocks still renders a complete,
        // honest page: hero + booking + contact from the tenant's facts.
        <>
          <BlockSection tenant={tenant} primary={primary} block={{ block: "hero" }} />
          <BlockSection tenant={tenant} primary={primary} block={{ block: "booking" }} />
          <BlockSection tenant={tenant} primary={primary} block={{ block: "contact" }} />
        </>
      ) : (
        blocks.map((b, i) => <BlockSection key={`${b.block}-${i}`} tenant={tenant} primary={primary} block={b} />)
      )}
    </article>
  )
}
