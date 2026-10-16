import type { Metadata } from "next"
import Link from "next/link"
import { PageHeader } from "@/components/site/site-chrome"
import { Divider } from "@/components/site/brand"
import { SITE_URL } from "@/lib/site-url"
import { listPublicOffers, type PublicOffer } from "@/lib/shop/offers"
import { OfferApplyButton } from "@/components/site/islands/offer-apply-button"

// ---------------------------------------------------------------------------
// /offers — the public Coupons & Promos surface (the footer's "Coupons
// and Promos" link lands here, not on /pricing). The list is read live
// from the coupon/promotion stores on every request and only ever shows
// offers a shopper can actually redeem: coded deals carry their claim
// coupon (one click attaches it to the bag — no code to remember), and
// automatic deals are labeled as applying on their own at checkout.
// Nothing is listed that the machinery can't honor, and when nothing is
// running the page says so plainly.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Offers & Promos | All About Pawz",
  description:
    "Current coupons, promos, and deals at All About Pawz — apply one to your bag in a click, no code to remember.",
  alternates: { canonical: `${SITE_URL}/offers` },
}

function endsLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (isNaN(d.getTime())) return null
  return `Ends ${d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`
}

function OfferCard({ offer }: { offer: PublicOffer }) {
  const ends = endsLabel(offer.endsAt)
  return (
    <article className="flex flex-col border border-gold/30 bg-card p-6">
      <p className="font-display text-[30px] leading-none text-gold-deep">{offer.terms}</p>
      <h2 className="mt-3 text-[15px] font-bold text-ink">{offer.name}</h2>
      {offer.detail && <p className="mt-1 text-[12px] leading-[1.6] text-ink-soft">{offer.detail}</p>}
      {ends && <p className="mt-1 text-[11px] text-ink-soft">{ends}</p>}
      <div className="mt-5 flex-1" />
      {offer.kind === "code" && offer.code ? (
        <>
          <OfferApplyButton code={offer.code} label={offer.name} />
          <p className="mt-2.5 text-[10.5px] text-ink-soft">
            Prefer to type it? Your code is <span className="font-bold tracking-[0.08em] text-ink">{offer.code}</span> — add it in your bag.
          </p>
        </>
      ) : (
        <p className="inline-flex items-center gap-1.5 self-start border border-gold/40 bg-cream-deep px-3 py-2 text-[10.5px] font-bold tracking-[0.1em] text-gold-deep">
          APPLIES AUTOMATICALLY AT CHECKOUT — NO CODE NEEDED
        </p>
      )}
    </article>
  )
}

export default async function OffersPage() {
  const offers = await listPublicOffers().catch(() => [] as PublicOffer[])

  return (
    <>
      <PageHeader n="06" label="SHOP / OFFERS & PROMOS" />
      <section className="bg-white px-6 py-16 sm:px-12 lg:px-16 lg:py-20">
        <div className="mx-auto max-w-4xl">
          <h1 className="font-display text-[42px] leading-[1.08] text-ink lg:text-[54px]">
            Offers &amp; Promos
          </h1>
          <div className="mt-4">
            <Divider />
          </div>
          <p className="mt-6 max-w-[560px] text-base leading-[1.85] text-ink-soft">
            Every deal currently running in the shop. Apply one and it attaches to your
            bag — checkout honors it automatically, no code to remember or type.
          </p>

          {offers.length > 0 ? (
            <div className="mt-10 grid gap-4 sm:grid-cols-2">
              {offers.map((o) => (
                <OfferCard key={`${o.kind}:${o.promotionId}:${o.code ?? "auto"}`} offer={o} />
              ))}
            </div>
          ) : (
            <div className="mt-10 border border-gold/30 bg-card px-6 py-10 text-center">
              <h2 className="font-display text-[24px] text-ink">No offers are running right now</h2>
              <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-[1.7] text-ink-soft">
                When a new coupon or promo lands, it shows up here first. In the meantime,
                the collection is open — and standard shipping is always complimentary.
              </p>
              <Link href="/shop" className="btn-gold mt-5 inline-flex">
                BROWSE THE COLLECTION
              </Link>
            </div>
          )}

          <p className="mt-10 text-[12px] leading-[1.7] text-ink-soft">
            Already have a code from an email or a visit?{" "}
            <Link href="/shop/bag" className="font-bold text-ink underline decoration-neutral-300 underline-offset-2 hover:decoration-black">
              Add it in your bag
            </Link>{" "}
            — one offer applies per order.
          </p>
        </div>
      </section>
    </>
  )
}
