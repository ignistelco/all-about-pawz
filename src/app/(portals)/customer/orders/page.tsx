'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShoppingBag, Package, Truck, CircleDollarSign, CreditCard, ReceiptText, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { packageStatusLabel } from '@/lib/fulfillment/tracking-core';

interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: string;
}

interface OrderShipment {
  sellerName: string;
  statusLabel: string;
  carrier: string;
  trackingNumber: string;
}

interface OrderPackageLine {
  orderItemId: string;
  name: string | null;
  quantity: number;
}

interface OrderPackage {
  id: string;
  state: string;
  trackingNumber: string | null;
  carrier: string | null;
  trackingStatus: string | null;
  trackingUrl: string | null;
  serviceLevel: string | null;
  lines: OrderPackageLine[];
}

interface CustomerOrder {
  id: string;
  status: string;
  paymentStatus: string;
  subtotal: string;
  deliveryMethod: string;
  shippingAddress: string;
  trackingNumber: string;
  carrier: string;
  notes: string;
  placedAt: string | null;
  items: OrderItem[];
  shipments?: OrderShipment[];
  packages?: OrderPackage[];
  fulfillment?: { state: string; label: string } | null;
}

const statusTone = (s: string) =>
  s === 'PAID'
    ? 'bg-success/10 text-success border-success/20'
    : s === 'PAYMENT_PENDING'
      ? 'bg-warning/10 text-warning border-warning/20'
      : s === 'CANCELLED' || s === 'CANCELLED_REFUNDED'
        ? 'bg-destructive/10 text-destructive border-destructive/20'
        : 'bg-muted text-muted-foreground border-border';

const paymentTone = (s: string) =>
  s === 'PAID'
    ? 'bg-success/10 text-success border-success/20'
    : s === 'UNPAID'
      ? 'bg-warning/10 text-warning border-warning/20'
      : 'bg-muted text-muted-foreground border-border';

interface LiveTrackingData {
  storedStatus: string | null;
  live: { configured: boolean; status: string | null; events: { at: string | null; description: string; location: string | null }[]; checkedAt: string } | null;
}

// Live carrier status (§2.10): asks /api/customer/orders/tracking,
// which queries the carrier's own API and persists the answer onto the
// order. When no carrier feed answers, the panel says so plainly and
// the recorded status stands — never a fabricated status.
function LiveTracking({ trackingNumber, carrier }: { trackingNumber: string; carrier: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<LiveTrackingData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (data) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/customer/orders/tracking?tn=${encodeURIComponent(trackingNumber)}&carrier=${encodeURIComponent(carrier || '')}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Live tracking is unavailable right now.');
      setData(d);
    } catch (e: any) {
      setError(e?.message || 'Live tracking is unavailable right now.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="block w-full">
      <button
        type="button"
        onClick={() => void load()}
        className="text-[12px] font-semibold text-primary hover:underline"
      >
        {open ? 'Hide live status' : 'Live status'}
      </button>
      {open && (
        <span className="mt-2 block rounded-lg border border-border bg-background p-3 text-left">
          {busy && <span className="block text-[12px] text-muted-foreground">Asking the carrier…</span>}
          {error && <span className="block text-[12px] text-destructive">{error}</span>}
          {data && !data.live && (
            <span className="block text-[12px] text-muted-foreground">
              We don&apos;t have a live feed for this carrier yet — the latest recorded status is{' '}
              <span className="font-medium text-foreground">{data.storedStatus || 'in transit'}</span>.
            </span>
          )}
          {data?.live && !data.live.configured && (
            <span className="block text-[12px] text-muted-foreground">
              Live carrier status turns on when the carrier account is connected. Latest recorded status:{' '}
              <span className="font-medium text-foreground">{data.storedStatus || 'in transit'}</span>.
            </span>
          )}
          {data?.live?.configured && (
            <>
              <span className="block text-[13px] font-semibold text-foreground">
                {data.live.status || data.storedStatus || 'In transit'}
              </span>
              <span className="block text-[11px] text-muted-foreground">
                From the carrier · checked {new Date(data.live.checkedAt).toLocaleString()}
              </span>
              {data.live.events.length > 0 && (
                <span className="mt-2 block space-y-1">
                  {data.live.events.slice(0, 8).map((ev, i) => (
                    <span key={i} className="block text-[12px] text-muted-foreground">
                      <span className="text-foreground">{ev.description}</span>
                      {ev.location ? ` — ${ev.location}` : ''}
                      {ev.at ? ` · ${ev.at}` : ''}
                    </span>
                  ))}
                </span>
              )}
            </>
          )}
        </span>
      )}
    </span>
  );
}

export default function CustomerOrdersPage() {
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/customer/orders')
      .then((r) => (r.ok ? r.json() : { orders: [] }))
      .then((d) => setOrders(d.orders || []))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, []);

  const totalSpent = orders
    .filter((o) => o.paymentStatus === 'PAID')
    .reduce((acc, o) => acc + (parseFloat(String(o.subtotal).replace(/[^0-9.]/g, '')) || 0), 0);
  const totalItems = orders.reduce((acc, o) => acc + o.items.reduce((a, it) => a + (it.quantity || 1), 0), 0);
  const openOrders = orders.filter((o) => o.status !== 'CANCELLED' && o.paymentStatus !== 'PAID').length;

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">
          My Orders
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Your shop purchases, order status, and tracking — all in one place.
        </p>
        {/* §2.9 Start a Return + the refund/dispute and tax reads. */}
        <nav aria-label="Returns, refunds, and taxes" className="mt-4 flex flex-wrap gap-2">
          <Link
            href="/customer/orders/returns"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-[12px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
          >
            <Undo2 className="size-3.5" aria-hidden="true" /> Start a Return
          </Link>
          <Link
            href="/customer/orders/refunds"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-[12px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
          >
            <CircleDollarSign className="size-3.5" aria-hidden="true" /> Refunds &amp; Disputes
          </Link>
          <Link
            href="/customer/orders/taxes"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-[12px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
          >
            <ReceiptText className="size-3.5" aria-hidden="true" /> Tax Summary
          </Link>
        </nav>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Orders', value: String(orders.length), icon: ShoppingBag },
          { label: 'Items Purchased', value: String(totalItems), icon: Package },
          { label: 'Total Spent', value: `$${totalSpent.toFixed(2)}`, icon: CircleDollarSign },
          { label: 'Open Orders', value: String(openOrders), icon: CreditCard },
        ].map((tile) => {
          const Icon = tile.icon;
          return (
            <div key={tile.label} className="bg-card border border-border rounded-xl shadow-card p-4">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Icon className="size-4" />
                <span className="text-[11px] font-medium uppercase tracking-wider">{tile.label}</span>
              </div>
              <p className="font-bar text-xl font-semibold text-foreground mt-2 tabular-nums">{tile.value}</p>
            </div>
          );
        })}
      </div>

      {/* Order list */}
      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center text-muted-foreground text-[13px]">
          Loading your orders…
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
          <ShoppingBag className="size-8 mx-auto text-muted-foreground/50" />
          <p className="text-[14px] font-medium text-foreground mt-3">No orders yet</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Orders you place in the shop appear here automatically — sign in with this same email at checkout.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div key={order.id} className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
              {/* Order header */}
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
                      {order.placedAt ? new Date(order.placedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'Date pending'}
                      {' · '}
                      {order.deliveryMethod === 'pickup' ? 'Store pickup' : 'Shipping'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn('inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase', statusTone(order.status))}>
                    {order.status === 'PAYMENT_PENDING' ? 'Awaiting Payment' : order.status}
                  </span>
                  <span className={cn('inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase', paymentTone(order.paymentStatus))}>
                    {order.paymentStatus}
                  </span>
                </div>
              </div>

              {/* Items */}
              <div className="divide-y divide-border">
                {order.items.map((item) => (
                  <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-foreground truncate">{item.name}</p>
                      <p className="text-[11px] text-muted-foreground">Qty {item.quantity}</p>
                    </div>
                    <p className="text-[13px] text-foreground tabular-nums shrink-0">{item.unitPrice}</p>
                  </div>
                ))}
                {order.items.length === 0 && (
                  <div className="px-4 py-3 text-[12px] text-muted-foreground">No line items recorded for this order.</div>
                )}
              </div>

              {/* Packages (step 8 plan + step 10 tracking): EVERY
                  package of the order renders — its own items,
                  carrier, tracking number (linked to the carrier),
                  and live status. Partial states read as partial:
                  the header line carries the derived order state
                  ("1 of 3 packages delivered") and each package
                  carries its own. This replaces the single-scalar
                  tracking line whenever the plan exists. */}
              {order.packages && order.packages.length > 0 && (
                <div className="border-t border-border">
                  <div className="px-4 pt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      {order.packages.length > 1 ? `${order.packages.length} packages` : 'Package'}
                    </p>
                    {order.fulfillment && (
                      <p className="text-[12px] font-medium text-foreground">{order.fulfillment.label}</p>
                    )}
                  </div>
                  <div className="divide-y divide-border">
                    {order.packages.map((pkg, i) => (
                      <div key={pkg.id} className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[13px] font-medium text-foreground">
                            {order.packages!.length > 1 ? `Package ${i + 1} of ${order.packages!.length}` : 'Package'}
                            {pkg.serviceLevel ? (
                              <span className="ml-2 text-[11px] font-normal capitalize text-muted-foreground">
                                {pkg.serviceLevel.replace(/_/g, ' ')}
                              </span>
                            ) : null}
                          </p>
                          <span className="inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-muted text-muted-foreground border-border">
                            {packageStatusLabel(pkg.state, pkg.trackingStatus)}
                          </span>
                        </div>
                        {pkg.lines.length > 0 && (
                          <p className="mt-1 text-[12px] text-muted-foreground">
                            {pkg.lines.map((l) => `${l.name || 'Item'} × ${l.quantity}`).join(' · ')}
                          </p>
                        )}
                        {pkg.trackingNumber && (
                          <p className="mt-1 text-[12px] text-muted-foreground">
                            {pkg.carrier ? `${pkg.carrier} · ` : ''}
                            {pkg.trackingUrl ? (
                              <a
                                href={pkg.trackingUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="font-medium text-primary tabular-nums hover:underline"
                              >
                                {pkg.trackingNumber}
                              </a>
                            ) : (
                              <span className="font-medium text-foreground tabular-nums">{pkg.trackingNumber}</span>
                            )}
                          </p>
                        )}
                        {pkg.trackingNumber && (
                          <LiveTracking trackingNumber={pkg.trackingNumber} carrier={pkg.carrier || ''} />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Packages: orders fulfilled by more than one seller ship
                  in separate packages — one row per seller's part, with
                  its own progress and tracking. Legacy split display —
                  only when the fulfillment plan has no packages for
                  this order. */}
              {(!order.packages || order.packages.length === 0) && order.shipments && order.shipments.length > 0 && (
                <div className="border-t border-border">
                  <p className="px-4 pt-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Packages in this order
                  </p>
                  <div className="divide-y divide-border">
                    {order.shipments.map((part, i) => (
                      <div key={i} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[13px] text-foreground">
                          From <span className="font-medium">{part.sellerName}</span>
                        </p>
                        <p className="text-[12px] text-muted-foreground">
                          {part.statusLabel}
                          {part.trackingNumber && (
                            <>
                              {' · '}Tracking:{' '}
                              <span className="font-medium text-foreground tabular-nums">{part.trackingNumber}</span>
                              {part.carrier ? ` (${part.carrier})` : ''}
                            </>
                          )}
                        </p>
                        {part.trackingNumber && (
                          <div className="w-full">
                            <LiveTracking trackingNumber={part.trackingNumber} carrier={part.carrier} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Footer: total + delivery + tracking */}
              <div className="px-4 py-3 bg-muted/20 border-t border-border flex flex-wrap items-center justify-between gap-3">
                <div className="text-[12px] text-muted-foreground">
                  {order.deliveryMethod === 'ship' && order.shippingAddress && (
                    <span className="inline-flex items-center gap-1.5">
                      <Truck className="size-3.5" /> {order.shippingAddress}
                    </span>
                  )}
                  {order.trackingNumber && (!order.packages || order.packages.length === 0) && (
                    <span className="inline-flex items-center gap-1.5 ml-4">
                      Tracking: <span className="font-medium text-foreground tabular-nums">{order.trackingNumber}</span>
                      {order.carrier ? ` (${order.carrier})` : ''}
                    </span>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-muted-foreground uppercase tracking-wider">Total </span>
                  <span className="font-bar text-lg font-semibold text-foreground tabular-nums">{order.subtotal}</span>
                </div>
              </div>
              {order.trackingNumber && (!order.packages || order.packages.length === 0) && (
                <div className="px-4 py-2.5 border-t border-border">
                  <LiveTracking trackingNumber={order.trackingNumber} carrier={order.carrier} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
