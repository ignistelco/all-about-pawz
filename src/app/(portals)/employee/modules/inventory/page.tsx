'use client';

import { useCallback, useEffect, useState } from 'react';
import { Boxes, Check, Loader2, PencilLine, Search, X } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Inventory — §7.8 as a scoped surface INSIDE the employee portal
// (Sunny, 2026-10-14). The stock person's page: what is on the shelf,
// where it sits, what is running low — from GET
// /api/employee/modules/inventory, which reads erp_stock_levels, the
// movement-ledger projection the admin face reads. At write level or
// above it also records a shelf count: the count posts ONE movement
// against the same ledger the admin set_stock writes (see the API),
// so every door agrees about the shelf. Stock is reported honestly —
// nothing here blocks a sale on a zero; the register's warn-don't-
// block rule is the platform's, not this page's to change. The API
// enforces the assignment; a person without it gets the plain
// not-part-of-your-role state.
// ============================================================================

interface InventoryRow {
  product_id: string;
  sku_id: string;
  sku: string;
  name: string;
  brand: string | null;
  unit_price: number | null;
  on_hand: number;
  reserved: number;
  available: number;
  reorder_point: number | null;
  bin_locations: string | null;
}

interface Summary {
  stock_rows: number;
  stocked_skus: number;
  total_on_hand: number;
  out_count: number;
  low_count: number;
}

const money = (n: number | null) =>
  n === null || n === undefined
    ? '—'
    : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const qty = (n: number) =>
  Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });

type StockState = 'in' | 'low' | 'out';
const stateOf = (r: InventoryRow): StockState =>
  r.on_hand === 0 ? 'out' : r.reorder_point && r.reorder_point > 0 && r.on_hand <= r.reorder_point ? 'low' : 'in';
const STATE_LABEL: Record<StockState, string> = { in: 'In stock', low: 'Low stock', out: 'Out of stock' };
const STATE_CLS: Record<StockState, string> = {
  in: 'bg-success/10 text-success border-success/20',
  low: 'bg-warning/10 text-warning border-warning/20',
  out: 'bg-destructive/10 text-destructive border-destructive/20',
};

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeInventoryPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [items, setItems] = useState<InventoryRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [accessLevel, setAccessLevel] = useState<string>('read');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [countSku, setCountSku] = useState<string | null>(null);
  const [countValue, setCountValue] = useState('');
  const [countBusy, setCountBusy] = useState(false);
  const [countError, setCountError] = useState<string | null>(null);
  const [countDone, setCountDone] = useState<string | null>(null);

  const canCount = accessLevel === 'write' || accessLevel === 'full';

  const load = useCallback(
    async (search: string, st: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId });
        if (search.trim()) qs.set('q', search.trim());
        if (st) qs.set('state', st);
        const res = await fetch(`/api/employee/modules/inventory?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setItems([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load inventory');
        setItems(Array.isArray(j.items) ? j.items : []);
        if (j.summary) setSummary(j.summary);
        if (j.accessLevel) setAccessLevel(j.accessLevel);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load inventory');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('', '');
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => load(q, state), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, state]);

  const submitCount = async (row: InventoryRow) => {
    const counted = Number(countValue);
    if (!Number.isFinite(counted) || counted < 0) {
      setCountError('Enter the quantity you counted (0 or more).');
      return;
    }
    setCountBusy(true);
    setCountError(null);
    try {
      const res = await fetch('/api/employee/modules/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, skuId: row.sku_id, counted }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not record the count');
      setCountSku(null);
      setCountDone(
        j.delta === 0
          ? `${row.sku}: count matches the shelf record — no change.`
          : `${row.sku}: shelf record ${qty(j.previousOnHand)} → ${qty(j.counted)}.`,
      );
      await load(q, state);
    } catch (e) {
      setCountError(e instanceof Error ? e.message : 'Could not record the count');
    } finally {
      setCountBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Inventory</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          What is on the shelf, where it sits, and what is running low.
        </p>
      </div>

      {summary && !notAssigned && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Units on hand" value={qty(summary.total_on_hand)} />
          <SummaryCard label="Stocked SKUs" value={qty(summary.stocked_skus)} />
          <SummaryCard label="Low stock" value={qty(summary.low_count)} />
          <SummaryCard label="Out of stock" value={qty(summary.out_count)} />
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative max-w-md flex-1 min-w-[220px]">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, SKU, or brand…"
            className={cn(inputCls, 'pl-9')}
          />
        </div>
        <div className="flex gap-1.5">
          {[
            { v: '', label: 'All' },
            { v: 'in', label: 'In stock' },
            { v: 'low', label: 'Low stock' },
            { v: 'out', label: 'Out of stock' },
          ].map((s) => (
            <button
              key={s.v || 'all'}
              onClick={() => setState(s.v)}
              className={cn(
                'px-3 py-2 rounded-lg text-[12px] font-semibold cursor-pointer border',
                state === s.v
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border',
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {countDone && (
        <p className="text-[13px] text-success flex items-center gap-2">
          <Check className="size-4" /> {countDone}
        </p>
      )}

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading inventory…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <Boxes className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Inventory isn’t part of your role. Management sets the areas in each person’s role —
            when Inventory is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={() => load(q, state)}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <Boxes className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            {q.trim() || state ? 'No stock matches this view.' : 'No stock recorded for this location yet.'}
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
          <div className="divide-y divide-border">
            {items.map((r) => {
              const st = stateOf(r);
              const counting = countSku === r.sku_id;
              return (
                <div key={r.sku_id} className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                        {r.name}
                        <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border', STATE_CLS[st])}>
                          {STATE_LABEL[st]}
                        </span>
                      </p>
                      <p className="text-[12px] text-muted-foreground truncate">
                        {r.sku}
                        {r.brand ? ` · ${r.brand}` : ''}
                        {r.bin_locations ? ` · Bin ${r.bin_locations}` : ''}
                        {r.reorder_point ? ` · reorder at ${qty(r.reorder_point)}` : ''}
                        {r.unit_price !== null ? ` · ${money(r.unit_price)}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[13px] font-semibold text-foreground">{qty(r.on_hand)} on hand</p>
                      <p className="text-[12px] text-muted-foreground">
                        {qty(r.available)} available{r.reserved ? ` · ${qty(r.reserved)} reserved` : ''}
                      </p>
                    </div>
                    {canCount && !counting && (
                      <button
                        onClick={() => {
                          setCountSku(r.sku_id);
                          setCountValue(String(r.on_hand));
                          setCountError(null);
                          setCountDone(null);
                        }}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card text-[12px] font-semibold text-foreground cursor-pointer"
                      >
                        <PencilLine className="size-3.5" /> Count
                      </button>
                    )}
                  </div>
                  {counting && (
                    <div className="mt-3 flex items-center gap-2 flex-wrap">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={countValue}
                        onChange={(e) => setCountValue(e.target.value)}
                        className={cn(inputCls, 'max-w-[160px]')}
                        placeholder="Counted quantity"
                        autoFocus
                      />
                      <button
                        onClick={() => submitCount(r)}
                        disabled={countBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {countBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                        Record count
                      </button>
                      <button
                        onClick={() => setCountSku(null)}
                        disabled={countBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-card text-[12px] font-semibold text-foreground cursor-pointer"
                      >
                        <X className="size-3.5" /> Cancel
                      </button>
                      {countError && <p className="text-[12px] text-destructive">{countError}</p>}
                      <p className="text-[12px] text-muted-foreground basis-full">
                        The shelf record for this SKU becomes the counted quantity; the difference is
                        recorded on the stock ledger.
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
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
