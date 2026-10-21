import type { UnifiedTreeNode } from '@/lib/taxonomy/unified';
import { PawzslyUSidebar } from './pawzsly-u-sidebar';
import { PetEducationMobileStrip } from './pet-education-mobile-strip';

// ---------------------------------------------------------------------------
// Pet Education shell (owner directive 2026-10-22: "the blog center needs to
// mirror exactly what the help center is — same mega menu, same card design,
// same fonts") — the Help Center's white-canvas + tree-sidebar treatment,
// SAME metrics: the BROWSE ALL TOPICS micro-label sidebar header (no hero
// block), the 20rem tree rail, the gap-10 grid. The whole shell carries
// .hc-scope so every surface under it resolves to the SITE's global tokens:
// white ground, ink, muted grays, teal accents, Inter body + Georgia display.
// ---------------------------------------------------------------------------

export function PawzslyUShell({
  tree,
  total,
  children,
}: {
  /** The unified 7-category blog tree (getUnifiedBlogTree). */
  tree: UnifiedTreeNode[];
  total: number;
  children: React.ReactNode;
}) {
  return (
    <div className="hc-scope w-full bg-background text-foreground">
      <div className="flex w-full items-start gap-10">
        {/* Sidebar — desktop. The tree rail keeps the Help Center sidebar's
            exact treatment: the BROWSE ALL TOPICS micro label, uppercase micro
            section labels, chevron expanders, hairline border-l nesting,
            accent on the active leaf. */}
        <div className="hidden w-80 shrink-0 py-10 lg:block">
          <p className="mb-4 px-3 text-[0.62rem] font-semibold uppercase tracking-[0.24em] text-muted-foreground">
            Browse all topics
          </p>
          <PawzslyUSidebar tree={tree} />
          <p className="mt-6 border-t border-border px-3 pt-4 text-xs leading-relaxed text-muted-foreground">
            {total} guides in the library, organized by the same 7 categories as the shop.
          </p>
        </div>

        {/* Sidebar — mobile strip: the 7 categories as pills (the full tree
            lives in the desktop rail). */}
        <div className="min-w-0 flex-1">
          <PetEducationMobileStrip tree={tree} />
          {children}
        </div>
      </div>
    </div>
  );
}
