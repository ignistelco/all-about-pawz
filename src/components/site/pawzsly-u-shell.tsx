import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import type { UnifiedTreeNode } from '@/lib/taxonomy/unified';
import { PawzslyUSidebar } from './pawzsly-u-sidebar';
import { PetEducationMobileStrip } from './pet-education-mobile-strip';

// ---------------------------------------------------------------------------
// Pet Education shell (owner directive 2026-10-21: "Pet Education is the
// center name, then the Blog section") — the Help Center's white-canvas +
// tree-sidebar treatment. The whole shell carries .hc-scope so every surface
// under it resolves to the SITE's global tokens: white ground, ink #17191c,
// muted grays, teal #087b72 accents, Inter body + Georgia display — the same
// design language as the front page.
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
      <div className="mx-auto flex w-full max-w-[1440px] items-start gap-8 px-4 sm:px-6 lg:px-8">
        {/* Sidebar — desktop. The tree rail keeps the Help Center sidebar's
            exact behavior: uppercase micro section labels, chevron expanders,
            hairline border-l nesting, accent on the active leaf. */}
        <div className="hidden w-64 shrink-0 py-8 lg:block">
          <Link
            href="/pawzsly-u"
            className="flex items-center gap-2 px-3 text-lg font-semibold tracking-tight text-foreground hover:text-accent"
          >
            <BookOpen className="h-5 w-5 text-accent" aria-hidden="true" />
            Pet Education
          </Link>
          <p className="mt-1.5 px-3 text-xs leading-relaxed text-muted-foreground">
            The All About Pawz blog and course library — {total} guides in one place.
          </p>
          <PawzslyUSidebar tree={tree} />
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
