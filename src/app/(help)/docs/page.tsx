import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  CalendarCheck,
  ShoppingBag,
  Store,
  Stethoscope,
  Scissors,
  Mail,
  Code2,
  Briefcase,
  ArrowUpRight,
  Phone,
} from "lucide-react";
import { HC_CENTER_GROUPS, hcViewData } from "@/lib/help-center/data";
import { HCSidebar } from "@/components/help-center/sidebar";
import { HCBreadcrumb, HCSectionGrid } from "@/components/help-center/views";
import { NavLink } from "@/components/help-center/nav-link";

export const metadata: Metadata = {
  title: "Help Center | All About Pawz",
  description:
    "How-to guides, policies and support: shopping and orders, bookings, selling, partnerships and legal terms.",
  alternates: { canonical: `/docs` },
};

const START_CARDS = [
  {
    Icon: ShoppingBag,
    label: "Shopping & Orders",
    blurb: "Buy, pay, track a delivery and make a return.",
    href: "/docs/help/public-website",
  },
  {
    Icon: CalendarCheck,
    label: "Book an Appointment",
    blurb: "Schedule a groom, pick a service, arrive prepared.",
    href: "/book",
  },
  {
    Icon: Store,
    label: "Sell on Pawz",
    blurb: "List products, manage the storefront and get paid.",
    href: "/docs/help/seller-center",
  },
  {
    Icon: Stethoscope,
    label: "Vet & Pharmacy Partners",
    blurb: "Partner terms for veterinary and pharmacy teams.",
    href: "/docs/legal/vet-pharmacy",
  },
  {
    Icon: Scissors,
    label: "Groomer Services",
    blurb: "Grooming services help for pet services partners.",
    href: "/docs/help/groomer-services",
  },
  {
    Icon: Mail,
    label: "Contact Us",
    blurb: "Phone, email and the message form: every route to a human.",
    href: "/docs/help/contact/contact-us",
  },
] as const;

const PORTAL_CARDS = [
  {
    Icon: Code2,
    tag: "For integrators",
    title: "Developer Platform",
    blurb:
      "Public APIs, integration guides and legal terms for third parties building on Pawz Shop: its own portal, its own design.",
    href: "/developers",
    cta: "Open the Developer Platform",
  },
  {
    Icon: Briefcase,
    tag: "For the team",
    title: "Staff Operations",
    blurb:
      "Back-of-house guides for the All About Pawz team: POS, CRM, accounting, settings, CMS and AI operations.",
    href: "/docs/staff",
    cta: "Open Staff Operations",
  },
] as const;

export default async function HelpCenterHome({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string }>;
}) {
  // Backward compatibility: the old domain tabs linked /docs?domain=…
  const sp = await searchParams;
  if (typeof sp?.domain === "string" && sp.domain) {
    const target =
      sp.domain === "api" || sp.domain === "developers"
        ? "/developers"
        : sp.domain === "operations"
          ? "/docs/staff"
          : `/docs/${sp.domain}`;
    redirect(target);
  }

  const view = hcViewData("public");
  const groups = HC_CENTER_GROUPS.public;
  const helpSections = view.sections.filter((s) => s.domainSlug === "help");
  const legalSections = view.sections.filter((s) => s.domainSlug === "legal");
  const totalPublic = view.articles.length;

  return (
    <main className="w-full px-6 py-10 lg:px-10">
      <HCBreadcrumb items={[{ label: "Home", href: "/" }, { label: "Help Center" }]} />

      {/* Heading */}
      <div className="mt-6 max-w-3xl">
        <h1 className="text-5xl leading-[0.95] text-foreground sm:text-6xl">Help Center</h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
          How-to guides, policies and support for the shop, bookings,
          partnerships and everything in between. Search above, browse the
          sidebar, or start below.
        </p>
        <p className="mt-2 text-xs uppercase tracking-widest text-muted-foreground">
          {totalPublic} guides and policies
        </p>
      </div>

      {/* Sidebar + content: full bleed, the grids run to the edge */}
      <div className="mt-10 grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <HCSidebar groups={groups} sections={view.sections} articles={view.articles} />

        <div className="min-w-0">
          {/* Start here */}
          <h2 className="hc-display text-3xl tracking-wide text-foreground">Start here</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {START_CARDS.map((card) => (
              <NavLink
                key={card.href}
                href={card.href}
                className="group flex flex-col gap-3 border border-border bg-card p-6 transition-colors hover:border-accent/50 hover:bg-secondary"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-sm border border-border bg-background text-accent">
                  <card.Icon className="h-5 w-5" strokeWidth={1.6} />
                </span>
                <span className="hc-display text-xl tracking-wide text-foreground">{card.label}</span>
                <span className="text-sm leading-relaxed text-muted-foreground">{card.blurb}</span>
              </NavLink>
            ))}
          </div>

          {/* Help Guides sections */}
          <h2 className="hc-display mt-12 text-3xl tracking-wide text-foreground">Help Guides</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            How-to guides, by what you are trying to do.
          </p>
          <div className="mt-5">
            <HCSectionGrid sections={helpSections} articles={view.articles} />
          </div>

          {/* Legal sections */}
          <h2 className="hc-display mt-12 text-3xl tracking-wide text-foreground">Legal &amp; Policies</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Binding, versioned policies by audience.
          </p>
          <div className="mt-5">
            <HCSectionGrid sections={legalSections} articles={view.articles} />
          </div>

          {/* Support strip */}
          <h2 className="hc-display mt-12 text-3xl tracking-wide text-foreground">Support</h2>
          <div className="mt-5 grid gap-4 border border-border bg-card p-6 sm:grid-cols-3">
            <a href="tel:+19017221114" className="group flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-sm border border-border bg-background text-accent">
                <Phone className="h-5 w-5" strokeWidth={1.6} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground group-hover:text-accent">
                  (901) 722-1114
                </span>
                <span className="block text-xs uppercase tracking-widest text-muted-foreground">
                  During salon hours
                </span>
              </span>
            </a>
            <a href="mailto:support@aapawz.com" className="group flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-sm border border-border bg-background text-accent">
                <Mail className="h-5 w-5" strokeWidth={1.6} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-foreground group-hover:text-accent">
                  support@aapawz.com
                </span>
                <span className="block text-xs uppercase tracking-widest text-muted-foreground">
                  Replies in one business day
                </span>
              </span>
            </a>
            <NavLink href="/docs/help/contact/contact-us" className="group flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-sm border border-border bg-background text-accent">
                <CalendarCheck className="h-5 w-5" strokeWidth={1.6} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground group-hover:text-accent">
                  Send a message
                </span>
                <span className="block text-xs uppercase tracking-widest text-muted-foreground">
                  The contact form
                </span>
              </span>
            </NavLink>
          </div>

          {/* Portal cards: the separated audiences */}
          <h2 className="hc-display mt-12 text-3xl tracking-wide text-foreground">Portals</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            The developer and staff surfaces live in their own portals, with
            their own navigation.
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {PORTAL_CARDS.map((card) => (
              <NavLink
                key={card.href}
                href={card.href}
                className="group relative flex flex-col overflow-hidden bg-ink p-6 text-on-dark transition-colors"
              >
                <span className="pointer-events-none absolute -bottom-12 -right-8 h-40 w-40 rounded-full bg-accent/25 blur-3xl" />
                <span className="relative flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
                  <card.Icon className="h-4 w-4" strokeWidth={1.6} /> {card.tag}
                </span>
                <span className="hc-display relative mt-4 text-2xl tracking-wide">{card.title}</span>
                <span className="relative mt-2 text-sm leading-relaxed text-on-dark-muted">{card.blurb}</span>
                <span className="relative mt-5 flex items-center gap-1.5 text-sm font-semibold text-accent">
                  {card.cta} <ArrowUpRight className="h-4 w-4" />
                </span>
              </NavLink>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
