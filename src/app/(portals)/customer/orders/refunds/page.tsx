'use client';

// Refunds & Disputes — the customer's read over commerce_refunds (refund
// state, Data Graph D2) and commerce_disputes on their own orders (C3).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CircleDollarSign, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

interface RefundRow {
  id: string;
  refundNumber: string | null;
  amount: number | null;
  status: string | null;
  statusLabel: string | null;
  reason: string | null;
  refundMethod: string | null;
  rmaNumber: string | null;
  saleNumber: string | null;
  createdAt: string;
  processedAt: string | null;
}

interface DisputeRow {
  id: string;
  disputeNumber: string | null;
  statusLabel: string | null;
  reason: string | null;
  amount: number | null;
  openedAt: string | null;
  resolvedAt: string | null;
  saleNumber: string | null;
  createdAt: string | null;
}

const money = (v: number | null): string =>
  v == null
    ? '—'
    : v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const prettyDate = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function CustomerRefundsPage() {
  const [refunds, setRefunds] = useState<RefundRow[] | null>(null);
  const [disputes, setDisputes] = useState<DisputeRow[]>([]);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch('/api/customer/refunds')
      .then(async (r) => {
        if (r.status === 401) {
          setUnauthorized(true);
          return null;
        }
        if (!r.ok) {
          setPageError('Could not load your refunds right now.');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d) return;
        setRefunds((d.refunds ?? []) as RefundRow[]);
        setDisputes((d.disputes ?? []) as DisputeRow[]);
      })
      .catch(() => setPageError('Could not load your refunds right now.'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loading = refunds === null && !unauthorized && !pageError;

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
          Refunds &amp; Disputes
        </h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          Every refund on your account and its state, plus any payment
          dispute involving one of your orders.
        </p>
      </div>

      {unauthorized ? (
        <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
          <h2 className="text-[20px] font-semibold text-foreground">Sign in to see your refunds</h2>
          <p className="mt-1.5 text-[13.5px] text-muted-foreground">
            Your session has expired. Sign in again to continue.
          </p>
          <Button asChild className="mt-5 h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]">
            <Link href="/access-customer">Sign in</Link>
          </Button>
        </div>
      ) : loading ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      ) : pageError ? (
        <div className="rounded-xl border bg-card p-6 text-center shadow-sm">
          <p className="text-[14px] font-medium text-foreground">{pageError}</p>
          <Button variant="outline" onClick={load} className="mt-4 h-10 rounded-lg text-[12px] font-semibold">
            Try again
          </Button>
        </div>
      ) : (
        <>
          <section aria-label="Refunds" className="space-y-3">
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
              <CircleDollarSign className="size-5 text-primary" /> Refunds
            </h2>
            {refunds && refunds.length === 0 ? (
              <div className="rounded-xl border bg-card p-6 shadow-sm">
                <p className="text-[13.5px] text-muted-foreground">
                  No refunds on your account. When a refund is issued — from a
                  return, a cancelled order, or an adjustment — it appears
                  here with its amount and state.
                </p>
              </div>
            ) : (
              refunds?.map((r) => (
                <article key={r.id} className="rounded-xl border bg-card p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-semibold tabular-nums text-foreground">
                        {money(r.amount)}
                        {r.refundNumber ? (
                          <span className="ml-2 text-[12px] font-medium text-muted-foreground">
                            {r.refundNumber}
                          </span>
                        ) : null}
                      </h3>
                      <p className="mt-0.5 text-[12px] text-muted-foreground">
                        {prettyDate(r.createdAt)}
                        {r.rmaNumber ? ` · return ${r.rmaNumber}` : ''}
                        {r.saleNumber ? ` · sale ${r.saleNumber}` : ''}
                        {r.refundMethod ? ` · back to ${r.refundMethod.replaceAll('_', ' ')}` : ''}
                        {r.processedAt ? ` · processed ${prettyDate(r.processedAt)}` : ''}
                      </p>
                    </div>
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                      {r.statusLabel ?? r.status ?? 'Recorded'}
                    </span>
                  </div>
                  {r.reason && (
                    <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{r.reason}</p>
                  )}
                </article>
              ))
            )}
          </section>

          <section aria-label="Disputes" className="space-y-3">
            <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
              <ShieldAlert className="size-5 text-primary" /> Payment disputes
            </h2>
            {disputes.length === 0 ? (
              <div className="rounded-xl border bg-card p-6 shadow-sm">
                <p className="text-[13.5px] text-muted-foreground">
                  No payment disputes involve your orders. If your card issuer
                  ever opens one, its state shows here while our team responds.
                </p>
              </div>
            ) : (
              disputes.map((d) => (
                <article key={d.id} className="rounded-xl border bg-card p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-[15px] font-semibold tabular-nums text-foreground">
                        {money(d.amount)}
                        {d.disputeNumber ? (
                          <span className="ml-2 text-[12px] font-medium text-muted-foreground">
                            {d.disputeNumber}
                          </span>
                        ) : null}
                      </h3>
                      <p className="mt-0.5 text-[12px] text-muted-foreground">
                        Opened {prettyDate(d.openedAt ?? d.createdAt)}
                        {d.saleNumber ? ` · sale ${d.saleNumber}` : ''}
                        {d.reason ? ` · ${d.reason.replaceAll('_', ' ')}` : ''}
                        {d.resolvedAt ? ` · resolved ${prettyDate(d.resolvedAt)}` : ''}
                      </p>
                    </div>
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground capitalize">
                      {d.statusLabel ?? 'Recorded'}
                    </span>
                  </div>
                </article>
              ))
            )}
          </section>
        </>
      )}
    </div>
  );
}
