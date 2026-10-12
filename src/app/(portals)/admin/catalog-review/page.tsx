'use client';

import { useEffect, useState } from 'react';
import { Search, LibraryBig, ChevronLeft, ChevronRight, Info } from 'lucide-react';

type Item = {
  id: string;
  name: string;
  slug: string | null;
  brand: string | null;
  price: number | null;
  status: string;
};

const PAGE = 50;

const money = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export default function CatalogReviewPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/admin/catalog-review?q=${encodeURIComponent(debounced)}&page=${page}`)
      .then(r => r.json())
      .then(d => {
        setItems(Array.isArray(d.rows) ? d.rows : []);
        setTotal(typeof d.total === 'number' ? d.total : 0);
        setNote(typeof d.note === 'string' ? d.note : null);
      })
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [debounced, page]);

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <LibraryBig className="size-6" /> Catalog Review
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Approval queue for the product catalog{total > 0 ? ` (${total.toLocaleString()} items)` : ''}.
          </p>
        </div>
        <div className="flex items-center gap-2 bg-card border border-border rounded-lg px-3 py-2">
          <Search className="size-4 text-muted-foreground" />
          <input
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(0); }}
            placeholder="Search name, slug, brand…"
            className="bg-transparent outline-none text-[13px] w-56"
          />
        </div>
      </div>

      {note && (
        <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-xl px-4 py-3 text-[13px] text-blue-800 dark:text-blue-200 flex items-start gap-2">
          <Info className="size-4 mt-0.5 shrink-0" />
          <span>{note}</span>
        </div>
      )}

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : items.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <LibraryBig className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No catalog items found</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            {debounced ? 'Try a different search term.' : 'The catalog is empty.'}
          </p>
        </div>
      ) : (
        <>
          <div className="border border-border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Product</th>
                  <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Slug</th>
                  <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Brand</th>
                  <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Price</th>
                  <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map(i => (
                  <tr key={i.id} className="border-t border-border hover:bg-muted/50">
                    <td className="p-3 font-medium">{i.name}</td>
                    <td className="p-3 text-muted-foreground font-mono text-[12px]">{i.slug || '—'}</td>
                    <td className="p-3 text-muted-foreground">{i.brand || '—'}</td>
                    <td className="p-3 text-right text-muted-foreground">{money(i.price)}</td>
                    <td className="p-3">
                      <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
                        {i.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-[13px] text-muted-foreground">
            <span>
              Showing {page * PAGE + 1}–{Math.min((page + 1) * PAGE, total)} of {total.toLocaleString()}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage(p => Math.max(0, p - 1))}
                disabled={page === 0}
                className="px-3 py-1.5 border border-border rounded-lg text-[12px] font-semibold hover:bg-muted disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
              >
                <ChevronLeft className="size-4" /> Prev
              </button>
              <span>Page {page + 1} of {pages.toLocaleString()}</span>
              <button
                onClick={() => setPage(p => Math.min(pages - 1, p + 1))}
                disabled={page >= pages - 1}
                className="px-3 py-1.5 border border-border rounded-lg text-[12px] font-semibold hover:bg-muted disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
              >
                Next <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
