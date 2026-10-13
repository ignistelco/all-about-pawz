'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// My Invoices — the customer's canonical invoices (public.acct_ar_invoices
// via /api/customer/invoices): what's owed, what's paid, when it's due.
// Read-only by design: online invoice payment isn't a wired path yet, so
// the page says where payments are made and links Receipts for the ones
// already recorded — no dead pay button.
// ============================================================================

interface CustomerInvoice {
  id: string;
  number: string;
  status: string;
  total: number;
  balanceDue: number;
  amountPaid: number | null;
  dueDate: string | null;
  sentAt: string | null;
  paidAt: string | null;
  issuedAt: string | null;
}

const statusTone = (inv: CustomerInvoice) =>
  inv.balanceDue <= 0 || inv.status === 'PAID'
    ? 'bg-success/10 text-success border-success/20'
    : 'bg-warning/10 text-warning border-warning/20';

const statusLabel = (inv: CustomerInvoice) =>
  inv.balanceDue <= 0 || inv.status === 'PAID' ? 'Paid' : inv.balanceDue < inv.total ? 'Partially paid' : 'Unpaid';

const fmtDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function CustomerInvoicesPage() {
  const [invoices, setInvoices] = useState<CustomerInvoice[]>([]);
  const [totalBalance, setTotalBalance] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/customer/invoices', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { invoices: [], totalBalance: 0 }))
      .then((d) => {
        setInvoices(Array.isArray(d.invoices) ? d.invoices : []);
        setTotalBalance(typeof d.totalBalance === 'number' ? d.totalBalance : 0);
      })
      .catch(() => setInvoices([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <FileText className="size-5" /> My Invoices
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Invoices from the salon for services and products.
          {totalBalance > 0 && (
            <> Balance owed: <span className="font-semibold text-foreground">${totalBalance.toFixed(2)}</span></>
          )}
        </p>
      </div>

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading invoices…</p>
      ) : invoices.length === 0 ? (
        <div className="border border-border rounded-2xl p-10 text-center text-muted-foreground">
          <FileText className="size-10 mx-auto mb-3 opacity-30" />
          <p className="text-[14px] font-medium text-foreground">No invoices yet</p>
          <p className="text-[12px] mt-1">
            When the salon invoices you for a visit or an order, it will appear here.
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            {invoices.map((inv) => (
              <div key={inv.id} className="border border-border rounded-2xl p-4 flex items-center gap-4 bg-card">
                <div className="size-10 rounded-full bg-muted flex items-center justify-center shrink-0">
                  <FileText className="size-4.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold truncate">Invoice {inv.number}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {fmtDate(inv.issuedAt)}
                    {inv.dueDate && inv.balanceDue > 0 && <> · Due {fmtDate(inv.dueDate)}</>}
                    {inv.paidAt && <> · Paid {fmtDate(inv.paidAt)}</>}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[15px] font-bold">${inv.total.toFixed(2)}</p>
                  {inv.balanceDue > 0 && (
                    <p className="text-[11px] text-muted-foreground">${inv.balanceDue.toFixed(2)} owed</p>
                  )}
                  <span className={cn('inline-block text-[10px] font-medium px-2 py-0.5 rounded-full border', statusTone(inv))}>
                    {statusLabel(inv)}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[12px] text-muted-foreground">
            Invoices are settled at the salon or over the phone — payments we&apos;ve recorded show under{' '}
            <Link href="/customer/receipts" className="font-medium text-foreground underline underline-offset-2">
              Receipts
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
}
