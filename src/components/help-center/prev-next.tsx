"use client";

// Prev/Next rail: sequential reading buttons at the foot of every article,
// inside the article's own center and domain, in number order. The
// "More in {section}" sibling chips sit underneath for sideways moves.

import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import type { HCArticleMeta } from "@/lib/help-center/data";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref } from "@/components/help-center/text";

function Panel({
  dir,
  article,
}: {
  dir: "prev" | "next";
  article: HCArticleMeta | null;
}) {
  const isPrev = dir === "prev";
  if (!article) {
    return (
      <div className="flex min-w-0 flex-1 flex-col justify-center border border-border bg-card/50 px-5 py-4 opacity-50">
        <p className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          {isPrev ? "Previous" : "Next"}
        </p>
        <p className="mt-1 truncate text-sm text-muted-foreground">
          {isPrev ? "You are at the start" : "You are at the end"}
        </p>
      </div>
    );
  }
  return (
    <NavLink
      href={hcArticleHref(article)}
      className="group flex min-w-0 flex-1 flex-col justify-center border border-border bg-card px-5 py-4 transition-colors hover:border-accent/50 hover:bg-secondary"
    >
      <p className="flex items-center gap-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground group-hover:text-accent">
        {isPrev ? (
          <>
            <ArrowLeft className="h-3.5 w-3.5" /> Previous
          </>
        ) : (
          <>
            Next <ArrowRight className="h-3.5 w-3.5" />
          </>
        )}
      </p>
      <p className="mt-1 flex min-w-0 items-baseline gap-2">
        <span className="shrink-0 font-mono text-[11px] font-semibold text-accent">{article.number}</span>
        <span className="truncate text-sm font-semibold text-foreground">{article.title}</span>
      </p>
      <p className="mt-0.5 truncate text-xs text-muted-foreground">{article.sectionTitle}</p>
    </NavLink>
  );
}

export function PrevNextBar({
  prev,
  next,
  siblings,
  currentSlug,
  sectionTitle,
}: {
  prev: HCArticleMeta | null;
  next: HCArticleMeta | null;
  siblings: HCArticleMeta[];
  currentSlug: string;
  sectionTitle: string;
}) {
  const others = siblings.filter((s) => s.slug !== currentSlug).slice(0, 8);
  return (
    <div className="mt-14">
      <div className="flex flex-col gap-3 sm:flex-row">
        <Panel dir="prev" article={prev} />
        <Panel dir="next" article={next} />
      </div>
      {others.length > 0 && (
        <div className="mt-8 border-t border-border pt-6">
          <p className="text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
            More in {sectionTitle}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {others.map((s) => (
              <NavLink
                key={s.slug}
                href={hcArticleHref(s)}
                className="group flex items-center gap-1.5 border border-border bg-card px-4 py-2 text-sm text-foreground transition-colors hover:border-accent/50 hover:bg-secondary"
              >
                {s.title}
                <ArrowUpRight className="h-3 w-3 text-muted-foreground transition-colors group-hover:text-accent" />
              </NavLink>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
