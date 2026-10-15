'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Package, Receipt, Search, Truck } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Employee · Orders (C1 Order Oversight, employee read leg) — the shop
// floor's view of the same commerce_orders the admin works in Orders &
// POS: queue, status groupings, and search by order / buyer / tracking.
// Read-only: interventions live in the admin portal. Real rows only —
// an empty queue is an empty queue. PERMISSION-GATED (Sunny, 2026-10-14;
// folded 2026-10-14): the API requires an admin-granted Inventory module
// permission (§7.8 — the orders table rides under it; there is no separate
// employee orders grant); without it this page renders the not-granted
// state and shows nothing else.
// ============================================================================

interface OrderItem {
  id: string;
  name: string | null;
  quantity: number | null;
  unitPrice: string | null;
}

interface ShopOrder {
  id: string;
  status: string | null;
  paymentStatus: string | null;
  fulfillmentStatus: string | null;
  fulfillmentMethod: string | null;
  subtotal: string | null;
  total: string | null;
  buyerEmail: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  trackingStatus: string | null;
  placedAt: string | null;
  items: OrderItem[];
}

interface Counts {
  total: number;
  unpaid: number;
  to_fulfill: number;
  shipped: number;
  draft: number;
}

const VIEWS: { id: string; label: string; countKey: keyof Counts }[] = [
  { id: 'all', label: 'All orders', countKey: 'total' },
  { id: 'unpaid', label: 'Unpaid', countKey: 'unpaid' },
  { id: 'to_fulfill', label: 'To fulfill', countKey: 'to_fulfill' },
  { id: 'shipped', label: 'Shipped', countKey: 'shipped' },
  { id: 'draft', label: 'Drafts', countKey: 'draft' },
];

const statusTone = (s: string | null) => {
  const v = (s || '').toLowerCase();
  return v === 'paid' || v === 'completed' || v === 'delivered'
    ? 'bg-success/10 text-success border-success/20'
    : v === 'unpaid' || v === 'payment_pending' || v === 'pending'
      ? 'bg-warning/10 text-warning border-warning/20'
      : v === 'cancelled' || v === 'cancelled_refunded'
        ? 'bg-destructive/10 text-destructive border-destructive/20'
        : 'bg-muted text-muted-foreground border-border';
};

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-US', {
        timeZone: 'America/Chicago',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : 'Date pending';

export default function EmployeeOrdersPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [counts, setCounts] = useState<Counts>({ total: 0, unpaid: 0, to_fulfill: 0, shipped: 0, draft: 0 });
  const [view, setView] = useState('all');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notGranted, setNotGranted] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ user_id: userId, view });
      if (q.trim()) params.set('q', q.trim());
      const res = await fetch(`/api/employee/orders?${params.toString()}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      // 403 = the Inventory module (which carries this orders table) is
      // not granted to this employee (the API returns no order data in
      // that case) — render the honest not-granted state, not an error
      // and not an empty queue.
      if (res.status === 403) {
        setNotGranted(true);
        setOrders([]);
        return;
      }
      if (!res.ok) throw new Error(j.error || 'Failed to load orders');
      setNotGranted(false);
      setOrders(Array.isArray(j.orders) ? j.orders : []);
      if (j.counts) setCounts(j.counts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, [userId, view, q]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Orders</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Every shop order for this location's team — the same orders the admin sees in Orders &amp; POS.
          Read-only here; cancellations and refunds are handled in the admin portal.
        </p>
      </div>

      {notGranted ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
          <Receipt className="size-8 mx-auto text-muted-foreground/50" />
          <p className="text-[14px] font-medium text-foreground mt-3">Inventory module not granted</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            The shop order queue comes with the Inventory module — an admin can grant it
            from Admin → Staff. Once it&rsquo;s granted, the queue appears here.
          </p>
        </div>
      ) : (
      <>
      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            onClick={() => setView(v.id)}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[12px] font-medium transition-colors',
              view === v.id
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card text-muted-foreground border-border hover:text-foreground',
            )}
          >
            {v.label}
            <span className="tabular-nums font-semibold">{counts[v.countKey]}</span>
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search order, buyer email, tracking…"
            className="w-full rounded-lg border border-border bg-card pl-9 pr-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-[13px] text-muted-foreground flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" /> Loading orders…
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-[13px] text-destructive">{error}</div>
      ) : orders.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
          <Receipt className="size-8 mx-auto text-muted-foreground/50" />
          <p className="text-[14px] font-medium text-foreground mt-3">No orders in this view</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Orders placed in the shop appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div key={order.id} className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
              <div className="bg-muted/40 border-b border-border px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="size-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center">
                    <Package className="size-4" />
                  </div>
                  <div>
                    <p className="text-[13px] font-medium text-foreground tabular-nums">
                      Order #{order.id.slice(0, 8).toUpperCase()}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {fmtDate(order.placedAt)} · {order.buyerEmail || 'No buyer email'}
                      {' · '}
                      {order.fulfillmentMethod === 'local_pickup' ? 'Store pickup' : 'Shipping'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn('inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase', statusTone(order.status))}>
                    {(order.status || '—').replace(/_/g, ' ')}
                  </span>
                  <span className={cn('inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase', statusTone(order.paymentStatus))}>
                    {(order.paymentStatus || '—').replace(/_/g, ' ')}
                  </span>
                  {order.fulfillmentStatus && (
                    <span className="inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-muted text-muted-foreground border-border">
                      {order.fulfillmentStatus.replace(/_/g, ' ')}
                    </span>
                  )}
                </div>
              </div>

              <div className="divide-y divide-border">
                {order.items.map((item) => (
                  <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-foreground truncate">{item.name || 'Item'}</p>
                      <p className="text-[11px] text-muted-foreground">Qty {item.quantity ?? 1}</p>
                    </div>
                    <p className="text-[13px] text-foreground tabular-nums shrink-0">{item.unitPrice ?? ''}</p>
                  </div>
                ))}
                {order.items.length === 0 && (
                  <div className="px-4 py-3 text-[12px] text-muted-foreground">No line items recorded for this order.</div>
                )}
              </div>

              <div className="px-4 py-3 bg-muted/20 border-t border-border flex flex-wrap items-center justify-between gap-3">
                <div className="text-[12px] text-muted-foreground">
                  {order.trackingNumber && (
                    <span className="inline-flex items-center gap-1.5">
                      <Truck className="size-3.5" /> Tracking:{' '}
                      <span className="font-medium text-foreground tabular-nums">{order.trackingNumber}</span>
                      {order.carrier ? ` (${order.carrier})` : ''}
                      {order.trackingStatus ? ` — ${order.trackingStatus}` : ''}
                    </span>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-muted-foreground uppercase tracking-wider">Total </span>
                  <span className="font-bar text-lg font-semibold text-foreground tabular-nums">
                    {order.total ?? order.subtotal ?? '—'}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}
