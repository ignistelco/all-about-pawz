import Link from 'next/link';
import { BookOpen, GraduationCap } from 'lucide-react';
import type { CatalogCategoryNode, CatalogTopic } from '@/lib/seopages/catalog';
import { PawzslyUSidebar } from './pawzsly-u-sidebar';

// ---------------------------------------------------------------------------
// Education Center shell (owner ruling: "apply the same Help Center layout")
// — the Help Center's white-canvas + tree-sidebar treatment, applied to
// Pawzsly U. The whole shell carries .hc-scope so every surface under it
// resolves to the SITE's global tokens: white ground, ink #17191c, muted
// grays, teal #087b72 accents, Inter body + Georgia display — the same
// design language as the front page. (The old .seo-pages wrapper and its
// zero-radius/system-sans overrides are gone.)
// ---------------------------------------------------------------------------

export function PawzslyUShell({
  topics,
  categories,
  total,
  children,
}: {
  topics: CatalogTopic[];
  categories: CatalogCategoryNode[];
  total: number;
  children: React.ReactNode;
}) {
  return (
    <div className="hc-scope w-full bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-[1440px] items-start gap-8 px-4 sm:px-6 lg:px-8">
        {/* Sidebar — desktop. The tree rail keeps the Help Center sidebar's
            exact behavior: uppercase micro group labels, chevron expanders,
            hairline border-l nesting, accent on the active leaf. */}
        <div className="hidden w-64 shrink-0 py-8 lg:block">
          <Link
            href="/pawzsly-u"
            className="flex items-center gap-2 px-3 text-lg font-semibold tracking-tight text-foreground hover:text-accent"
          >
            <BookOpen className="h-5 w-5 text-accent" aria-hidden="true" />
            Education Center
          </Link>
          <p className="mt-1.5 px-3 text-xs leading-relaxed text-muted-foreground">
            The All About Pawz education library — {total} guides and courses in one place.
          </p>
          <PawzslyUSidebar topics={topics} categories={categories} total={total} />
        </div>

        {/* Sidebar — mobile strip: the section headings as pills (the full
            tree lives in the desktop rail). */}
        <div className="min-w-0 flex-1">
          <nav
            className="flex gap-2 overflow-x-auto border-b border-border py-3 lg:hidden"
            aria-label="Education Center sections"
          >
            <Link
              href="/pawzsly-u"
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-secondary px-3.5 py-1.5 text-[12.5px] font-semibold text-secondary-foreground"
            >
              <BookOpen className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              Education Center · All
            </Link>
            <Link
              href="/learn"
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-secondary px-3.5 py-1.5 text-[12.5px] font-semibold text-secondary-foreground"
            >
              <GraduationCap className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              Enroll in Pawzsly U
            </Link>
            {topics.map((topic) => (
              <Link
                key={topic.name}
                href={`/pawzsly-u?topic=${encodeURIComponent(topic.name)}`}
                className="shrink-0 rounded-full bg-secondary px-3.5 py-1.5 text-[12.5px] font-semibold text-secondary-foreground"
              >
                {topic.name}
              </Link>
            ))}
          </nav>
          {children}
        </div>
      </div>
    </div>
  );
}
