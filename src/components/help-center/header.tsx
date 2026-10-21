"use client";

// Help Center header — a BAND inside the global site chrome (owner ruling
// 2026-10-19: the Help Center shares the site chrome — the global left
// hamburger drawer, the account icon and bag, and the global footer —
// exactly like every other page). The band renders through DesignChrome's
// subNav slot, under the header, the same way /shop carries its department
// row.
//
// Owner rulings honored here (2026-10-20):
//   - NO brand wordmark in the band — the global header logo above is the
//     ONE logo. The band starts with the category nav.
//   - NO second search box — the global header's ⌘K search panel is the one
//     search. The band carries only the mega-menu nav and the Book CTA.
//
// The band keeps the Help Center's own ways:
//   - The mega-menu pattern from the reference repo: the category items
//     (Help Guides, Legal & Policies) open full-width hover mega panels —
//     intro rail, three columns of icon'd leaves, ink promo panel. NOT
//     dropdowns.
//   - Owner ruling honored inside the panels: they never fill the page and
//     never try to fit every category. One bounded row of columns, five
//     links per column, and every column ends in a "See all" link to its
//     category landing page — the full lists live on the landing pages.
//   - Support keeps a compact two-link dropdown (utility links, not
//     categories); Developers links straight to its own surface.
//   - Mobile: NO second hamburger — the global chrome's drawer is the one
//     true mobile nav. The band carries a scrollable domain row only.

import { useMemo, createElement } from "react";
import {
  ChevronDown,
  CalendarCheck,
  ArrowRight,
  ArrowUpRight,
  Megaphone,
  ScrollText,
  FileText,
  BookOpen,
  Users,
  ShoppingBag,
  Store,
  Globe,
  Share2,
  Link2,
  BarChart3,
  Wallet,
  Ticket,
  Sparkle,
  Scissors,
  GraduationCap,
  Stethoscope,
  Building2,
  LifeBuoy,
  type LucideIcon,
} from "lucide-react";
import type { HCArticleMeta, HCSectionMeta } from "@/lib/help-center/data";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref, hcSectionHref, audienceLabel } from "@/components/help-center/text";

// ---------------------------------------------------------------------------
// Deterministic leaf iconography (the reference's iconFor hash pattern).
// ---------------------------------------------------------------------------

const ICONS: LucideIcon[] = [
  FileText,
  BookOpen,
  Users,
  ScrollText,
  ShoppingBag,
  Store,
  Globe,
  Share2,
  Megaphone,
  Link2,
  BarChart3,
  Wallet,
  Ticket,
  Sparkle,
  Scissors,
  GraduationCap,
  Stethoscope,
  Building2,
  LifeBuoy,
];

function iconFor(key: string): LucideIcon {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return ICONS[h % ICONS.length] ?? FileText;
}

// ---------------------------------------------------------------------------
// Menu model
// ---------------------------------------------------------------------------

interface MegaLeaf {
  label: string;
  href: string;
  hint: string;
}

interface MegaColumn {
  label: string;
  href: string;
  count: number;
  leaves: MegaLeaf[];
}

interface MegaItem {
  label: string;
  href: string;
  blurb: string;
  columns: MegaColumn[];
  promo: "contact" | "legal";
}

/** Column budget — the owner's ruling: never fill the page, never try to
 *  fit every category. Three columns per panel, five leaves per column,
 *  "See all" carries the rest on the category landing page. */
const PANEL_COLUMNS = 3;
const PANEL_LEAVES = 5;

function buildMega(
  sections: HCSectionMeta[],
  articles: HCArticleMeta[],
  domainSlug: string,
  label: string,
  href: string,
  blurb: string,
  promo: MegaItem["promo"],
): MegaItem {
  const columns: MegaColumn[] = sections
    .filter((s) => s.domainSlug === domainSlug)
    .slice(0, PANEL_COLUMNS)
    .map((s) => {
      const inSection = articles.filter((a) => a.domainSlug === s.domainSlug && a.sectionSlug === s.slug);
      return {
        label: s.title,
        href: hcSectionHref(s.domainSlug, s.slug),
        count: inSection.length,
        leaves: inSection.slice(0, PANEL_LEAVES).map((a) => ({
          label: a.title,
          href: hcArticleHref(a),
          hint: audienceLabel(a.audience),
        })),
      };
    });
  return { label, href, blurb, columns, promo };
}

const SUPPORT_LINKS = [
  { label: "Contact Us", href: "/docs/help/contact/contact-us", hint: "Phone, email and the message form" },
  { label: "Book an Appointment", href: "/book", hint: "The booking wizard" },
];

// ---------------------------------------------------------------------------
// Mega panel (the reference layout: intro rail + link columns + ink promo)
// ---------------------------------------------------------------------------

function MegaLeafLink({ leaf }: { leaf: MegaLeaf }) {
  const Icon = iconFor(leaf.href);
  return (
    <li>
      <NavLink
        href={leaf.href}
        className="group/item -mx-2 flex items-start gap-3 rounded-sm px-2 py-2 transition-colors hover:bg-secondary"
      >
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-card text-muted-foreground transition-colors group-hover/item:border-accent group-hover/item:text-accent">
          {createElement(Icon, { className: "h-4 w-4", strokeWidth: 1.6 })}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold leading-tight text-foreground">
            {leaf.label}
          </span>
          <span className="mt-0.5 block truncate text-xs leading-tight text-muted-foreground">
            {leaf.hint}
          </span>
        </span>
      </NavLink>
    </li>
  );
}

function PromoPanel({ kind }: { kind: MegaItem["promo"] }) {
  if (kind === "contact") {
    return (
      <div className="relative overflow-hidden bg-ink px-8 py-8 text-on-dark lg:col-start-5">
        <div className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />
        <div className="relative">
          <p className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
            <Megaphone className="h-4 w-4" /> Talk to the team
          </p>
          <h4 className="hc-display mt-4 text-2xl leading-[1.15]">
            Still stuck? A human answers.
          </h4>
          <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
            Call (901) 722-1114 during business hours, or send the team a message:
            replies land within one business day.
          </p>
          <NavLink
            href="/docs/help/contact/contact-us"
            className="mt-6 flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
          >
            Contact us <ArrowUpRight className="h-4 w-4" />
          </NavLink>
          <NavLink
            href="/book"
            className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-on-dark-muted hover:text-accent"
          >
            Book an appointment <ArrowRight className="h-4 w-4" />
          </NavLink>
        </div>
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden bg-ink px-8 py-8 text-on-dark lg:col-start-5">
      <div className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />
      <div className="relative">
        <p className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
          <ScrollText className="h-4 w-4" /> The instruments
        </p>
        <h4 className="hc-display mt-4 text-2xl leading-[1.15]">
          Binding, versioned, by audience.
        </h4>
        <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
          Terms, privacy, safety and regulatory policies: every instrument
          states its audience, effective version and appeal path.
        </p>
        <span className="mt-5 inline-block border border-accent/50 px-3 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-accent">
          Versioned corpus
        </span>
        <NavLink
          href="/docs/legal"
          className="mt-5 flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
        >
          Browse every policy <ArrowRight className="h-4 w-4" />
        </NavLink>
      </div>
    </div>
  );
}

function MegaPanel({ item }: { item: MegaItem }) {
  if (!item.columns.length) return null;
  return (
    <div className="invisible absolute left-0 right-0 top-full z-50 translate-y-1 opacity-0 transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100">
      <div className="w-full border-t border-border bg-popover shadow-[0_24px_60px_-30px_rgba(23,25,28,0.35)]">
        <div className="grid grid-cols-1 lg:grid-cols-[19rem_repeat(3,minmax(0,1fr))_20rem]">
          {/* Intro rail — pinned to column 1. */}
          <div className="border-r border-border bg-card px-8 py-8 lg:col-start-1">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
              {item.label} overview
            </p>
            <h3 className="hc-display mt-3 text-3xl leading-[1.1] text-foreground">
              {item.label}
            </h3>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">
              {item.blurb}
            </p>
            <NavLink
              href={item.href}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
            >
              Explore {item.label} <ArrowRight className="h-4 w-4" />
            </NavLink>
          </div>

          {/* Link columns — one bounded row; each ends in See all. */}
          {item.columns.map((col) => (
            <div key={col.href} className="border-r border-border px-7 py-8">
              <NavLink
                href={col.href}
                className="group/head flex items-center justify-between gap-3 border-b border-border pb-4 text-sm font-semibold text-foreground"
              >
                <span className="truncate">{col.label}</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover/head:text-accent" />
              </NavLink>
              <ul className="mt-4 space-y-1">
                {col.leaves.map((leaf) => (
                  <MegaLeafLink key={leaf.href} leaf={leaf} />
                ))}
                {col.count > col.leaves.length && (
                  <li className="mt-2 pl-1">
                    <NavLink
                      href={col.href}
                      className="group/see inline-flex items-center gap-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-accent hover:underline"
                    >
                      See all {col.count}
                      <ArrowRight className="h-3 w-3 transition-transform group-hover/see:translate-x-0.5" />
                    </NavLink>
                  </li>
                )}
              </ul>
            </div>
          ))}

          {/* Ink promo panel — pinned to column 5. */}
          <PromoPanel kind={item.promo} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Support dropdown (two utility links — not a category surface)
// ---------------------------------------------------------------------------

function SupportDropdown() {
  return (
    <div className="invisible absolute left-0 top-full z-50 -translate-y-1 pt-2 opacity-0 transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100">
      <div className="w-80 border border-border bg-popover shadow-[0_18px_40px_-24px_rgba(23,25,28,0.35)]">
        <ul className="py-1.5">
          {SUPPORT_LINKS.map((link) => (
            <li key={link.href}>
              <NavLink
                href={link.href}
                className="flex items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-secondary"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground">
                    {link.label}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">{link.hint}</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40" />
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header — the Help Center band inside the global site chrome
// ---------------------------------------------------------------------------

const MOBILE_DOMAINS: { label: string; href: string }[] = [
  { label: "Help Guides", href: "/docs/help" },
  { label: "Legal & Policies", href: "/docs/legal" },
  { label: "Support", href: "/docs/help/contact/contact-us" },
  { label: "Developers", href: "/developers" },
];

export function HelpCenterHeader({
  sections,
  articles,
}: {
  sections: HCSectionMeta[];
  articles: HCArticleMeta[];
}) {
  const mega = useMemo(
    () => [
      buildMega(
        sections,
        articles,
        "help",
        "Help Guides",
        "/docs/help",
        "Operational help for every public audience: the shop, the portals and bookings.",
        "contact",
      ),
      buildMega(
        sections,
        articles,
        "legal",
        "Legal & Policies",
        "/docs/legal",
        "Binding, versioned policies by audience: terms, privacy, safety and regulatory instruments.",
        "legal",
      ),
    ],
    [sections, articles],
  );

  return (
    // Not sticky by itself: the band renders inside the global chrome's
    // header block (DesignChrome subNav), directly under the header, so it
    // travels with it. hc-scope resolves to the site's global palette
    // (white ground, ink, teal accent) and fonts (Inter body, Georgia
    // display) — the same design language as the front page.
    <header className="hc-scope relative border-b border-border bg-background">
      {/* Desktop (lg+) — one row: the mega-menu nav and the Book CTA. No
          wordmark (the global header logo above is the ONE logo) and no
          search box (the global header's ⌘K search is the ONE search). */}
      <div className="hidden w-full items-center gap-6 px-6 py-3 lg:flex lg:gap-8 lg:px-10">
        <nav className="flex flex-1 items-center gap-7" aria-label="Help Center sections">
          {mega.map((item) => (
            <div key={item.label} className="group static">
              <NavLink
                href={item.href}
                className="block py-4 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:text-accent"
                activeProps={{ className: "text-accent" }}
              >
                {item.label}
              </NavLink>
              <MegaPanel item={item} />
            </div>
          ))}
          <div className="group relative">
            <NavLink
              href="/docs/help/contact/contact-us"
              className="flex items-center gap-1.5 py-4 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:text-accent"
            >
              Support
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/60" />
            </NavLink>
            <SupportDropdown />
          </div>
          <NavLink
            href="/developers"
            className="py-4 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:text-accent"
          >
            Developers
          </NavLink>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <NavLink
            href="/book"
            className="flex items-center gap-2 bg-accent px-4 py-2 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent-foreground transition-colors hover:bg-accent/90"
          >
            <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
            Book
          </NavLink>
        </div>
      </div>

      {/* Mobile — the global chrome's hamburger drawer is the one true
          mobile navigation now, and the global search panel is the one
          search; the band carries only a scrollable domain row. */}
      <nav
        className="hc-scroll flex items-center gap-5 overflow-x-auto border-t border-border px-4 py-2.5 lg:hidden"
        aria-label="Help Center sections"
      >
        {MOBILE_DOMAINS.map((d) => (
          <NavLink
            key={d.href}
            href={d.href}
            className="whitespace-nowrap text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-accent"
            activeProps={{ className: "text-accent" }}
          >
            {d.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
