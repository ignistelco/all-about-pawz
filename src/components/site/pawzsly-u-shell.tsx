import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import type { CatalogCategory, CatalogTopic } from '@/lib/seopages/catalog';

// ---------------------------------------------------------------------------
// Pawzsly U shell — white canvas, left sidebar with the library's topics and
// supply categories (with real counts from the catalog model). Wraps the
// library home and every article page under /pawzsly-u.
// ---------------------------------------------------------------------------

export function PawzslyUShell({
  topics,
  categories,
  total,
  children,
}: {
  topics: CatalogTopic[];
  categories: CatalogCategory[];
  total: number;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-white text-stone-900">
      <div className="mx-auto flex w-full max-w-[1440px] items-start gap-8 px-4 sm:px-6 lg:px-8">
        {/* Sidebar — desktop */}
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-r border-stone-200 py-8 pr-6 lg:block">
          <Link href="/pawzsly-u" className="flex items-center gap-2 text-stone-950 hover:text-orange-800">
            <BookOpen className="h-5 w-5 text-orange-700" aria-hidden="true" />
            <span className="text-lg font-black tracking-tight">Pawzsly U</span>
          </Link>
          <p className="mt-1.5 text-xs leading-relaxed text-stone-500">
            The All About Pawz pet care library — {total} articles in one place.
          </p>

          <p className="mt-8 border-b border-stone-200 pb-2 text-[11px] font-bold uppercase tracking-wider text-stone-500">
            Topics
          </p>
          <nav className="mt-2 space-y-0.5" aria-label="Pawzsly U topics">
            <Link
              href="/pawzsly-u"
              className="flex items-center justify-between px-2 py-1.5 text-[13px] font-semibold text-stone-800 hover:bg-stone-100 hover:text-orange-800"
            >
              All articles <span className="text-xs font-medium text-stone-400">{total}</span>
            </Link>
            {topics.map((topic) => (
              <Link
                key={topic.name}
                href={`/pawzsly-u?topic=${encodeURIComponent(topic.name)}`}
                className="flex items-center justify-between px-2 py-1.5 text-[13px] font-semibold text-stone-800 hover:bg-stone-100 hover:text-orange-800"
              >
                {topic.name} <span className="text-xs font-medium text-stone-400">{topic.count}</span>
              </Link>
            ))}
          </nav>

          <p className="mt-8 border-b border-stone-200 pb-2 text-[11px] font-bold uppercase tracking-wider text-stone-500">
            Supply categories
          </p>
          <nav className="mt-2 space-y-0.5" aria-label="Pawzsly U supply categories">
            {categories.map((cat) => (
              <Link
                key={cat.slug}
                href={cat.href}
                className="flex items-center justify-between px-2 py-1.5 text-[13px] font-semibold text-stone-800 hover:bg-stone-100 hover:text-orange-800"
              >
                {cat.name} <span className="text-xs font-medium text-stone-400">{cat.count}</span>
              </Link>
            ))}
          </nav>
        </aside>

        {/* Sidebar — mobile strip (topics only; full catalog filters live in the page) */}
        <div className="min-w-0 flex-1">
          <nav
            className="flex gap-2 overflow-x-auto border-b border-stone-200 py-3 lg:hidden"
            aria-label="Pawzsly U topics"
          >
            <Link
              href="/pawzsly-u"
              className="shrink-0 rounded-full bg-stone-100 px-3.5 py-1.5 text-[12.5px] font-semibold text-stone-700"
            >
              Pawzsly U · All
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
