'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Search, ShoppingCart } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Purchasing — §7.10 as a scoped surface INSIDE the employee portal
// (Sunny, 2026-10-14). What the store has on order: which purchase
// orders are open, what is on them, how much has arrived — from GET
// /api/employee/modules/purchasing (+ /[id] for the lines). Read-only:
// creating, approving, and receiving purchase orders run on the
// platform's purchasing spine (see the API for the disposition), and
// who an order was placed with is internal information this page
// never carries. The API enforces the assignment; a person without
// it gets the plain not-part-of-your-role state.
// ============================================================================

interface PoRow {
  id: string;
  po_number: string;
  status: string;
  order_date: string | null;
  expected_date: string | null;
  currency: string | null;
  total: number;
  line_count: number;
  qty_ordered: number;
  qty_received: number;
}

interface PoLine {
  id: string;
  sku_id: string | null;
  sku: string | null;
  product_name: string | null;
  description: string | null;
  quantity_ordered: number;
  quantity_received: number;
  unit_cost: number | null;
  line_total: number | null;
}

interface PoDetail {
  order: PoRow & { subtotal: number; tax_total: number; shipping_total: number };
  lines: PoLine[];
}

interface Summary {
  total: number;
  open_count: number;
  open_value: number;
  received_count: number;
}

const TZ = 'America/Chicago';
const fmtDate = (d: string | null) =>
  d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' }) : null;
const money = (n: number | null) =>
  n === null || n === undefined
    ? '—'
    : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const qty = (n: number) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 });

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  sent: 'Sent',
  partially_received: 'Partially received',
  received: 'Received',
  closed: 'Closed',
  cancelled: 'Cancelled',
};
const STATUS_CLS: Record<string, string> = {
  sent: 'bg-primary/10 text-primary border-primary/20',
  partially_received: 'bg-warning/10 text-warning border-warning/20',
  received: 'bg-success/10 text-success border-success/20',
  closed: 'bg-success/10 text-success border-success/20',
};
const STATUS_FILTERS = [
  '',
  'draft',
  'pending_approval',
  'approved',
  'sent',
  'partially_received',
  'received',
  'closed',
  'cancelled',
];

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeePurchasingPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [orders, setOrders] = useState<PoRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, PoDetail | 'loading' | 'error'>>({});

  const load = useCallback(
    async (search: string, st: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId });
        if (search.trim()) qs.set('q', search.trim());
        if (st) qs.set('status', st);
        const res = await fetch(`/api/employee/modules/purchasing?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setOrders([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load purchasing');
        setOrders(Array.isArray(j.orders) ? j.orders : []);
        if (j.summary) setSummary(j.summary);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load purchasing');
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
    const t = setTimeout(() => load(q, status), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, status]);

  const toggle = async (id: string) => {
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    if (details[id] && details[id] !== 'error') return;
    setDetails((d) => ({ ...d, [id]: 'loading' }));
    try {
      const res = await fetch(
        `/api/employee/modules/purchasing/${id}?user_id=${encodeURIComponent(userId || '')}`,
        { cache: 'no-store' },
      );
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load the order');
      setDetails((d) => ({ ...d, [id]: { order: j.order, lines: Array.isArray(j.lines) ? j.lines : [] } }));
    } catch {
      setDetails((d) => ({ ...d, [id]: 'error' }));
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Purchasing</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          What the store has on order, and how much of it has arrived.
        </p>
      </div>

      {summary && !notAssigned && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Open orders" value={qty(summary.open_count)} />
          <SummaryCard label="Open value" value={money(summary.open_value)} />
          <SummaryCard label="Received / closed" value={qty(summary.received_count)} />
          <SummaryCard label="All orders" value={qty(summary.total)} />
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative max-w-md flex-1 min-w-[220px]">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search PO number…"
            className={cn(inputCls, 'pl-9')}
          />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {STATUS_FILTERS.map((s) => (
            <button
              key={s || 'all'}
              onClick={() => setStatus(s)}
              className={cn(
                'px-3 py-2 rounded-lg text-[12px] font-semibold cursor-pointer border',
                status === s
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border',
              )}
            >
              {s === '' ? 'All' : STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading purchase orders…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <ShoppingCart className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Purchasing isn’t part of your role. Management sets the areas in each person’s role —
            when Purchasing is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={() => load(q, status)}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <ShoppingCart className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            {q.trim() || status ? 'No purchase orders match this view.' : 'No purchase orders recorded yet.'}
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
          <div className="divide-y divide-border">
            {orders.map((o) => {
              const open = openId === o.id;
              const detail = details[o.id];
              return (
                <div key={o.id} className="px-4 py-3">
                  <button
                    onClick={() => toggle(o.id)}
                    className="w-full flex items-center gap-3 text-left cursor-pointer"
                  >
                    {open ? (
                      <ChevronDown className="size-4 text-muted-foreground shrink-0" />
                    ) : (
                      <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                        {o.po_number}
                        <span
                          className={cn(
                            'text-[10px] font-semibold px-1.5 py-0.5 rounded border',
                            STATUS_CLS[o.status] || 'bg-muted text-muted-foreground border-border',
                          )}
                        >
                          {STATUS_LABEL[o.status] || o.status}
                        </span>
                      </span>
                      <span className="block text-[12px] text-muted-foreground truncate">
                        {o.line_count} line{o.line_count === 1 ? '' : 's'} · {qty(o.qty_received)} of{' '}
                        {qty(o.qty_ordered)} units received
                        {o.order_date ? ` · ordered ${fmtDate(o.order_date)}` : ''}
                        {o.expected_date ? ` · expected ${fmtDate(o.expected_date)}` : ''}
                      </span>
                    </span>
                    <span className="text-[13px] font-semibold text-foreground shrink-0">{money(o.total)}</span>
                  </button>
                  {open && (
                    <div className="mt-3 ml-7">
                      {detail === 'loading' || detail === undefined ? (
                        <p className="text-[12px] text-muted-foreground flex items-center gap-2">
                          <Loader2 className="size-3.5 animate-spin" /> Loading lines…
                        </p>
                      ) : detail === 'error' ? (
                        <p className="text-[12px] text-destructive">Could not load this order’s lines.</p>
                      ) : detail.lines.length === 0 ? (
                        <p className="text-[12px] text-muted-foreground">No lines on this order.</p>
                      ) : (
                        <div className="divide-y divide-border border border-border rounded-lg overflow-hidden">
                          {detail.lines.map((l) => (
                            <div key={l.id} className="px-3 py-2 flex items-center gap-3 bg-background">
                              <div className="min-w-0 flex-1">
                                <p className="text-[12px] font-semibold text-foreground truncate">
                                  {l.product_name || l.description || l.sku || 'Line item'}
                                </p>
                                <p className="text-[11px] text-muted-foreground truncate">
                                  {l.sku || ''}
                                  {l.description && l.product_name ? ` · ${l.description}` : ''}
                                  {l.unit_cost !== null ? ` · ${money(l.unit_cost)} each` : ''}
                                </p>
                              </div>
                              <p className="text-[12px] text-muted-foreground shrink-0">
                                {qty(l.quantity_received)} of {qty(l.quantity_ordered)} received
                              </p>
                              <p className="text-[12px] font-semibold text-foreground shrink-0">
                                {money(l.line_total)}
                              </p>
                            </div>
                          ))}
                          <div className="px-3 py-2 flex items-center justify-end gap-4 bg-card text-[12px] text-muted-foreground">
                            <span>Subtotal {money(detail.order.subtotal)}</span>
                            <span>Tax {money(detail.order.tax_total)}</span>
                            <span>Shipping {money(detail.order.shipping_total)}</span>
                            <span className="font-semibold text-foreground">Total {money(detail.order.total)}</span>
                          </div>
                        </div>
                      )}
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
