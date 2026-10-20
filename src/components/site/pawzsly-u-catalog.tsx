'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import type { CatalogEntry } from '@/lib/seopages/catalog';
import type { UnifiedTreeNode } from '@/lib/taxonomy/unified';

// ---------------------------------------------------------------------------
// Pet Education catalog — the Blog section home (owner directive
// 2026-10-21): pill switcher over the 7 unified top-level categories (the
// same taxonomy as the marketplace: no topic silos, no "buying guides"
// bucket) + live search over every article in the library. Filtering is
// client-side; the active category is mirrored to ?category= so sidebar
// links and shared URLs land on the same view.
// ---------------------------------------------------------------------------

/** href → top-level category name (every article nests under exactly one). */
function categoryIndex(tree: UnifiedTreeNode[]): Map<string, string> {
  const map = new Map<string, string>();
  const walk = (node: UnifiedTreeNode, top: string) => {
    if (node.href) map.set(node.href, top);
    (node.children ?? []).forEach((child) => walk(child, top));
  };
  tree.forEach((top) => (top.children ?? []).forEach((sub) => walk(sub, top.name)));
  return map;
}

function slugOf(node: UnifiedTreeNode): string {
  return node.href?.match(/[?&]category=([a-z-]+)/)?.[1] ?? '';
}

export function PawzslyUCatalog({
  entries,
  tree,
  initialCategory,
}: {
  entries: CatalogEntry[];
  /** The unified 7-category blog tree (getUnifiedBlogTree). */
  tree: UnifiedTreeNode[];
  initialCategory?: string;
}) {
  const router = useRouter();
  const byCategory = useMemo(() => categoryIndex(tree), [tree]);
  const slugs = useMemo(() => new Set(tree.map(slugOf)), [tree]);
  const validInitial = initialCategory && slugs.has(initialCategory) ? initialCategory : null;
  const [activeSlug, setActiveSlug] = useState<string | null>(validInitial);
  const [query, setQuery] = useState('');

  const activeName = useMemo(
    () => tree.find((c) => slugOf(c) === activeSlug)?.name ?? null,
    [tree, activeSlug],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (activeSlug && byCategory.get(e.href) !== activeName) return false;
      if (q && !e.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, byCategory, activeSlug, activeName, query]);

  const pick = (slug: string | null) => {
    setActiveSlug(slug);
    const url = slug ? `/pawzsly-u?category=${slug}` : '/pawzsly-u';
    router.replace(url, { scroll: false });
  };

  return (
    <div>
      {/* Pill switcher — the 7 unified categories + All. */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Blog categories">
        <button
          role="tab"
          aria-selected={activeSlug === null}
          onClick={() => pick(null)}
          className={`rounded-full px-4 py-2 text-[13px] font-semibold transition-colors ${
            activeSlug === null
              ? 'bg-accent text-accent-foreground shadow-sm'
              : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
          }`}
        >
          All <span className={activeSlug === null ? 'text-white/75' : 'text-stone-400'}>{entries.length}</span>
        </button>
        {tree.map((cat) => {
          const slug = slugOf(cat);
          const isActive = activeSlug === slug;
          return (
            <button
              key={cat.href ?? cat.name}
              role="tab"
              aria-selected={isActive}
              onClick={() => pick(slug)}
              className={`rounded-full px-4 py-2 text-[13px] font-semibold transition-colors ${
                isActive
                  ? 'bg-accent text-accent-foreground shadow-sm'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              {cat.name}{' '}
              <span className={isActive ? 'text-white/75' : 'text-stone-400'}>{cat.count}</span>
            </button>
          );
        })}
        <label className="ml-auto flex items-center gap-2 rounded-full border border-stone-300 bg-white px-3.5 py-2 text-[13px] text-stone-600 focus-within:border-[#f05a24]">
          <Search className="h-4 w-4 text-stone-400" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search articles…"
            className="w-44 bg-transparent font-medium text-stone-800 placeholder:text-stone-400 focus:outline-none"
            aria-label="Search Pet Education articles"
          />
        </label>
      </div>

      <p className="mt-5 text-[13px] font-medium text-stone-500" aria-live="polite">
        {visible.length} {visible.length === 1 ? 'article' : 'articles'}
        {activeName ? ` in ${activeName}` : ' in the blog'}
        {query.trim() ? ` matching “${query.trim()}”` : ''}
      </p>

      {visible.length === 0 ? (
        <div className="mt-6 border border-dashed border-stone-300 px-6 py-12 text-center">
          <p className="text-sm font-semibold text-stone-800">No articles match that search.</p>
          <p className="mt-1 text-[13px] text-stone-500">Try a different word, or browse a category above.</p>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((entry) => (
            <Link
              key={entry.href}
              href={entry.href}
              className="group flex flex-col border border-stone-200 bg-white p-4 transition-colors hover:border-[#f05a24]"
            >
              {entry.image && (
                <div className="mb-3 h-32 w-full overflow-hidden rounded-md border border-[#eceef0] bg-[#f4f5f3]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- static local art, no remote hosts */}
                  <img
                    src={entry.image}
                    alt=""
                    loading="lazy"
                    className="h-32 w-full object-cover"
                  />
                </div>
              )}
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#f05a24]">
                {byCategory.get(entry.href) ?? 'Blog'} · Article
              </p>
              <h3 className="mt-2 flex-1 text-sm font-bold leading-snug text-stone-950 group-hover:text-[#f05a24]">
                {entry.title}
              </h3>
              <span className="mt-4 text-xs font-bold text-stone-900 group-hover:text-[#f05a24]">Read article →</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
