"use client";

// ---------------------------------------------------------------------------
// PawzslyUHeader — the Pet Education band (owner directive 2026-10-21:
// "Pet Education is the center name, then the Blog section"), the Help
// Center band pattern:
//   - the mega-menu nav (full-width hover panels: intro rail + three bounded
//     columns of icon'd leaves + ink promo — NOT dropdowns) + the Enroll CTA
//   - NO wordmark (the global header logo above is the ONE logo) and NO
//     search box (the global header's ⌘K search is the ONE search)
//   - mobile: a scrollable category row (NO second hamburger — the global
//     chrome's drawer is the one true mobile nav)
// The nav exposes the center's destinations:
//   1. Enroll in Pawzsly U  → the real /learn course surface (CTA + link)
//   2. Blog                 → the unified 7-category taxonomy mega panel
//      (the exact same 7 top-level categories as the marketplace)
// ---------------------------------------------------------------------------

import { createElement, useMemo } from "react";
import {
  ChevronDown,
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
import type { UnifiedTreeNode } from "@/lib/taxonomy/unified";
import { NavLink } from "@/components/help-center/nav-link";

// ---------------------------------------------------------------------------
// Menu model — the Help Center's shapes, over the unified taxonomy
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
 *  carries the rest on the section landing. The intro rail carries ALL 7
 *  category links so every category stays one click away. */
const PANEL_COLUMNS = 3;
const PANEL_LEAVES = 5;

function nodeSlug(node: UnifiedTreeNode): string {
  return node.href?.match(/[?&]category=([a-z-]+)/)?.[1] ?? "";
}

function buildBlogMega(tree: UnifiedTreeNode[]): MegaItem {
  return {
    label: "Blog",
    href: "/pawzsly-u",
    blurb:
      "The unified library: the same 7 top-level categories as the marketplace, from nutrition and grooming to species-specific care — every guide nests under its category.",
    columns: tree.slice(0, PANEL_COLUMNS).map((cat) => ({
      label: cat.name,
      href: cat.href ?? "/pawzsly-u",
      count: cat.count,
      // Only REAL destinations (the sub-category overview pages) — the
      // expand-only pillar grouping rows have no page of their own.
      leaves: (cat.children ?? [])
        .filter((sub) => !!sub.href)
        .slice(0, PANEL_LEAVES)
        .map((sub) => ({
          label: sub.name,
          href: sub.href as string,
          hint: `${sub.count} guides`,
        })),
    })),
    promo: "guides",
  };
}

// ---------------------------------------------------------------------------
// Leaf iconography — the deterministic hash pattern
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
          <h4 className="hc-display mt-4 text-2xl leading-[1.15]">
            Learn with structure.
          </h4>
          <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
            Courses with instructors, lessons, quizzes and the interactive AI
            classroom: progress saved to your account.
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
        <h4 className="hc-display mt-4 text-2xl leading-[1.15]">
          Guides, not guesswork.
        </h4>
        <p className="mt-3 text-sm leading-relaxed text-on-dark-muted">
          Every guide is written against the live marketplace catalog: what
          matters, what to skip, and how to choose well for your animal.
        </p>
        <span className="mt-5 inline-block border border-accent/50 px-3 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-accent">
          Unified taxonomy
        </span>
        <NavLink
          href="/shop"
          className="mt-5 flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
        >
          Shop the same categories <ArrowRight className="h-4 w-4" />
        </NavLink>
      </div>
    </div>
  );
}

function MegaPanel({ item, tree }: { item: MegaItem; tree: UnifiedTreeNode[] }) {
  if (!item.columns.length || item.columns.every((c) => c.leaves.length === 0)) return null;
  return (
    <div className="invisible absolute left-0 right-0 top-full z-50 translate-y-1 opacity-0 transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100">
      <div className="w-full border-t border-border bg-popover shadow-[0_24px_60px_-30px_rgba(23,25,28,0.35)]">
        <div className="grid grid-cols-1 lg:grid-cols-[19rem_repeat(3,minmax(0,1fr))_20rem]">
          {/* Intro rail — pinned to column 1: the overview + ALL 7 category
              links (every category one click away, always). */}
          <div className="border-r border-border bg-card px-8 py-8 lg:col-start-1">
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
              Pet Education · Blog
            </p>
            <h3 className="hc-display mt-3 text-3xl leading-[1.1] text-foreground">
              {item.label}
            </h3>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">
              {item.blurb}
            </p>
            <ul className="mt-5 space-y-1.5">
              {tree.map((cat) => (
                <li key={cat.href ?? cat.name}>
                  <NavLink
                    href={cat.href ?? "/pawzsly-u"}
                    className="group/cat flex items-center justify-between gap-2 text-sm text-foreground transition-colors hover:text-accent"
                  >
                    <span className="truncate">{cat.name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60">
                      {cat.count}
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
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
// The band — Help Center structure, Pet Education headings
// ---------------------------------------------------------------------------

export function PawzslyUHeader({
  tree,
}: {
  /** The unified 7-category blog tree (getUnifiedBlogTree). */
  tree: UnifiedTreeNode[];
}) {
  const mega = useMemo(() => [buildBlogMega(tree)], [tree]);

  const mobileTopics: { label: string; href: string }[] = useMemo(
    () => [
      { label: "Blog", href: "/pawzsly-u" },
      ...tree.map((cat) => ({ label: cat.name, href: cat.href ?? "/pawzsly-u" })),
      { label: "Enroll in Pawzsly U", href: "/learn" },
    ],
    [tree],
  );

  return (
    // hc-scope resolves to the site's global palette (white ground, ink,
    // teal accent) and fonts (Inter body, Georgia display) — the same
    // design language as the Help Center band and the front page.
    <header className="hc-scope relative border-b border-border bg-background">
      {/* Desktop (lg+) — one row: the mega-menu nav and the Enroll CTA. No
          wordmark (the global header logo above is the ONE logo) and no
          search box (the global header's ⌘K search is the ONE search). */}
      <div className="hidden w-full items-center gap-6 px-6 py-3 lg:flex lg:gap-8 lg:px-10">
        <nav className="flex flex-1 items-center gap-7" aria-label="Pet Education sections">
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

          {/* 2 — the Blog mega panel (the unified 7-category taxonomy). */}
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
              <MegaPanel item={item} tree={tree} />
            </div>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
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
          mobile navigation, and the global search panel is the one search;
          the band carries only a scrollable category row. */}
      <nav
        className="hc-scroll flex items-center gap-5 overflow-x-auto border-t border-border px-4 py-2.5 lg:hidden"
        aria-label="Pet Education sections"
      >
        {mobileTopics.map((t) => (
          <NavLink
            key={`${t.label}-${t.href}`}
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
