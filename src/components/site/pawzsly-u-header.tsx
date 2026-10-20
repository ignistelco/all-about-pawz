"use client";

// ---------------------------------------------------------------------------
// PawzslyUHeader — the Education Center band (owner directive 2026-10-20:
// "PAWZSLY U — THE NEXT THING TO DO… apply the same Help Center layout"),
// the Musicosy band pattern ported from help-center/header.tsx 1:1:
//   - wordmark + center tag, the mega-menu nav (full-width hover panels:
//     intro rail + three bounded columns of icon'd leaves + ink promo —
//     NOT dropdowns), one search box over the corpus, an accent CTA
//   - mobile: the doc search row + a scrollable topic row (NO second
//     hamburger — the global chrome's drawer is the one true mobile nav)
// The nav exposes ALL THREE destinations (not enrollment alone):
//   1. Enroll in Pawzsly U   → the real /learn course surface (CTA + link)
//   2. Pet Education Center  → Grooming / Nutrition / Wellness mega panel
//   3. Pet – Care Blog       → Buying Guides (Supplies renamed) mega panel
// ---------------------------------------------------------------------------

import { createElement, useMemo, useState } from "react";
import {
  ChevronDown,
  Search,
  GraduationCap,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Scissors,
  UtensilsCrossed,
  HeartPulse,
  ShoppingBag,
  Newspaper,
  FileText,
  type LucideIcon,
} from "lucide-react";
import type { CatalogCategoryNode, CatalogEntry, CatalogTopic } from "@/lib/seopages/catalog";
import { NavLink } from "@/components/help-center/nav-link";

// ---------------------------------------------------------------------------
// Menu model — the Help Center's shapes, over the Pawzsly U catalog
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
  promo: "enroll" | "guides";
}

/** Column budget — the owner's ruling (Help Center): never fill the page,
 *  never try to fit every category. Three columns, five leaves, "See all"
 *  carries the rest on the section landing. */
const PANEL_COLUMNS = 3;
const PANEL_LEAVES = 5;

const PILLARS = ["Grooming", "Nutrition", "Wellness"] as const;

function hintFor(e: CatalogEntry): string {
  return e.kind === "Guide" ? "Guide" : "Buying & care";
}

function buildEducationMega(entries: CatalogEntry[], topics: CatalogTopic[]): MegaItem {
  const topicCount = (name: string) => topics.find((t) => t.name === name)?.count ?? 0;
  return {
    label: "Pet Education Center",
    href: "/pawzsly-u?topic=Grooming",
    blurb:
      "Editorial care guides by pillar — grooming, nutrition and wellness — written by the team that runs the shop and the salon.",
    columns: PILLARS.map((pillar) => {
      const inPillar = entries.filter((e) => e.group === pillar);
      return {
        label: pillar,
        href: `/pawzsly-u?topic=${encodeURIComponent(pillar)}`,
        count: topicCount(pillar) || inPillar.length,
        leaves: inPillar.slice(0, PANEL_LEAVES).map((e) => ({
          label: e.title,
          href: e.href,
          hint: hintFor(e),
        })),
      };
    }),
    promo: "enroll",
  };
}

function buildBlogMega(entries: CatalogEntry[], categories: CatalogCategoryNode[]): MegaItem {
  const columns: MegaColumn[] = categories.slice(0, PANEL_COLUMNS).map((cat) => ({
    label: cat.name,
    href: cat.href,
    count: cat.count,
    leaves: cat.children.slice(0, PANEL_LEAVES).map((child) => ({
      label: child.name,
      href: child.href,
      hint: `${child.count} guides`,
    })),
  }));
  const buyingCount = topicsBuyingCount(entries);
  if (columns.length > 0) {
    return {
      label: "Pet – Care Blog",
      href: "/pawzsly-u?topic=Buying%20Guides",
      blurb:
        "Buying guides for every aisle of the marketplace — what to look for, what to skip, and how to choose well for your animal.",
      columns,
      promo: "guides",
    };
  }
  return {
    label: "Pet – Care Blog",
    href: "/pawzsly-u?topic=Buying%20Guides",
    blurb: "Buying guides for every aisle of the marketplace.",
    columns: [
      {
        label: "Buying Guides",
        href: "/pawzsly-u?topic=Buying%20Guides",
        count: buyingCount,
        leaves: entries
          .filter((e) => e.group === "Buying Guides")
          .slice(0, PANEL_LEAVES)
          .map((e) => ({ label: e.title, href: e.href, hint: hintFor(e) })),
      },
    ],
    promo: "guides",
  };
}

function topicsBuyingCount(entries: CatalogEntry[]): number {
  return entries.filter((e) => e.group === "Buying Guides").length;
}

// ---------------------------------------------------------------------------
// Leaf iconography — the reference's deterministic hash pattern
// ---------------------------------------------------------------------------

const ICONS: LucideIcon[] = [
  FileText,
  BookOpen,
  Scissors,
  UtensilsCrossed,
  HeartPulse,
  ShoppingBag,
  Newspaper,
  GraduationCap,
];

function iconFor(key: string): LucideIcon {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return ICONS[h % ICONS.length] ?? FileText;
}

// ---------------------------------------------------------------------------
// Mega panel — intro rail + link columns + ink promo (the reference layout)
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
  if (kind === "enroll") {
    return (
      <div className="relative overflow-hidden bg-ink px-8 py-8 text-on-dark lg:col-start-5">
        <div className="pointer-events-none absolute -bottom-16 -right-10 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />
        <div className="relative">
          <p className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-accent">
            <GraduationCap className="h-4 w-4" /> Enroll in Pawzsly U
          </p>
          <h4 className="hc-display mt-4 text-2xl leading-[1.1] tracking-wide">
            Learn with structure.
          </h4>
          <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
            Courses with instructors, lessons, quizzes and the interactive AI
            classroom — progress saved to your account.
          </p>
          <NavLink
            href="/learn"
            className="mt-6 flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
          >
            Browse the course catalog <ArrowUpRight className="h-4 w-4" />
          </NavLink>
          <NavLink
            href="/learn/enroll"
            className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-on-dark-muted hover:text-accent"
          >
            Enroll in a course <ArrowRight className="h-4 w-4" />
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
          <ShoppingBag className="h-4 w-4" /> Before you buy
        </p>
        <h4 className="hc-display mt-4 text-2xl leading-[1.1] tracking-wide">
          Guides, not guesswork.
        </h4>
        <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
          Every buying guide is written against the live marketplace catalog —
          what matters, what to skip, and how to choose well.
        </p>
        <span className="mt-5 inline-block border border-accent/50 px-3 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-accent">
          Whole catalog
        </span>
        <NavLink
          href="/shop"
          className="mt-5 flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
        >
          Shop the marketplace <ArrowRight className="h-4 w-4" />
        </NavLink>
      </div>
    </div>
  );
}

function MegaPanel({ item }: { item: MegaItem }) {
  if (!item.columns.length || item.columns.every((c) => c.leaves.length === 0)) return null;
  return (
    <div className="invisible absolute left-0 right-0 top-full z-50 translate-y-1 opacity-0 transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100">
      <div className="w-full border-t border-border bg-popover shadow-[0_24px_60px_-30px_oklch(0.2_0.01_60/0.55)]">
        <div className="grid grid-cols-1 lg:grid-cols-[19rem_repeat(3,minmax(0,1fr))_20rem]">
          {/* Intro rail — pinned to column 1. */}
          <div className="border-r border-border bg-card px-8 py-8 lg:col-start-1">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
              {item.label} overview
            </p>
            <h3 className="hc-display mt-3 text-3xl leading-[1.05] tracking-wide text-foreground">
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
// Corpus search — one box over the Pawzsly U entries
// ---------------------------------------------------------------------------

function HeaderSearch({ entries }: { entries: CatalogEntry[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (q.length < 2) return [];
    return entries
      .filter((e) => e.title.toLowerCase().includes(q) || e.group.toLowerCase().includes(q))
      .slice(0, 8);
  }, [entries, q]);

  return (
    <div className="relative w-56 xl:w-72">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" />
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setQuery("");
          if (e.key === "Enter" && results[0]) {
            window.location.assign(results[0].href);
          }
        }}
        placeholder="Search guides and courses"
        aria-label="Search the Education Center"
        className="h-9 w-full rounded-none border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-accent focus:outline-none"
      />
      {q.length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 border border-border bg-popover shadow-[0_24px_60px_-30px_oklch(0.2_0.01_60/0.5)]">
          {results.length === 0 ? (
            <p className="px-4 py-5 text-sm text-muted-foreground">
              Nothing matches &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {results.map((e) => (
                <li key={e.href}>
                  <NavLink
                    href={e.href}
                    onClick={() => setQuery("")}
                    className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-secondary"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{e.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{e.group}</span>
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The band — Help Center structure, Education Center headings
// ---------------------------------------------------------------------------

const MOBILE_TOPICS: { label: string; href: string }[] = [
  { label: "Education Center", href: "/pawzsly-u" },
  { label: "Enroll in Pawzsly U", href: "/learn" },
  { label: "Grooming", href: "/pawzsly-u?topic=Grooming" },
  { label: "Nutrition", href: "/pawzsly-u?topic=Nutrition" },
  { label: "Wellness", href: "/pawzsly-u?topic=Wellness" },
  { label: "Pet – Care Blog", href: "/pawzsly-u?topic=Buying%20Guides" },
];

export function PawzslyUHeader({
  entries,
  topics,
  categories,
}: {
  entries: CatalogEntry[];
  topics: CatalogTopic[];
  categories: CatalogCategoryNode[];
}) {
  const mega = useMemo(
    () => [buildEducationMega(entries, topics), buildBlogMega(entries, categories)],
    [entries, topics, categories],
  );

  return (
    // hc-scope scopes the Help Center tokens + fonts to the band without
    // leaking them into the chrome (same mechanism as the HC band).
    <header className="hc-scope relative border-b border-border bg-background">
      {/* Desktop (lg+) — one row: wordmark, the mega-menu nav, corpus search
          and the Enroll CTA. */}
      <div className="hidden w-full items-center gap-6 px-6 py-3 lg:flex lg:gap-8 lg:px-10">
        <NavLink href="/pawzsly-u" className="flex items-baseline gap-3">
          <span className="hc-display text-2xl leading-none tracking-[0.12em] text-foreground">
            ALL ABOUT <span className="text-accent">PAWZ</span>
          </span>
          <span className="hidden text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground sm:inline">
            Education Center
          </span>
        </NavLink>

        <nav className="flex flex-1 items-center gap-7" aria-label="Education Center sections">
          {/* 1 — Enroll in Pawzsly U (the learning pages live here). */}
          <div className="group relative">
            <NavLink
              href="/learn"
              className="flex items-center gap-1.5 py-4 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:text-accent"
            >
              Enroll in Pawzsly U
              <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground/60" />
            </NavLink>
          </div>

          {/* 2 + 3 — the mega panels (Pet Education Center / Pet – Care Blog). */}
          {mega.map((item) => (
            <div key={item.label} className="group static">
              <NavLink
                href={item.href}
                className="flex items-center gap-1.5 py-4 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-foreground transition-colors hover:text-accent"
                activeProps={{ className: "text-accent" }}
              >
                {item.label}
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/60" />
              </NavLink>
              <MegaPanel item={item} />
            </div>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <HeaderSearch entries={entries} />
          <NavLink
            href="/learn/enroll"
            className="flex items-center gap-2 bg-accent px-4 py-2 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent-foreground transition-colors hover:bg-accent/90"
          >
            <GraduationCap className="h-3.5 w-3.5" strokeWidth={1.8} />
            Enroll
          </NavLink>
        </div>
      </div>

      {/* Mobile — the global chrome's hamburger drawer is the one true
          mobile navigation; the band carries only the Education Center's
          own ways: the corpus search row and a scrollable topic row. */}
      <div className="px-4 pb-2.5 pt-3 lg:hidden">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" />
          <input
            type="search"
            value={undefined}
            onChange={() => {}}
            placeholder="Search guides and courses"
            aria-label="Search the Education Center"
            className="h-9 w-full rounded-none border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-accent focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const v = (e.target as HTMLInputElement).value.trim();
                if (v) window.location.assign(`/pawzsly-u?q=${encodeURIComponent(v)}`);
              }
            }}
          />
        </div>
      </div>
      <nav
        className="hc-scroll flex items-center gap-5 overflow-x-auto border-t border-border px-4 py-2.5 lg:hidden"
        aria-label="Education Center sections"
      >
        {MOBILE_TOPICS.map((t) => (
          <NavLink
            key={t.href}
            href={t.href}
            className="whitespace-nowrap text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground transition-colors hover:text-accent"
            activeProps={{ className: "text-accent" }}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
