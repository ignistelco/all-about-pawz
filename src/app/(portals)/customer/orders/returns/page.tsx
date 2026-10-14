'use client';

// Start a Return (Customer Portal Tree node 2.9) + My Returns.
// Starts a return against the customer's own delivered order; the return
// lands in the canonical store the admin works
// (erp_return_authorizations) and its progress shows here.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, PackageCheck, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

interface ReturnableOrder {
  id: string;
  status: string | null;
  fulfillmentStatus: string | null;
  total: number | null;
  createdAt: string;
  itemCount: number;
  returnable: boolean;
  returnStarted: boolean;
}

interface MyReturn {
  id: string;
  rmaNumber: string;
  orderId: string;
  status: string;
  statusLabel: string;
  reasonLabel: string | null;
  trackingNumber: string | null;
  requestedAt: string;
  notes: string | null;
}

interface ReturnsPayload {
  orders: ReturnableOrder[];
  returns: MyReturn[];
  reasons: { code: string; label: string }[];
}

const money = (v: number | null): string =>
  v == null ? '—' : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const prettyDate = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const shortId = (id: string): string => (id.length > 12 ? `${id.slice(0, 8)}…` : id);

export default function CustomerReturnsPage() {
  const [data, setData] = useState<ReturnsPayload | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [orderId, setOrderId] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(() => {
    fetch('/api/customer/returns')
      .then(async (r) => {
        if (r.status === 401) {
          setUnauthorized(true);
          return null;
        }
        if (!r.ok) {
          setPageError('Could not load your returns right now.');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (d) setData(d as ReturnsPayload);
      })
      .catch(() => setPageError('Could not load your returns right now.'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const returnable = (data?.orders ?? []).filter((o) => o.returnable);

  const submit = async () => {
    if (!orderId || !reason || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/customer/returns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, reason, notes: notes || undefined }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; rmaNumber?: string };
      if (!res.ok) {
        toast.error(body.error ?? 'Could not start that return.');
        return;
      }
      toast.success(`Return started — your return number is ${body.rmaNumber}.`);
      setOrderId('');
      setReason('');
      setNotes('');
      load();
    } catch {
      toast.error('Could not start that return. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-6 md:p-8">
      <div>
        <Link
          href="/customer/orders"
          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
        >
          <ArrowLeft className="size-3.5" /> All orders
        </Link>
        <p className="mt-3 text-[10.5px] font-bold uppercase tracking-[0.22em] text-primary">
          Orders &amp; Shopping
        </p>
        <h1 className="mt-1.5 text-[28px] font-semibold leading-tight text-foreground">
          Start a Return
        </h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          Returning something from a delivered order? Start it here — our team
          reviews every return and keeps you posted on its progress.
        </p>
      </div>

      {unauthorized ? (
        <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
          <h2 className="text-[20px] font-semibold text-foreground">Sign in to manage returns</h2>
          <p className="mt-1.5 text-[13.5px] text-muted-foreground">
            Your session has expired. Sign in again to see your orders and returns.
          </p>
          <Button asChild className="mt-5 h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]">
            <Link href="/access-customer">Sign in</Link>
          </Button>
        </div>
      ) : data === null && !pageError ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      ) : pageError ? (
        <div className="rounded-xl border bg-card p-6 text-center shadow-sm">
          <p className="text-[14px] font-medium text-foreground">{pageError}</p>
          <Button variant="outline" onClick={load} className="mt-4 h-10 rounded-lg text-[12px] font-semibold">
            Try again
          </Button>
        </div>
      ) : data ? (
        <>
          <section aria-label="Start a return" className="rounded-xl border bg-card p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
              <Undo2 className="size-5 text-primary" /> Start a return
            </h2>
            {returnable.length === 0 ? (
              <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
                None of your orders can be returned online right now — a return
                opens once an order has been delivered
                {(data.returns.length > 0 || data.orders.some((o) => o.returnStarted)) &&
                  ', and orders with a return already in progress are listed below'}
                . If you need help with an order, contact support and we&apos;ll
                take care of it.
              </p>
            ) : (
              <div className="mt-4 grid gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="return-order">Order</Label>
                  <select
                    id="return-order"
                    value={orderId}
                    onChange={(e) => setOrderId(e.target.value)}
                    className="h-10 rounded-lg border bg-background px-3 text-[13.5px] text-foreground"
                  >
                    <option value="">Choose a delivered order…</option>
                    {returnable.map((o) => (
                      <option key={o.id} value={o.id}>
                        Order {shortId(o.id)} · {prettyDate(o.createdAt)} · {money(o.total)}
                        {o.itemCount > 0 ? ` · ${o.itemCount} ${o.itemCount === 1 ? 'item' : 'items'}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="return-reason">Reason</Label>
                  <select
                    id="return-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="h-10 rounded-lg border bg-background px-3 text-[13.5px] text-foreground"
                  >
                    <option value="">Why are you returning it?</option>
                    {data.reasons.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="return-notes">Anything we should know? (optional)</Label>
                  <Textarea
                    id="return-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    placeholder="What happened with the item?"
                  />
                </div>
                <div>
                  <Button
                    onClick={submit}
                    disabled={!orderId || !reason || submitting}
                    className="h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]"
                  >
                    {submitting ? <Loader2 className="size-4 animate-spin" /> : 'Start return'}
                  </Button>
                </div>
              </div>
            )}
          </section>

          <section aria-label="My returns" className="space-y-3">
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
              <PackageCheck className="size-5 text-primary" /> My returns
            </h2>
            {data.returns.length === 0 ? (
              <div className="rounded-xl border bg-card p-6 shadow-sm">
                <p className="text-[13.5px] text-muted-foreground">
                  You haven&apos;t started any returns. When you do, each one
                  shows here with its return number and progress.
                </p>
              </div>
            ) : (
              data.returns.map((r) => (
                <article key={r.id} className="rounded-xl border bg-card p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-semibold text-foreground">{r.rmaNumber}</h3>
                      <p className="mt-0.5 text-[12px] text-muted-foreground">
                        Order {shortId(r.orderId)} · started {prettyDate(r.requestedAt)}
                        {r.reasonLabel ? ` · ${r.reasonLabel}` : ''}
                      </p>
                    </div>
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                      {r.statusLabel}
                    </span>
                  </div>
                  {r.trackingNumber && (
                    <p className="mt-2 text-[12.5px] text-muted-foreground">
                      Return tracking: <span className="font-medium text-foreground">{r.trackingNumber}</span>
                    </p>
                  )}
                  {r.notes && (
                    <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{r.notes}</p>
                  )}
                </article>
              ))
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
