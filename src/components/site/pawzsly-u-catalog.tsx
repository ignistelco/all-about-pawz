'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import type { CatalogEntry, CatalogTopic } from '@/lib/seopages/catalog';

// ---------------------------------------------------------------------------
// Pawzsly U catalog — pill switcher (same pattern as the /docs Help Center
// domain tabs: rounded-full pills, orange-600 active state) + live search
// over every article in the library. Filtering is client-side; the active
// topic is mirrored to ?topic= so sidebar links and shared URLs land on the
// same view.
// ---------------------------------------------------------------------------

export function PawzslyUCatalog({
  entries,
  topics,
  initialTopic,
}: {
  entries: CatalogEntry[];
  topics: CatalogTopic[];
  initialTopic?: string;
}) {
  const router = useRouter();
  const validInitial = topics.some((t) => t.name === initialTopic) ? (initialTopic as string) : 'All';
  const [active, setActive] = useState<string>(validInitial);
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (active !== 'All' && e.group !== active) return false;
      if (q && !e.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, active, query]);

  const pick = (name: string) => {
    setActive(name);
    const url = name === 'All' ? '/pawzsly-u' : `/pawzsly-u?topic=${encodeURIComponent(name)}`;
    router.replace(url, { scroll: false });
  };

  return (
    <div>
      {/* Pill switcher — mirrors the /docs Help Center domain tabs. */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Pawzsly U topics">
        {['All', ...topics.map((t) => t.name)].map((name) => {
          const count = name === 'All' ? entries.length : topics.find((t) => t.name === name)?.count ?? 0;
          const isActive = name === active;
          return (
            <button
              key={name}
              role="tab"
              aria-selected={isActive}
              onClick={() => pick(name)}
              className={`rounded-full px-4 py-2 text-[13px] font-semibold transition-colors ${
                isActive
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              {name} <span className={isActive ? 'text-white/75' : 'text-stone-400'}>{count}</span>
            </button>
          );
        })}
        <label className="ml-auto flex items-center gap-2 rounded-full border border-stone-300 bg-white px-3.5 py-2 text-[13px] text-stone-600 focus-within:border-orange-500">
          <Search className="h-4 w-4 text-stone-400" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search articles…"
            className="w-44 bg-transparent font-medium text-stone-800 placeholder:text-stone-400 focus:outline-none"
            aria-label="Search Pawzsly U articles"
          />
        </label>
      </div>

      <p className="mt-5 text-[13px] font-medium text-stone-500" aria-live="polite">
        {visible.length} {visible.length === 1 ? 'article' : 'articles'}
        {active !== 'All' ? ` in ${active}` : ' in the library'}
        {query.trim() ? ` matching “${query.trim()}”` : ''}
      </p>

      {visible.length === 0 ? (
        <div className="mt-6 border border-dashed border-stone-300 px-6 py-12 text-center">
          <p className="text-sm font-semibold text-stone-800">No articles match that search.</p>
          <p className="mt-1 text-[13px] text-stone-500">Try a different word, or browse a topic above.</p>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((entry) => (
            <Link
              key={entry.href}
              href={entry.href}
              className="group flex flex-col border border-stone-200 bg-white p-4 transition-colors hover:border-orange-600"
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-orange-800">
                {entry.group} · {entry.kind === 'Guide' ? 'Guide' : 'Buying & Care'}
              </p>
              <h3 className="mt-2 flex-1 text-sm font-bold leading-snug text-stone-950 group-hover:text-orange-800">
                {entry.title}
              </h3>
              <span className="mt-4 text-xs font-bold text-stone-900 group-hover:text-orange-800">Read article →</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
