// Shared Help Center view pieces (server-safe: plain Links, no hooks).
// Pages compose these with the client islands (sidebar, body, prev/next)
// so every view renders on the server with only the interactive parts
// shipping to the browser.

import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronRight, BookOpen } from "lucide-react";
import type { HCArticleMeta, HCSectionMeta } from "@/lib/help-center/data";
import { hcArticleHref, hcSectionHref } from "@/components/help-center/text";

// ---------------------------------------------------------------------------
// Breadcrumb: uppercase micro type with slash separators (Musicosy voice)
// ---------------------------------------------------------------------------

export function HCBreadcrumb({
  items,
}: {
  items: { label: string; href?: string }[];
}) {
  return (
    <nav
      className="flex flex-wrap items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground"
      aria-label="Breadcrumb"
    >
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden>/</span>}
          {item.href ? (
            <Link href={item.href} className="transition-colors hover:text-accent">
              {item.label}
            </Link>
          ) : (
            <span className="text-foreground">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Section cards: hairline grid (gap-px on border ground), Musicosy style
// ---------------------------------------------------------------------------

export function HCSectionGrid({
  sections,
  articles,
  columns = 3,
}: {
  sections: HCSectionMeta[];
  articles: HCArticleMeta[];
  columns?: 2 | 3;
}) {
  const countFor = (s: HCSectionMeta) =>
    articles.filter((a) => a.domainSlug === s.domainSlug && a.sectionSlug === s.slug).length;
  // The hairline grid fills every row: when the count does not divide
  // evenly, the last card spans the remaining columns (no orphan gray
  // cells from the gap-px border ground).
  const lgSpan =
    columns === 3
      ? sections.length % 3 === 1
        ? "lg:col-span-3"
        : sections.length % 3 === 2
          ? "lg:col-span-2"
          : ""
      : sections.length % 2 === 1
        ? "sm:col-span-2"
        : "";
  return (
    <div
      className={
        columns === 2
          ? "grid gap-px border border-border bg-border sm:grid-cols-2"
          : "grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3"
      }
    >
      {sections.map((s, i) => (
        <Link
          key={`${s.domainSlug}/${s.slug}`}
          href={hcSectionHref(s.domainSlug, s.slug)}
          className={`group flex flex-col justify-between bg-card p-6 transition-colors hover:bg-secondary ${
            i === sections.length - 1 ? lgSpan : ""
          }`}
        >
          <span className="hc-display text-2xl tracking-wide text-foreground">{s.title}</span>
          <span className="mt-6 flex items-center gap-1 text-xs uppercase tracking-widest text-muted-foreground transition-colors group-hover:text-accent">
            {countFor(s)} article{countFor(s) === 1 ? "" : "s"}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </Link>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Article rows: hairline list with chevrons (section views)
// ---------------------------------------------------------------------------

export function HCArticleList({
  articles,
  emptyLabel = "No articles yet in this section.",
}: {
  articles: HCArticleMeta[];
  emptyLabel?: string;
}) {
  if (!articles.length) {
    return (
      <div className="border border-border bg-card p-8 text-center">
        <BookOpen className="mx-auto h-8 w-8 text-muted-foreground/40" strokeWidth={1.6} />
        <p className="mt-3 text-sm text-muted-foreground">{emptyLabel}</p>
      </div>
    );
  }
  return (
    <div className="divide-y divide-border border-y border-border">
      {articles.map((a) => (
        <Link
          key={hcArticleHref(a)}
          href={hcArticleHref(a)}
          className="group flex w-full items-center justify-between gap-4 py-4 text-left"
        >
          <span className="min-w-0">
            <span className="block truncate text-base font-medium text-foreground transition-colors group-hover:text-accent">
              {a.title}
            </span>
            <span className="mt-0.5 block truncate text-xs uppercase tracking-widest text-muted-foreground">
              {a.sectionTitle}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
        </Link>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Related articles: the reference doc-content RelatedArticles port —
// hairline-divided rows with an arrow that slides on hover.
// ---------------------------------------------------------------------------

export function HCRelatedArticles({ articles }: { articles: HCArticleMeta[] }) {
  if (!articles.length) return null;
  return (
    <section aria-label="Related articles" className="mt-14 border-t border-border pt-8">
      <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
        Related articles
      </p>
      <ul className="mt-4 divide-y divide-border border-y border-border">
        {articles.map((a) => (
          <li key={hcArticleHref(a)}>
            <Link
              href={hcArticleHref(a)}
              className="group flex items-center justify-between gap-3 py-3.5 text-base text-foreground transition-colors hover:text-accent"
            >
              <span className="font-medium">{a.title}</span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-all group-hover:translate-x-1 group-hover:text-accent" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Empty / not-found card (in-page honest state, never a fake 404)
// ---------------------------------------------------------------------------

export function HCNotFound({
  title = "Article not found",
  body = "This link may be outdated, or the article has not been published yet.",
  cta = { label: "Back to the Help Center", href: "/docs" },
}: {
  title?: string;
  body?: string;
  cta?: { label: string; href: string };
}) {
  return (
    <div className="border border-border bg-card p-10 text-center">
      <BookOpen className="mx-auto h-10 w-10 text-muted-foreground/40" strokeWidth={1.6} />
      <h2 className="hc-display mt-3 text-2xl tracking-wide text-foreground">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">{body}</p>
      <Link
        href={cta.href}
        className="mt-6 inline-block bg-accent px-5 py-2.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-accent-foreground transition-colors hover:bg-accent/90"
      >
        {cta.label}
      </Link>
    </div>
  );
}
