'use client';

import { useEffect, useState } from 'react';
import { Wallet, ShieldCheck, RotateCcw, TriangleAlert, Package } from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// Telemedicine — Customer Portal §8 BILLING, the owner's face.
// The owner's consults with their charges (GET
// /api/customer/telemedicine/billing — consultation_payments beside
// each session) and the §8.3 insurance coordination picture beside
// each charge. An unpaid consult carries its Pay door: POST
// /api/customer/telemedicine/billing/checkout opens the LIVE Stripe
// Checkout destination charge (BL-2 — the platform charges as
// Merchant of Record; the vet's net transfers to their Connect
// account). The status shown is the record Stripe has confirmed —
// the webhook applies it; this page never claims a payment the
// record does not carry.
// ============================================================================

interface Charge {
  id: string;
  amountCents: number;
  currency: string;
  status: string;
  paidAt: string | null;
  refundedAt: string | null;
}

interface BillingRow {
  charge: Charge | null;
  sessionId: string;
  sessionStatus: string;
  scheduledAt: string | null;
  grossConsultFeeCents: number;
  claims: Array<{
    id: string;
    insurerName: string | null;
    status: string;
    amountClaimedCents: number | null;
    amountApprovedCents: number | null;
  }>;
}

// §8.5 — product orders off the commerce spine (GET
// /api/customer/telemedicine/product-orders).
interface ProductOrder {
  id: string;
  status: string;
  paymentStatus: string | null;
  fulfillmentStatus: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  totalCents: number | null;
  items: Array<{ name: string; quantity: number; unitPriceCents: number | null }>;
  createdAt: string;
}

const money = (cents: number, currency = 'USD') =>
  `${currency === 'USD' ? '$' : ''}${(cents / 100).toFixed(2)}${currency === 'USD' ? '' : ` ${currency}`}`;

const fmtDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const chargeTone = (s: string) =>
  s === 'succeeded'
    ? 'bg-success/10 text-success border-success/20'
    : s === 'refunded'
      ? 'bg-muted text-muted-foreground border-border'
      : s === 'failed'
        ? 'bg-destructive/10 text-destructive border-destructive/20'
        : 'bg-primary/10 text-primary border-primary/20';

const DEAD_SESSION = ['cancelled', 'no_show', 'failed'];

export default function TelemedicineBillingPage() {
  const [rows, setRows] = useState<BillingRow[]>([]);
  const [orders, setOrders] = useState<ProductOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('paid')) {
      setBanner(
        'Welcome back from checkout. The status below is the charge record as Stripe confirms it — a just-completed payment can take a moment to land.',
      );
    } else if (q.get('cancelled')) {
      setBanner('Checkout was cancelled — nothing was charged. You can pay whenever you are ready.');
    }
    fetch('/api/customer/telemedicine/billing', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { charges: [] }))
      .then((d) => setRows(Array.isArray(d.charges) ? d.charges : []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
    fetch('/api/customer/telemedicine/product-orders', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { orders: [] }))
      .then((d) => setOrders(Array.isArray(d.orders) ? d.orders : []))
      .catch(() => setOrders([]));
  }, []);

  const pay = async (row: BillingRow) => {
    setBusyId(row.sessionId);
    setErrors((e) => ({ ...e, [row.sessionId]: '' }));
    try {
      const res = await fetch('/api/customer/telemedicine/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: row.sessionId }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.url) {
        window.location.href = d.url;
        return;
      }
      setErrors((e) => ({
        ...e,
        [row.sessionId]: d?.message || 'Payment could not be opened just now. Please try again.',
      }));
    } catch {
      setErrors((e) => ({
        ...e,
        [row.sessionId]: 'Payment could not be opened just now. Please try again.',
      }));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Wallet className="size-5" /> Billing &amp; payments
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          What your consults cost, what has been paid, and the insurance claims filed beside them.
        </p>
      </div>

      {banner ? (
        <div className="bg-primary/5 border border-primary/20 rounded-xl px-5 py-3.5 text-[13px]">
          {banner}
        </div>
      ) : null}

      <div className="bg-card border border-border rounded-xl shadow-card">
        {loading ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground">Loading your billing…</p>
        ) : rows.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <Wallet className="size-8 mx-auto text-muted-foreground/50" />
            <p className="text-[14px] font-medium mt-3">No consult billing yet</p>
            <p className="text-[13px] text-muted-foreground mt-1">
              When you book a telemedicine consult, its charge appears here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {rows.map((row) => {
              const charge = row.charge;
              const amount = charge ? charge.amountCents : row.grossConsultFeeCents;
              const currency = charge?.currency || 'USD';
              const payable =
                !DEAD_SESSION.includes(row.sessionStatus) &&
                (charge === null || charge.status === 'pending');
              return (
                <div key={row.sessionId} className="px-5 py-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium">
                        Telemedicine consult
                        {row.scheduledAt ? ` · ${fmtDate(row.scheduledAt)}` : ''}
                      </p>
                      <p className="text-[11px] text-muted-foreground capitalize">
                        Visit {row.sessionStatus.replace('_', ' ')}
                        {charge?.status === 'succeeded' && charge.paidAt
                          ? ` · paid ${fmtDate(charge.paidAt)}`
                          : ''}
                        {charge?.status === 'refunded' && charge.refundedAt
                          ? ` · refunded ${fmtDate(charge.refundedAt)}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[13px] font-semibold tabular-nums">
                        {money(amount, currency)}
                      </span>
                      {charge ? (
                        <span
                          className={cn(
                            'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase',
                            chargeTone(charge.status),
                          )}
                        >
                          {charge.status === 'succeeded' ? 'Paid' : charge.status}
                        </span>
                      ) : (
                        <span className="inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-muted text-muted-foreground border-border">
                          Not yet charged
                        </span>
                      )}
                      {payable ? (
                        <button
                          type="button"
                          disabled={busyId === row.sessionId}
                          onClick={() => pay(row)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                        >
                          <ShieldCheck className="size-3.5" />
                          {busyId === row.sessionId ? 'Opening…' : `Pay ${money(amount, currency)}`}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {errors[row.sessionId] ? (
                    <p className="flex items-center gap-1.5 text-[12px] text-destructive">
                      <TriangleAlert className="size-3.5 shrink-0" /> {errors[row.sessionId]}
                    </p>
                  ) : null}
                  {charge?.status === 'failed' ? (
                    <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                      <RotateCcw className="size-3.5 shrink-0" />
                      The last payment attempt did not go through — the care team can reopen it for you.
                    </p>
                  ) : null}
                  {row.claims.length > 0 ? (
                    <div className="rounded-lg bg-muted/40 px-3.5 py-2.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Insurance coordination
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {row.claims.map((c) => (
                          <li key={c.id} className="text-[12px] flex flex-wrap justify-between gap-2">
                            <span>
                              {c.insurerName || 'Insurer'} · {c.status.replace('_', ' ')}
                            </span>
                            <span className="tabular-nums text-muted-foreground">
                              {c.amountApprovedCents != null
                                ? `approved ${money(c.amountApprovedCents)}`
                                : c.amountClaimedCents != null
                                  ? `claimed ${money(c.amountClaimedCents)}`
                                  : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div>
        <h2 className="text-[15px] font-bold flex items-center gap-2">
          <Package className="size-4" /> Product orders
        </h2>
        <p className="text-[12px] text-muted-foreground mt-0.5">
          Shop orders you placed — including anything you bought from a
          veterinarian&rsquo;s recommendation.
        </p>
      </div>
      <div className="bg-card border border-border rounded-xl shadow-card">
        {orders.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <Package className="size-8 mx-auto text-muted-foreground/50" />
            <p className="text-[14px] font-medium mt-3">No product orders yet</p>
            <p className="text-[13px] text-muted-foreground mt-1">
              Products you order from the shop appear here beside your consult charges.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {orders.map((o) => (
              <div key={o.id} className="px-5 py-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13px] font-medium">
                    Order · {fmtDate(o.createdAt)}
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    {o.totalCents != null ? (
                      <span className="text-[13px] font-semibold tabular-nums">
                        {money(o.totalCents)}
                      </span>
                    ) : null}
                    <span className="inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-primary/10 text-primary border-primary/20">
                      {(o.fulfillmentStatus || o.status || '').replace('_', ' ')}
                    </span>
                  </div>
                </div>
                <ul className="space-y-0.5">
                  {o.items.map((it, i) => (
                    <li key={i} className="text-[12px] text-muted-foreground flex flex-wrap justify-between gap-2">
                      <span>
                        {it.name}
                        {it.quantity > 1 ? ` × ${it.quantity}` : ''}
                      </span>
                      {it.unitPriceCents != null ? (
                        <span className="tabular-nums">{money(it.unitPriceCents)}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {o.trackingNumber ? (
                  <p className="text-[12px] text-muted-foreground">
                    Tracking: {o.carrier ? `${o.carrier} ` : ''}
                    {o.trackingNumber}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="text-[12px] text-muted-foreground">
        Payments are processed by Stripe — your card details never touch All About Pawz. The
        veterinarian is paid by the platform from your payment, on their payout schedule.
      </p>
    </div>
  );
}
