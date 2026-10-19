"use client";

// Help Center header: the Musicosy mega-menu pattern, adapted to the three
// centers.
//   - four top-level items (Help Guides, Legal & Policies, Developer
//     Platform, Staff Ops); each opens a full-width panel: intro rail,
//     three columns of section links with icon'd leaves, ink promo panel
//   - one search box over the whole corpus (light index): results carry
//     the center they belong to, so internal surfaces stay discoverable
//     from anywhere without living in the public nav
//   - mobile: a drawer with the same tree, flattened two columns per group

import { useMemo, useRef, useState, useEffect, createElement } from "react";
import {
  Menu,
  X,
  ArrowRight,
  ArrowUpRight,
  Search,
  CalendarCheck,
  Megaphone,
  Terminal,
  Briefcase,
  FileText,
  BookOpen,
  Users,
  ScrollText,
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
import type { HCArticleMeta } from "@/lib/help-center/data";
import { articleMode } from "@/lib/help-center/data";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref, hcSectionHref } from "@/components/help-center/text";
import { cn } from "@/lib/utils";

// Deterministic leaf icons (Musicosy's iconFor hash pattern).
const ICONS: LucideIcon[] = [
  FileText, BookOpen, Users, ScrollText, ShoppingBag, Store, Globe, Share2,
  Megaphone, Link2, BarChart3, Wallet, Ticket, Sparkle, Scissors,
  GraduationCap, Stethoscope, Building2, LifeBuoy,
];

function iconFor(key: string): LucideIcon {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return ICONS[h % ICONS.length] ?? FileText;
}

const MODE_BADGE: Record<string, { label: string; className: string }> = {
  public: { label: "Guide", className: "border-accent/40 text-accent" },
  developer: { label: "Dev", className: "border-ink/30 text-foreground" },
  staff: { label: "Staff", className: "border-ink/30 text-foreground" },
};

interface MenuColumn {
  label: string;
  href: string;
  leaves: { label: string; href: string; group: string }[];
}

interface MenuItem {
  label: string;
  href: string;
  blurb: string;
  columns: MenuColumn[];
  promo: "contact" | "legal" | "developer" | "staff";
}

function MegaItem({ node, group }: { node: { label: string; href: string; group: string } }) {
  const Icon = iconFor(node.href);
  return (
    <li>
      <NavLink
        href={node.href}
        className="group/item -mx-2 flex items-start gap-3 rounded-sm px-2 py-2 transition-colors hover:bg-secondary"
      >
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-card text-muted-foreground transition-colors group-hover/item:border-accent group-hover/item:text-accent">
          {createElement(Icon, { className: "h-4 w-4", strokeWidth: 1.6 })}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold leading-tight text-foreground">
            {node.label}
          </span>
          <span className="mt-0.5 block truncate text-xs leading-tight text-muted-foreground">
            {group}
          </span>
        </span>
      </NavLink>
    </li>
  );
}

function PromoPanel({ kind }: { kind: MenuItem["promo"] }) {
  if (kind === "contact") {
    return (
      <div className="relative overflow-hidden bg-ink px-8 py-9 text-on-dark lg:col-start-5 lg:row-start-1 lg:row-span-2">
        <div className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />
        <div className="relative">
          <p className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
            <Megaphone className="h-4 w-4" /> Talk to the salon
          </p>
          <h4 className="hc-display mt-4 text-2xl leading-[1.1] tracking-wide">
            Still stuck? A human answers.
          </h4>
          <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
            Call (901) 722-1114 during salon hours, or send the team a message:
            replies land within one business day.
          </p>
          <NavLink
            href="/docs/help/public-website/contact-us"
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
  if (kind === "legal") {
    return (
      <div className="relative overflow-hidden bg-ink px-8 py-9 text-on-dark lg:col-start-5 lg:row-start-1 lg:row-span-2">
        <div className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />
        <div className="relative">
          <p className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
            <ScrollText className="h-4 w-4" /> The instruments
          </p>
          <h4 className="hc-display mt-4 text-2xl leading-[1.1] tracking-wide">
            Binding, versioned, by audience.
          </h4>
          <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
            Terms, privacy, safety and regulatory policies: every instrument
            states its audience, effective version and appeal path.
          </p>
          <span className="mt-6 inline-block border border-accent/50 px-3 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-accent">
            Versioned corpus
          </span>
          <NavLink
            href="/docs/legal"
            className="mt-6 flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
          >
            Browse every policy <ArrowRight className="h-4 w-4" />
          </NavLink>
        </div>
      </div>
    );
  }
  if (kind === "developer") {
    return (
      <div className="relative overflow-hidden bg-ink px-8 py-9 text-on-dark lg:col-start-5 lg:row-start-1 lg:row-span-2">
        <div className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />
        <div className="relative">
          <p className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
            <Terminal className="h-4 w-4" /> Quick start
          </p>
          <h4 className="hc-display mt-4 text-2xl leading-[1.1] tracking-wide">
            Build on Pawz Shop.
          </h4>
          <pre className="mt-4 overflow-x-auto rounded-sm border border-on-dark-muted/20 bg-black/30 p-3 font-mono text-[11.5px] leading-relaxed text-on-dark-muted">
            <code>{`curl https://api.aapawz.com/v1/catalog \\
  -H "Authorization: Bearer $PAWZ_KEY"`}</code>
          </pre>
          <NavLink
            href="/docs/developers"
            className="mt-5 flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
          >
            Get API keys <ArrowUpRight className="h-4 w-4" />
          </NavLink>
        </div>
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden bg-ink px-8 py-9 text-on-dark lg:col-start-5 lg:row-start-1 lg:row-span-2">
      <div className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />
      <div className="relative">
        <p className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
          <Briefcase className="h-4 w-4" /> Employees only
        </p>
        <h4 className="hc-display mt-4 text-2xl leading-[1.1] tracking-wide">
          Back-of-house, front and center.
        </h4>
        <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
          POS, CRM, accounting, settings, CMS and AI operations guides for the
          All About Pawz team.
        </p>
        <NavLink
          href="/employee"
          className="mt-6 flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
        >
          Sign in via the Employee Portal <ArrowUpRight className="h-4 w-4" />
        </NavLink>
      </div>
    </div>
  );
}

function MegaPanel({ item }: { item: MenuItem }) {
  if (!item.columns.length) return null;
  const groups = item.columns.slice(0, 6);
  return (
    <div className="invisible absolute left-0 right-0 top-full z-50 translate-y-1 opacity-0 transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
      <div className="w-full border-t border-border bg-popover shadow-[0_24px_60px_-30px_oklch(0.2_0.01_60/0.55)]">
        <div className="grid grid-cols-1 lg:grid-cols-[19rem_repeat(3,minmax(0,1fr))_20rem] lg:grid-rows-2">
          {/* Intro rail: pinned to col 1, spans both rows */}
          <div className="border-r border-border bg-card px-8 py-9 lg:col-start-1 lg:row-start-1 lg:row-span-2">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
              {item.label} overview
            </p>
            <h3 className="hc-display mt-4 text-3xl leading-[1.05] tracking-wide text-foreground">
              {item.label}
            </h3>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">{item.blurb}</p>
            <NavLink
              href={item.href}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
            >
              Explore {item.label} <ArrowRight className="h-4 w-4" />
            </NavLink>
          </div>

          {/* Columns: up to six section groups, three per row */}
          {groups.map((child) => (
            <div key={child.href} className="border-r border-border px-7 py-9">
              <NavLink
                href={child.href}
                className="group/head flex items-center justify-between gap-3 border-b border-border pb-4 text-sm font-semibold text-foreground"
              >
                <span className="truncate">{child.label}</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover/head:text-accent" />
              </NavLink>
              <ul className="mt-4 space-y-1">
                {child.leaves.slice(0, 6).map((leaf) => (
                  <MegaItem key={leaf.href} node={leaf} group={child.label} />
                ))}
              </ul>
            </div>
          ))}

          <PromoPanel kind={item.promo} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

function HeaderSearch({ index }: { index: HCArticleMeta[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (q.length < 2) return [];
    const out: HCArticleMeta[] = [];
    for (const a of index) {
      const hay = `${a.title} ${a.number} ${a.sectionTitle}`.toLowerCase();
      if (hay.includes(q)) out.push(a);
      if (out.length >= 8) break;
    }
    return out;
  }, [q, index]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  return (
    <div ref={boxRef} className="relative hidden w-56 xl:w-72 lg:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
          }
          if (e.key === "Enter" && results[0]) {
            window.location.assign(hcArticleHref(results[0]));
          }
        }}
        placeholder="Search 523 guides and policies"
        aria-label="Search the Help Center"
        className="h-8 w-full rounded-none border border-border bg-card pl-9 pr-3 text-[13px] text-foreground placeholder:text-muted-foreground/60 focus:border-accent focus:outline-none"
      />
      {open && q.length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 border border-border bg-popover shadow-[0_24px_60px_-30px_oklch(0.2_0.01_60/0.5)]">
          {results.length === 0 ? (
            <p className="px-4 py-5 text-sm text-muted-foreground">
              Nothing matches &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {results.map((a) => {
                const badge = MODE_BADGE[articleMode(a.audience)];
                return (
                  <li key={`${a.domainSlug}/${a.slug}`}>
                    <NavLink
                      href={hcArticleHref(a)}
                      onClick={() => {
                        setOpen(false);
                        setQuery("");
                      }}
                      className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-secondary"
                    >
                      <span
                        className={cn(
                          "shrink-0 border px-1.5 py-0.5 text-[0.58rem] font-semibold uppercase tracking-[0.14em]",
                          badge.className,
                        )}
                      >
                        {badge.label}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">{a.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {a.sectionTitle}
                        </span>
                      </span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Menu model (derived from the union index)
// ---------------------------------------------------------------------------

function columnsFor(
  index: HCArticleMeta[],
  domainSlug: string,
  mode: "public" | "developer" | "staff",
  center?: "developers" | "staff",
  limit = 6,
): MenuColumn[] {
  const scoped = index.filter((a) => a.domainSlug === domainSlug && articleMode(a.audience) === mode);
  const sections = new Map<string, { label: string; href: string; leaves: MenuColumn["leaves"] }>();
  for (const a of scoped) {
    const key = `${a.domainSlug}/${a.sectionSlug}`;
    if (!sections.has(key)) {
      sections.set(key, {
        label: a.sectionTitle,
        href: hcSectionHref(a.domainSlug, a.sectionSlug, center),
        leaves: [],
      });
    }
    sections.get(key)!.leaves.push({
      label: a.title,
      href: hcArticleHref(a),
      group: a.sectionTitle,
    });
  }
  return [...sections.values()].slice(0, limit).map((s) => ({
    label: s.label,
    href: s.href,
    leaves: s.leaves,
  }));
}

function buildMenu(index: HCArticleMeta[]): MenuItem[] {
  return [
    {
      label: "Help Guides",
      href: "/docs/help",
      blurb: "Operational help for every public audience: the shop, the portals and bookings.",
      columns: columnsFor(index, "help", "public"),
      promo: "contact",
    },
    {
      label: "Legal & Policies",
      href: "/docs/legal",
      blurb: "Binding, versioned policies by audience: terms, privacy, safety and regulatory instruments.",
      columns: columnsFor(index, "legal", "public"),
      promo: "legal",
    },
    {
      label: "Developer Platform",
      href: "/docs/developers",
      blurb: "Public APIs, guides and legal terms for integrators building on Pawz Shop.",
      columns: [
        ...columnsFor(index, "api", "developer", "developers", 2),
        ...columnsFor(index, "legal", "developer", "developers", 1),
      ],
      promo: "developer",
    },
    {
      label: "Staff Ops",
      href: "/docs/staff",
      blurb: "Back-of-house guides for the All About Pawz team: POS, CRM, accounting and operations.",
      columns: columnsFor(index, "operations", "staff", "staff"),
      promo: "staff",
    },
  ];
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

export function HelpCenterHeader({ index }: { index: HCArticleMeta[] }) {
  const [open, setOpen] = useState(false);
  const [mobileQuery, setMobileQuery] = useState("");
  const menu = useMemo(() => buildMenu(index), [index]);

  const mobileResults = useMemo(() => {
    const q = mobileQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return index.filter((a) => `${a.title} ${a.sectionTitle}`.toLowerCase().includes(q)).slice(0, 8);
  }, [mobileQuery, index]);

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-7xl items-center gap-6 px-6 py-3 lg:gap-8 lg:px-10">
        <NavLink href="/" className="flex items-baseline gap-3">
          <span className="hc-display text-2xl leading-none tracking-[0.12em] text-foreground">
            ALL ABOUT <span className="text-accent">PAWZ</span>
          </span>
          <span className="hidden text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground sm:inline">
            Help Center
          </span>
        </NavLink>

        <nav className="hidden flex-1 items-center gap-7 lg:flex" aria-label="Help Center sections">
          {menu.map((node) => (
            <div key={node.href} className="group static">
              <NavLink
                href={node.href}
                className="block py-4 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:text-accent"
                activeProps={{ className: "text-accent" }}
              >
                {node.label}
              </NavLink>
              <MegaPanel item={node} />
            </div>
          ))}
        </nav>

        <div className="ml-auto hidden items-center gap-3 lg:flex">
          <HeaderSearch index={index} />
          <NavLink
            href="/book"
            className="flex items-center gap-2 bg-accent px-4 py-2 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent-foreground transition-colors hover:bg-accent/90"
          >
            <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
            Book
          </NavLink>
        </div>

        <button
          className="ml-auto lg:hidden"
          aria-label="Toggle menu"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="hc-scroll max-h-[75vh] overflow-y-auto border-t border-border bg-popover px-6 py-6 lg:hidden">
          <div className="relative mb-6">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground/60" />
            <input
              value={mobileQuery}
              onChange={(e) => setMobileQuery(e.target.value)}
              placeholder="Search guides and policies"
              aria-label="Search the Help Center"
              className="h-10 w-full rounded-none border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-accent focus:outline-none"
            />
          </div>
          {mobileQuery.trim().length >= 2 ? (
            mobileResults.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                Nothing matches &ldquo;{mobileQuery.trim()}&rdquo;.
              </p>
            ) : (
              <ul className="space-y-1">
                {mobileResults.map((a) => (
                  <li key={`${a.domainSlug}/${a.slug}`}>
                    <NavLink
                      href={hcArticleHref(a)}
                      onClick={() => setOpen(false)}
                      className="block rounded-sm px-2 py-2 text-sm text-foreground hover:bg-secondary"
                    >
                      <span className="block font-medium">{a.title}</span>
                      <span className="block text-xs text-muted-foreground">{a.sectionTitle}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            )
          ) : (
            menu.map((node) => (
              <div key={node.href} className="mb-7">
                <NavLink
                  href={node.href}
                  onClick={() => setOpen(false)}
                  className="block text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
                >
                  {node.label}
                </NavLink>
                <ul className="mt-3 grid grid-cols-2 gap-2 border-l border-border pl-3">
                  {(node.columns ?? []).map((child) => (
                    <li key={child.href}>
                      <NavLink
                        href={child.href}
                        onClick={() => setOpen(false)}
                        className="block truncate text-sm text-foreground"
                      >
                        {child.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
          <NavLink
            href="/book"
            onClick={() => setOpen(false)}
            className="mt-2 flex items-center justify-center gap-2 bg-accent px-4 py-3 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent-foreground"
          >
            <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
            Book an appointment
          </NavLink>
        </div>
      )}
    </header>
  );
}
