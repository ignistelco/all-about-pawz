import Link from 'next/link';
import { BookOpen, GraduationCap } from 'lucide-react';
import type { CatalogCategoryNode, CatalogTopic } from '@/lib/seopages/catalog';
import { PawzslyUSidebar } from './pawzsly-u-sidebar';

// ---------------------------------------------------------------------------
// Education Center shell (owner ruling 2026-10-19) — the Help Center's
// white-canvas + tree-sidebar treatment, applied to Pawzsly U. The rail
// (PawzslyUSidebar) renders inside .hc-scope so its tokens, hairlines and
// accent resolve exactly like the Help Center sidebar; the article column
// keeps the .seo-pages template it was authored against, untouched.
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
    <div className="w-full bg-white text-stone-900">
      <div className="mx-auto flex w-full max-w-[1440px] items-start gap-8 px-4 sm:px-6 lg:px-8">
        {/* Sidebar — desktop. The hc-scope wrapper gives the rail the Help
            Center's token set (white ground, hairline borders, burnt-orange
            accent) and Barlow via the --font-hc-sans variable from layout. */}
        <div className="hc-scope hidden w-64 shrink-0 py-8 lg:block">
          <Link
            href="/pawzsly-u"
            className="flex items-center gap-2 px-3 text-lg font-black tracking-tight text-foreground hover:text-accent"
          >
            <BookOpen className="h-5 w-5 text-accent" aria-hidden="true" />
            Education Center
          </Link>
          <p className="mt-1.5 px-3 text-xs leading-relaxed text-muted-foreground">
            The All About Pawz education library — {total} guides and courses in one place.
          </p>
          <PawzslyUSidebar topics={topics} categories={categories} total={total} />
        </div>

        {/* Sidebar — mobile strip: the new headings as pills (the full tree
            lives in the desktop rail; the catalog page carries its own
            topic filters). */}
        <div className="min-w-0 flex-1">
          <nav
            className="flex gap-2 overflow-x-auto border-b border-stone-200 py-3 lg:hidden"
            aria-label="Education Center topics"
          >
            <Link
              href="/pawzsly-u"
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-stone-100 px-3.5 py-1.5 text-[12.5px] font-semibold text-stone-700"
            >
              <BookOpen className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
              Education Center · All
            </Link>
            <Link
              href="/learn"
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-stone-100 px-3.5 py-1.5 text-[12.5px] font-semibold text-stone-700"
            >
              <GraduationCap className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
              Enroll in Pawzsly U
            </Link>
            {topics.map((topic) => (
              <Link
                key={topic.name}
                href={`/pawzsly-u?topic=${encodeURIComponent(topic.name)}`}
                className="shrink-0 rounded-full bg-stone-100 px-3.5 py-1.5 text-[12.5px] font-semibold text-stone-700"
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
