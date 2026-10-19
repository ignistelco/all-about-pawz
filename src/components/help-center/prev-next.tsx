"use client";

// Back / Next rail — the reference DocNav port: sequential reading buttons
// at the foot of every article, derived from the center's sidebar order so
// readers can page through the Help Center without scrolling back to the
// top. Titles speak display type (Bebas) like the reference panels.

import { ArrowLeft, ArrowRight } from "lucide-react";
import type { HCArticleMeta } from "@/lib/help-center/data";
import { NavLink } from "@/components/help-center/nav-link";
import { hcArticleHref } from "@/components/help-center/text";

function Panel({ dir, article }: { dir: "prev" | "next"; article: HCArticleMeta }) {
  const isPrev = dir === "prev";
  return (
    <NavLink
      href={hcArticleHref(article)}
      className={`group flex flex-col gap-1.5 border border-border p-5 transition-colors hover:bg-secondary ${
        isPrev ? "items-start" : "items-end text-right"
      }`}
    >
      <span className="flex items-center gap-2 text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground group-hover:text-accent">
        {isPrev ? (
          <>
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </>
        ) : (
          <>
            Next <ArrowRight className="h-3.5 w-3.5" />
          </>
        )}
      </span>
      <span className="hc-display text-lg leading-tight tracking-wide text-foreground group-hover:text-accent">
        {article.title}
      </span>
    </NavLink>
  );
}

export function PrevNextBar({
  prev,
  next,
}: {
  prev: HCArticleMeta | null;
  next: HCArticleMeta | null;
}) {
  if (!prev && !next) return null;
  return (
    <nav
      aria-label="Document navigation"
      className="mt-14 grid gap-4 border-t border-border pt-8 sm:grid-cols-2"
    >
      {prev ? <Panel dir="prev" article={prev} /> : <div aria-hidden className="hidden sm:block" />}
      {next ? <Panel dir="next" article={next} /> : <div aria-hidden className="hidden sm:block" />}
    </nav>
  );
}
