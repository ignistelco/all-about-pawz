'use client';

// Tax summary (Data Graph E3) — the tax charged on the customer's own
// invoices, by year. There is no customer tax-documents store; the
// invoice record is the customer's tax record, and this page reads it
// straight from acct_ar_invoices via /api/customer/taxes.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

interface TaxInvoice {
  id: string;
  invoiceNumber: string | null;
  status: string | null;
  issueDate: string | null;
  subtotal: number | null;
  taxTotal: number | null;
  discountTotal: number | null;
  total: number | null;
  amountPaid: number | null;
  taxYear: number;
}

interface TaxYear {
  year: number;
  invoiceCount: number;
  taxTotal: number;
  taxableSubtotal: number;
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

export default function CustomerTaxesPage() {
  const [invoices, setInvoices] = useState<TaxInvoice[] | null>(null);
  const [years, setYears] = useState<TaxYear[]>([]);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch('/api/customer/taxes')
      .then(async (r) => {
        if (r.status === 401) {
          setUnauthorized(true);
          return null;
        }
        if (!r.ok) {
          setPageError('Could not load your tax summary right now.');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d) return;
        setInvoices((d.invoices ?? []) as TaxInvoice[]);
        setYears((d.years ?? []) as TaxYear[]);
      })
      .catch(() => setPageError('Could not load your tax summary right now.'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loading = invoices === null && !unauthorized && !pageError;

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
          Tax Summary
        </h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          The sales tax charged on your invoices, year by year — the same
          figures on the invoices themselves, gathered in one place.
        </p>
      </div>

      {unauthorized ? (
        <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
          <h2 className="text-[20px] font-semibold text-foreground">Sign in to see your tax summary</h2>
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
      ) : invoices && invoices.length === 0 ? (
        <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted">
            <ReceiptText className="size-7 text-primary" />
          </div>
          <h2 className="mt-4 text-[18px] font-semibold text-foreground">No taxed invoices yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-[13.5px] leading-relaxed text-muted-foreground">
            You don&apos;t have any invoices yet, so there&apos;s no tax to
            summarize. When an invoice is issued to you, its tax shows here.
          </p>
        </div>
      ) : (
        <>
          {years.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {years.map((y) => (
                <div key={y.year} className="rounded-xl border bg-card p-5 shadow-sm">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {y.year} · {y.invoiceCount} {y.invoiceCount === 1 ? 'invoice' : 'invoices'}
                  </p>
                  <p className="mt-2 text-[24px] font-semibold tabular-nums text-foreground">
                    {money(y.taxTotal)}
                    <span className="ml-2 text-[12px] font-medium text-muted-foreground">tax paid</span>
                  </p>
                  <p className="mt-1 text-[12.5px] text-muted-foreground">
                    on {money(y.taxableSubtotal)} of invoiced charges
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
            <div className="divide-y divide-border">
              {invoices?.map((i) => (
                <div key={i.id} className="flex flex-wrap items-baseline justify-between gap-3 px-5 py-4">
                  <div>
                    <p className="text-[14px] font-semibold text-foreground">
                      {i.invoiceNumber ?? 'Invoice'}
                      {i.status ? (
                        <span className="ml-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {i.status.replaceAll('_', ' ')}
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      {prettyDate(i.issueDate)} · subtotal {money(i.subtotal)} · total {money(i.total)}
                    </p>
                  </div>
                  <p className="text-[14px] font-semibold tabular-nums text-foreground">
                    {money(i.taxTotal)}
                    <span className="ml-1.5 text-[11.5px] font-medium text-muted-foreground">tax</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
          <p className="text-[12px] text-muted-foreground">
            Full invoice detail lives under{' '}
            <Link href="/customer/invoices" className="font-semibold text-primary hover:underline">
              Billing &amp; Invoices
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
}
