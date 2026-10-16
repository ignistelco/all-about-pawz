import type { Metadata } from "next"
import Link from "next/link"
import { Check, X, PawPrint, Percent, Repeat, Truck, CalendarCheck } from "lucide-react"
import { PageHeader } from "@/components/site/site-chrome"
import { Divider } from "@/components/site/brand"
import { SITE_URL } from "@/lib/site-url"
import { listBathClubPlans, type BathClubPlan } from "@/lib/subscriptions"
import { clubPrices } from "@/lib/shipping-club"
import { ShippingClubJoin } from "@/components/site/islands/shipping-club-join"

// ---------------------------------------------------------------------------
// /subscriptions — the public memberships page (owner order, 2026-10-15:
// a dedicated Subscriptions page; the footer's "Subscription Perks" lands
// here, not inside the portal). Everything on this page is read live from
// the stores the memberships actually run on — Bath Club tiers from
// subscription_plans (price, weight range, includes/excludes/terms all
// catalog rows), Shipping Club prices from app_settings — so nothing
// here can promise a plan, price, or perk the platform doesn't run.
// Joining routes to the real doors: Bath Club signup + manage live in
// the portal (/customer/orders/subscriptions, backed by
// /api/subscriptions/checkout); the Shipping Club joins inline through
// its own checkout island, the same one /free-shipping carries.
// ---------------------------------------------------------------------------

export const revalidate = 300

export const metadata: Metadata = {
  title: "Subscriptions & Memberships | All About Pawz",
  description:
    "The PAWfection Bath Club and the Free Shipping Club — All About Pawz memberships for the salon and the shop. Up to 4 baths a month, member pricing, and shipping credited back on everyday essentials.",
  alternates: { canonical: `${SITE_URL}/subscriptions` },
}

const money = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`

const JOIN_HREF = "/customer/orders/subscriptions"
const MANAGE_HREF = "/customer/subscriptions"
const SALON_PHONE = "(901) 722-1114"

function BathTierCard({ plan }: { plan: BathClubPlan }) {
  const annualCents = plan.monthlyPriceCents != null ? plan.monthlyPriceCents * plan.annualPrepayChargeMonths : null
  return (
    <div className="flex flex-col border border-neutral-200 bg-white p-6">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-orange-600">{plan.sizeLabel}</p>
      <p className="mt-1 text-[12px] text-neutral-500">{plan.weightRange}</p>
      {plan.monthlyPriceCents != null ? (
        <>
          <p className="mt-4 text-[30px] font-bold tabular-nums leading-none text-ink">
            {money(plan.monthlyPriceCents)}
            <span className="ml-1 text-[13px] font-semibold text-neutral-400">/mo</span>
          </p>
          <p className="mt-2 text-[12px] leading-relaxed text-neutral-500">
            {plan.visitsPerMonth} baths a month
            {annualCents != null && (
              <>
                {" "}· or {money(annualCents)}/yr prepaid — {plan.annualPrepayMonths} months for the price of{" "}
                {plan.annualPrepayChargeMonths}
              </>
            )}
          </p>
        </>
      ) : (
        <>
          <p className="mt-4 text-[22px] font-bold leading-tight text-ink">Custom quote</p>
          <p className="mt-2 text-[12px] leading-relaxed text-neutral-500">
            Call us and we&apos;ll set your XL pup up right.
          </p>
        </>
      )}
      {plan.monthlyPriceCents != null ? (
        <Link
          href={JOIN_HREF}
          className="mt-5 flex h-11 items-center justify-center bg-ink text-[11px] font-bold uppercase tracking-[0.12em] text-white transition-colors hover:bg-orange-600"
        >
          Start membership
        </Link>
      ) : (
        <a
          href="tel:+19017221114"
          className="mt-5 flex h-11 items-center justify-center border border-neutral-300 bg-white text-[11px] font-bold uppercase tracking-[0.12em] text-ink transition-colors hover:border-ink"
        >
          Call the salon
        </a>
      )}
    </div>
  )
}

export default async function SubscriptionsPage() {
  const plans = await listBathClubPlans().catch(() => [] as BathClubPlan[])
  const { monthlyCents, annualCents } = await clubPrices().catch(() => ({ monthlyCents: 999, annualCents: 9900 }))
  const featured = plans[0]

  return (
    <>
      <PageHeader n="06" label="SUBSCRIPTIONS" />

      {/* Hero */}
      <section className="bg-white px-6 py-16 sm:px-12 lg:px-16 lg:py-20">
        <div className="mx-auto max-w-6xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-orange-600">Memberships</p>
          <h1 className="mt-3 font-display text-[42px] leading-[1.08] text-ink lg:text-[54px]">
            Two clubs. A cleaner dog,<br className="hidden sm:block" /> an easier shop run.
          </h1>
          <div className="mt-4"><Divider /></div>
          <p className="mt-6 max-w-[600px] text-base leading-[1.85] text-ink-soft">
            The PAWfection Bath Club keeps your dog on a bath schedule at the salon — and unlocks
            member pricing when you book. The Free Shipping Club credits shipping back on the
            everyday essentials you reorder from the shop. Join either in minutes; manage both
            from your account.
          </p>
          <p className="mt-5 text-[13px] text-ink-soft">
            Already a member?{" "}
            <Link href={MANAGE_HREF} className="font-bold text-ink underline decoration-orange-300 underline-offset-2 hover:text-orange-600">
              Manage your subscriptions
            </Link>
          </p>
        </div>
      </section>

      {/* Bath Club */}
      <section className="border-t border-neutral-200 bg-white px-6 py-16 sm:px-12 lg:px-16">
        <div className="mx-auto max-w-6xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-orange-600">PAWfection Bath Club</p>
          <h2 className="mt-3 font-display text-[30px] leading-[1.18] text-ink sm:text-[34px]">
            One membership. A cleaner pup, every week.
          </h2>
          <p className="mt-4 max-w-xl text-[13px] leading-[1.8] text-ink-soft">
            Monthly membership — up to {featured?.visitsPerMonth ?? 4} baths a month (one per week),
            appointments required. Members also get member pricing on grooming services and free
            shipping in the shop — Bath Club includes the Free Shipping Club.
            {featured && featured.multiPetDiscountPercent > 0 &&
              ` ${featured.multiPetDiscountPercent}% off each additional membership in the same household.`}
          </p>

          {plans.length > 0 ? (
            <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((p) => (
                <BathTierCard key={p.id} plan={p} />
              ))}
            </div>
          ) : (
            <div className="mt-9 border border-neutral-200 px-6 py-10 text-center">
              <h3 className="font-display text-[22px] text-ink">Membership plans are unavailable right now</h3>
              <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-[1.7] text-ink-soft">
                Call the salon at {SALON_PHONE} and we&apos;ll set your membership up by phone.
              </p>
            </div>
          )}

          {featured && (
            <>
              <div className="mt-10 grid gap-8 border-t border-neutral-200 pt-8 lg:grid-cols-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-ink">Every visit includes</p>
                  <ul className="mt-4 space-y-2.5">
                    {featured.includes.map((item) => (
                      <li key={item} className="flex items-center gap-2.5 text-[13px] text-ink">
                        <Check className="h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-ink">Not included</p>
                  <ul className="mt-4 space-y-2.5">
                    {featured.excludes.map((item) => (
                      <li key={item} className="flex items-center gap-2.5 text-[13px] text-ink-soft">
                        <X className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-10 grid gap-4 sm:grid-cols-3">
                <div className="border border-neutral-200 bg-orange-50 p-5">
                  <PawPrint className="h-5 w-5 text-orange-600" aria-hidden="true" />
                  <p className="mt-3 text-[13px] font-bold text-ink">Pay early and save</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
                    Prepay {featured.annualPrepayMonths} months for the price of{" "}
                    {featured.annualPrepayChargeMonths} — two months free
                    {featured.annualSavingsCents != null && <> ({money(featured.annualSavingsCents)} a year on the {featured.sizeLabel} plan)</>}.
                  </p>
                </div>
                <div className="border border-neutral-200 bg-orange-50 p-5">
                  <Percent className="h-5 w-5 text-orange-600" aria-hidden="true" />
                  <p className="mt-3 text-[13px] font-bold text-ink">Multi-pet discount</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
                    {featured.multiPetDiscountPercent}% off each additional Bath Club membership
                    in the same household.
                  </p>
                </div>
                <div className="border border-neutral-200 bg-white p-5">
                  <Repeat className="h-5 w-5 text-orange-600" aria-hidden="true" />
                  <p className="mt-3 text-[13px] font-bold text-ink">Manage your membership</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
                    Pause, change plans, or cancel anytime in the portal under{" "}
                    <Link href={JOIN_HREF} className="font-semibold text-orange-600 underline underline-offset-2">
                      Subscriptions
                    </Link>
                    . Cancellation takes effect at the end of the billing cycle.
                  </p>
                </div>
              </div>

              {featured.terms.length > 0 && (
                <div className="mt-8 flex items-start gap-3 bg-neutral-100 p-4">
                  <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                  <ul className="text-[11.5px] leading-relaxed text-neutral-500">
                    {featured.terms.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Free Shipping Club */}
      <section className="border-t border-neutral-200 bg-neutral-50 px-6 py-16 sm:px-12 lg:px-16">
        <div className="mx-auto max-w-6xl">
          <div className="grid gap-10 lg:grid-cols-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-orange-600">Free Shipping Club</p>
              <h2 className="mt-3 font-display text-[30px] leading-[1.18] text-ink sm:text-[34px]">
                Free shipping on everyday essentials
              </h2>
              <p className="mt-4 max-w-[520px] text-[13px] leading-[1.8] text-ink-soft">
                Shipping is built into every shop price. Members get it credited back at checkout
                on consumables — food, treats, supplements, flea &amp; tick and litter. Beds, toys
                and gear are one-time buys and ship at the listed rate. One membership pays for
                itself in about two orders.
              </p>
              <ul className="mt-6 space-y-2 text-[13px] text-ink-soft">
                <li className="flex gap-2.5"><Truck className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" /> Credit applies automatically at checkout while your membership is active.</li>
                <li className="flex gap-2.5"><Repeat className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" /> Cancel any time from your customer portal; benefits run through the paid period.</li>
                <li className="flex gap-2.5"><PawPrint className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" /> PAWfection Bath Club members already get free shipping — no need to join twice.</li>
              </ul>
            </div>
            <div className="border border-neutral-200 bg-white p-7">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-ink">Join the club</p>
              <p className="mt-4 text-[30px] font-bold tabular-nums leading-none text-ink">
                {money(monthlyCents)}
                <span className="ml-1 text-[13px] font-semibold text-neutral-400">/mo</span>
              </p>
              <p className="mt-2 text-[12px] leading-relaxed text-neutral-500">
                or {money(annualCents)} a year.
              </p>
              <ShippingClubJoin monthly={`${money(monthlyCents)}/mo`} annual={`${money(annualCents)}/yr`} />
              <p className="mt-4 text-[11.5px] leading-relaxed text-neutral-500">
                Secure checkout by Stripe. Membership renews automatically until cancelled.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Manage band */}
      <section className="bg-ink px-6 py-14 sm:px-12 lg:px-16">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6">
          <div>
            <h2 className="font-display text-[26px] leading-tight text-white">Already a member?</h2>
            <p className="mt-2 max-w-md text-[13px] leading-[1.7] text-white/70">
              Your memberships, visits, and billing live in your account — pause, change plans,
              or update payment details there.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href={MANAGE_HREF}
              className="inline-flex h-11 items-center bg-orange-600 px-6 text-[11px] font-bold uppercase tracking-[0.12em] text-white transition-colors hover:bg-orange-700"
            >
              My Subscriptions
            </Link>
            <Link
              href={JOIN_HREF}
              className="inline-flex h-11 items-center border border-white/40 px-6 text-[11px] font-bold uppercase tracking-[0.12em] text-white transition-colors hover:border-white"
            >
              Bath Club membership
            </Link>
          </div>
        </div>
      </section>
    </>
  )
}
