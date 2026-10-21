'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Utensils, Scissors, HeartPulse, Armchair, Tent, Puzzle, PawPrint, BookOpen } from 'lucide-react';
import type { CatalogEntry } from '@/lib/seopages/catalog';
import type { UnifiedTreeNode } from '@/lib/taxonomy/unified';

// ---------------------------------------------------------------------------
// Pet Education catalog — the Blog section home (owner directive
// 2026-10-22: "mirror exactly what the help center is — same card design"):
// category switcher + live search over every article, with BOTH the chips
// and the article cards in the Help Center's design language — rectangular
// bordered surfaces (border-border / bg-card / hover:bg-secondary), teal
// accents, hc-display titles, uppercase micro labels. Filtering is
// client-side; the active category is mirrored to ?category= so sidebar
// links and shared URLs land on the same view.
// ---------------------------------------------------------------------------

/** Category icon — the HC card's bordered icon square carries these. */
const CATEGORY_ICONS: Record<string, typeof Utensils> = {
  'Nutrition & Feeding': Utensils,
  'Grooming & Hygiene': Scissors,
  'Wellness & Health': HeartPulse,
  'Gear Apparel & Furniture': Armchair,
  'Travel & Outdoor': Tent,
  'Enrichment & Play': Puzzle,
  'Animals': PawPrint,
};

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
    const url = slug ? `/pet-education?category=${slug}` : '/pet-education';
    router.replace(url, { scroll: false });
  };

  const chipCls = (active: boolean) =>
    `rounded-sm px-4 py-2 text-[13px] font-semibold transition-colors ${
      active
        ? 'bg-accent text-accent-foreground'
        : 'border border-border bg-card text-foreground hover:border-accent/50 hover:bg-secondary'
    }`;

  return (
    <div>
      {/* Category switcher — the 7 unified categories + All, in the HC's
          rectangular bordered chip language (not pills). */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Pet Education categories">
        <button role="tab" aria-selected={activeSlug === null} onClick={() => pick(null)} className={chipCls(activeSlug === null)}>
          All <span className={activeSlug === null ? 'text-accent-foreground/75' : 'text-muted-foreground'}>{entries.length}</span>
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
              className={chipCls(isActive)}
            >
              {cat.name}{' '}
              <span className={isActive ? 'text-accent-foreground/75' : 'text-muted-foreground'}>{cat.count}</span>
            </button>
          );
        })}
        <label className="ml-auto flex items-center gap-2 rounded-sm border border-border bg-card px-3.5 py-2 text-[13px] text-muted-foreground focus-within:border-accent">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search articles…"
            className="w-44 bg-transparent font-medium text-foreground placeholder:text-muted-foreground focus:outline-none"
            aria-label="Search Pet Education articles"
          />
        </label>
      </div>

      <p className="mt-5 text-xs uppercase tracking-widest text-muted-foreground" aria-live="polite">
        {visible.length} {visible.length === 1 ? 'article' : 'articles'}
        {activeName ? ` in ${activeName}` : ' in Pet Education'}
        {query.trim() ? ` matching “${query.trim()}”` : ''}
      </p>

      {visible.length === 0 ? (
        <div className="mt-6 border border-dashed border-border px-6 py-12 text-center">
          <p className="text-sm font-semibold text-foreground">No articles match that search.</p>
          <p className="mt-1 text-[13px] text-muted-foreground">Try a different word, or browse a category above.</p>
        </div>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((entry) => {
            const categoryName = byCategory.get(entry.href) ?? 'Blog';
            const Icon = CATEGORY_ICONS[categoryName] ?? BookOpen;
            return (
              <Link
                key={entry.href}
                href={entry.href}
                className="group flex flex-col gap-3 border border-border bg-card p-6 transition-colors hover:border-accent/50 hover:bg-secondary"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-sm border border-border bg-background text-accent">
                  <Icon className="h-5 w-5" strokeWidth={1.6} />
                </span>
                <span className="text-[0.62rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground group-hover:text-accent">
                  {categoryName} · Article
                </span>
                <span className="hc-display text-xl leading-tight tracking-wide text-foreground group-hover:text-accent">
                  {entry.title}
                </span>
                <span className="mt-auto pt-2 text-sm font-medium text-muted-foreground group-hover:text-accent">
                  Read article →
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
