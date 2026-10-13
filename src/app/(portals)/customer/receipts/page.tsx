'use client';

import { useEffect, useState } from 'react';
import { Receipt, Store, Scissors } from 'lucide-react';
import { cn } from '@/lib/utils';

interface CustomerReceipt {
  id: string;
  kind: 'pos' | 'salon';
  receiptNumber: string;
  date: string | null;
  amount: number;
  tipAmount: number;
  methodLabel: string;
  status: string;
  saleNumber: string | null;
  saleTotal: number | null;
  reference?: string | null;
}

interface CustomerDeposit {
  id: string;
  depositNumber: string | null;
  amount: number;
  status: string;
  type: string;
  collectedAt: string | null;
  service: string | null;
  dogName: string | null;
  appointmentDate: string | null;
  appointmentTime: string | null;
}

/** Plain-language meaning of each deposit state, for its owner. */
const depositStateLabel = (s: string) =>
  s === 'held'
    ? 'Held — it applies to your appointment and comes off your total'
    : s === 'applied'
      ? 'Applied to your appointment'
      : s === 'released'
        ? 'Released'
        : s === 'refunded'
          ? 'Refunded to you'
          : s === 'forfeited'
            ? 'Forfeited'
            : s;

const statusTone = (s: string) =>
  s === 'succeeded' || s === 'posted'
    ? 'bg-success/10 text-success border-success/20'
    : s === 'pending'
      ? 'bg-warning/10 text-warning border-warning/20'
      : 'bg-muted text-muted-foreground border-border';

const fmtDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export default function CustomerReceiptsPage() {
  const [receipts, setReceipts] = useState<CustomerReceipt[]>([]);
  const [deposits, setDeposits] = useState<CustomerDeposit[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/customer/receipts')
      .then((r) => (r.ok ? r.json() : { receipts: [], deposits: [] }))
      .then((d) => {
        setReceipts(d.receipts || []);
        setDeposits(d.deposits || []);
      })
      .catch(() => {
        setReceipts([]);
        setDeposits([]);
      })
      .finally(() => setLoading(false));
  }, []);

  const totalPaid = receipts
    .filter((r) => r.status === 'succeeded' || r.status === 'posted')
    .reduce((acc, r) => acc + (r.amount || 0), 0);

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Receipt className="size-5" /> Receipts
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Payments you&apos;ve made in the salon and at the register.
          {receipts.length > 0 && <> Total paid: <span className="font-semibold text-foreground">${totalPaid.toFixed(2)}</span></>}
        </p>
      </div>

      {!loading && deposits.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-[15px] font-bold">Deposits</h2>
          {deposits.map((d) => (
            <div key={d.id} className="border border-border rounded-2xl p-4 flex items-center gap-4 bg-card">
              <div className="size-10 rounded-full bg-muted flex items-center justify-center shrink-0">
                <Scissors className="size-4.5" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold truncate">
                  Booking deposit{d.depositNumber ? ` ${d.depositNumber}` : ''}
                  {d.dogName && <span className="text-muted-foreground font-normal"> · {d.dogName}</span>}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {d.service || 'Grooming appointment'}
                  {d.appointmentDate && <> · {d.appointmentDate}{d.appointmentTime ? ` at ${d.appointmentTime}` : ''}</>}
                  {d.collectedAt && <> · Collected {fmtDate(d.collectedAt)}</>}
                </p>
                <p className="text-[11px] text-muted-foreground">{depositStateLabel(d.status)}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[15px] font-bold">${d.amount.toFixed(2)}</p>
                <span className={cn('inline-block text-[10px] font-medium px-2 py-0.5 rounded-full border capitalize', d.status === 'held' ? 'bg-warning/10 text-warning border-warning/20' : 'bg-muted text-muted-foreground border-border')}>
                  {d.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading receipts…</p>
      ) : receipts.length === 0 ? (
        <div className="border border-border rounded-2xl p-10 text-center text-muted-foreground">
          <Receipt className="size-10 mx-auto mb-3 opacity-30" />
          <p className="text-[14px] font-medium text-foreground">No receipts yet</p>
          <p className="text-[12px] mt-1">
            Receipts from in-store purchases and salon checkouts will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {receipts.map((r) => (
            <div key={r.id} className="border border-border rounded-2xl p-4 flex items-center gap-4 bg-card">
              <div className="size-10 rounded-full bg-muted flex items-center justify-center shrink-0">
                {r.kind === 'pos' ? <Store className="size-4.5" /> : <Scissors className="size-4.5" />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold truncate">
                  Receipt {r.receiptNumber}
                  {r.saleNumber && <span className="text-muted-foreground font-normal"> · Sale {r.saleNumber}</span>}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {fmtDate(r.date)} · {r.kind === 'pos' ? 'In-store' : 'Salon checkout'} · {r.methodLabel}
                  {r.tipAmount > 0 && <> · incl. ${r.tipAmount.toFixed(2)} tip</>}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[15px] font-bold">${r.amount.toFixed(2)}</p>
                <span className={cn('inline-block text-[10px] font-medium px-2 py-0.5 rounded-full border capitalize', statusTone(r.status))}>
                  {r.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
