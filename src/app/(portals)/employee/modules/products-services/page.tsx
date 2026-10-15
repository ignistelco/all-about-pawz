'use client';

import { useCallback, useEffect, useState } from 'react';
import { LayoutGrid, Loader2, Search } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Products & Services — §7.9 as a scoped surface INSIDE the employee
// portal (Sunny, 2026-10-14). The floor's two catalogs in one place:
// what we sell (the merged product catalog) and what we do (the
// service list the register reads) — from GET
// /api/employee/modules/products-services. Read-only: catalog and
// service authoring lives with the admin catalog; this page answers
// the everyday questions — do we carry it, what does it cost, how
// long does the service run, does it need a deposit. The API enforces
// the assignment; a person without it gets the plain
// not-part-of-your-role state.
// ============================================================================

interface ProductRow {
  product_id: string;
  sku_id: string;
  sku: string;
  name: string;
  brand: string | null;
  unit_price: number | null;
  product_active: boolean;
  sku_active: boolean;
  stocked: boolean;
}

interface ServiceRow {
  id: string;
  name: string;
  code: string | null;
  category: string | null;
  service_category: string | null;
  default_duration_minutes: number | null;
  default_price: number | null;
  deposit_required: boolean;
  default_deposit_amount: number | null;
  is_add_on: boolean;
  bookable_online: boolean;
  is_active: boolean;
}

interface ProductSummary {
  products_total: number;
  products_active: number;
  skus_total: number;
}

interface ServiceSummary {
  total: number;
  active: number;
}

const money = (n: number | null) =>
  n === null || n === undefined
    ? '—'
    : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n: number) => Number(n || 0).toLocaleString('en-US');

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

const badgeCls = 'text-[10px] font-semibold px-1.5 py-0.5 rounded border';

export default function EmployeeProductsServicesPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [tab, setTab] = useState<'products' | 'services'>('products');
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [productSummary, setProductSummary] = useState<ProductSummary | null>(null);
  const [serviceSummary, setServiceSummary] = useState<ServiceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');

  const load = useCallback(
    async (search: string, which: 'products' | 'services') => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId, tab: which });
        if (search.trim()) qs.set('q', search.trim());
        const res = await fetch(`/api/employee/modules/products-services?${qs.toString()}`, {
          cache: 'no-store',
        });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setProducts([]);
          setServices([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load products & services');
        if (which === 'services') {
          setServices(Array.isArray(j.services) ? j.services : []);
          if (j.summary) setServiceSummary(j.summary);
        } else {
          setProducts(Array.isArray(j.products) ? j.products : []);
          if (j.summary) setProductSummary(j.summary);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load products & services');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('', 'products');
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => load(q, tab), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, tab]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Products &amp; Services</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          What we sell and what we do — the catalog and the service list.
        </p>
      </div>

      {!notAssigned && tab === 'products' && productSummary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Products" value={num(productSummary.products_total)} />
          <SummaryCard label="Active" value={num(productSummary.products_active)} />
          <SummaryCard label="SKUs" value={num(productSummary.skus_total)} />
          <SummaryCard label="Showing" value={num(products.length)} />
        </div>
      )}
      {!notAssigned && tab === 'services' && serviceSummary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Services" value={num(serviceSummary.total)} />
          <SummaryCard label="Active" value={num(serviceSummary.active)} />
          <SummaryCard label="Showing" value={num(services.length)} />
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex gap-1.5">
          {(
            [
              { v: 'products', label: 'Products' },
              { v: 'services', label: 'Services' },
            ] as const
          ).map((t) => (
            <button
              key={t.v}
              onClick={() => setTab(t.v)}
              className={cn(
                'px-3 py-2 rounded-lg text-[12px] font-semibold cursor-pointer border',
                tab === t.v
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative max-w-md flex-1 min-w-[220px]">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tab === 'products' ? 'Search name, SKU, or brand…' : 'Search services…'}
            className={cn(inputCls, 'pl-9')}
          />
        </div>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <LayoutGrid className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Products &amp; Services isn’t part of your role. Management sets the areas in each
            person’s role — when Products &amp; Services is one of yours, it appears here as a
            regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={() => load(q, tab)}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : tab === 'products' ? (
        products.length === 0 ? (
          <EmptyState
            text={q.trim() ? 'No products match this search.' : 'No products in the catalog yet.'}
          />
        ) : (
          <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            <div className="divide-y divide-border">
              {products.map((p) => (
                <div key={p.sku_id} className="px-4 py-3 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                      {p.name}
                      {!p.product_active || !p.sku_active ? (
                        <span className={cn(badgeCls, 'bg-muted text-muted-foreground border-border')}>Inactive</span>
                      ) : null}
                      {p.stocked ? (
                        <span className={cn(badgeCls, 'bg-success/10 text-success border-success/20')}>Stocked</span>
                      ) : null}
                    </p>
                    <p className="text-[12px] text-muted-foreground truncate">
                      {p.sku}
                      {p.brand ? ` · ${p.brand}` : ''}
                    </p>
                  </div>
                  <p className="text-[13px] font-semibold text-foreground shrink-0">{money(p.unit_price)}</p>
                </div>
              ))}
            </div>
          </div>
        )
      ) : services.length === 0 ? (
        <EmptyState text={q.trim() ? 'No services match this search.' : 'No services recorded yet.'} />
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
          <div className="divide-y divide-border">
            {services.map((s) => (
              <div key={s.id} className="px-4 py-3 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                    {s.name}
                    {!s.is_active && (
                      <span className={cn(badgeCls, 'bg-muted text-muted-foreground border-border')}>Inactive</span>
                    )}
                    {s.is_add_on && (
                      <span className={cn(badgeCls, 'bg-primary/10 text-primary border-primary/20')}>Add-on</span>
                    )}
                    {s.bookable_online && (
                      <span className={cn(badgeCls, 'bg-success/10 text-success border-success/20')}>Bookable online</span>
                    )}
                    {s.deposit_required && (
                      <span className={cn(badgeCls, 'bg-warning/10 text-warning border-warning/20')}>
                        Deposit{s.default_deposit_amount ? ` ${money(s.default_deposit_amount)}` : ''}
                      </span>
                    )}
                  </p>
                  <p className="text-[12px] text-muted-foreground truncate">
                    {[s.service_category || s.category, s.default_duration_minutes ? `${s.default_duration_minutes} min` : null]
                      .filter(Boolean)
                      .join(' · ') || 'Service'}
                  </p>
                </div>
                <p className="text-[13px] font-semibold text-foreground shrink-0">{money(s.default_price)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
      <LayoutGrid className="size-8 text-muted-foreground mx-auto mb-3" />
      <p className="text-[13px] text-muted-foreground">{text}</p>
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-card border border-border rounded-xl shadow-card px-4 py-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-bar text-lg font-semibold mt-0.5 text-foreground">{value}</p>
    </div>
  );
}
