'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, FileText, Loader2, Search, X } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Invoices — §7.4 as a scoped surface INSIDE the employee portal (Sunny,
// 2026-10-14). The location's receivables book for assigned reception /
// accounts staff: canonical balances (total − paid − credited −
// deposits), the invoice detail with its lines and settlements, and —
// at write level and above — Record Payment, which runs the platform's
// own B.3 record-payment spine through
// POST /api/employee/modules/invoices/[id]/payments. The API enforces
// the assignment and level; a person without the assignment gets the
// plain not-part-of-your-role state (the API 403s).
// ============================================================================

interface InvoiceRow {
  id: string;
  invoice_number: string;
  invoice_date: string | null;
  due_date: string | null;
  status: string;
  total: number;
  amount_paid: number;
  amount_credited: number;
  deposit_paid: number;
  balance: number;
  past_due: boolean;
  paid_at: string | null;
  customer_name: string | null;
  customer_email: string | null;
}

interface InvoiceDetail {
  invoice: InvoiceRow & {
    terms: string | null;
    notes: string | null;
    subtotal: number;
    tax_total: number;
    discount_total: number;
    sent_at: string | null;
  };
  lines: { description: string; quantity: number; unit_price: number; discount_amount: number; line_subtotal: number; tax_amount: number }[];
  payments: { payment_number: string; amount: number; status: string; created_at: string; method_name: string | null }[];
  deposits: { deposit_number: string; amount: number; status: string; collected_at: string | null }[];
  accessLevel: string;
}

interface Summary {
  open_count: number;
  open_balance: number;
  past_due_count: number;
  past_due_balance: number;
  paid_count: number;
}

const TZ = 'America/Chicago';
const fmtDay = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })
    : null;
const fmtWhen = (iso: string | null) =>
  iso
    ? `${fmtDay(iso)} · ${new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`
    : null;
const money = (n: number) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_LABEL: Record<string, string> = {
  posted: 'Open',
  partially_paid: 'Partial',
  paid: 'Paid',
  draft: 'Draft',
  void: 'Void',
  cancelled: 'Cancelled',
  closed: 'Closed',
  rejected: 'Rejected',
};
const STATUS_CLS: Record<string, string> = {
  paid: 'bg-success/10 text-success border-success/20',
  partially_paid: 'bg-warning/10 text-warning border-warning/20',
  posted: 'bg-primary/10 text-primary border-primary/20',
  void: 'bg-destructive/10 text-destructive border-destructive/20',
  cancelled: 'bg-destructive/10 text-destructive border-destructive/20',
};

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeInvoicesPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [accessLevel, setAccessLevel] = useState<string>('read');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<'open' | 'paid' | 'all'>('open');
  const [notice, setNotice] = useState<string | null>(null);

  const canWrite = accessLevel === 'write' || accessLevel === 'full';

  const load = useCallback(
    async (search: string, sc: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId, scope: sc });
        if (search.trim()) qs.set('q', search.trim());
        const res = await fetch(`/api/employee/modules/invoices?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setInvoices([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load invoices');
        setInvoices(Array.isArray(j.invoices) ? j.invoices : []);
        if (j.summary) setSummary(j.summary);
        if (typeof j.accessLevel === 'string') setAccessLevel(j.accessLevel);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load invoices');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('', 'open');
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => load(q, scope), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, scope]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Invoices</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          This location’s receivables — what is owed, by whom, and what has settled.
        </p>
      </div>

      {notice && (
        <p className="text-[13px] text-success bg-success/10 border border-success/20 rounded-lg px-3 py-2">{notice}</p>
      )}

      {summary && !notAssigned && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Open invoices" value={String(summary.open_count)} />
          <SummaryCard label="Balance owed" value={money(summary.open_balance)} />
          <SummaryCard
            label="Past due"
            value={`${summary.past_due_count} · ${money(summary.past_due_balance)}`}
            warn={summary.past_due_count > 0}
          />
          <SummaryCard label="Paid invoices" value={String(summary.paid_count)} />
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative max-w-md flex-1 min-w-[220px]">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search invoice number, customer, or email…"
            className={cn(inputCls, 'pl-9')}
          />
        </div>
        <div className="flex gap-1.5">
          {(['open', 'paid', 'all'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setScope(s)}
              className={cn(
                'px-3 py-2 rounded-lg text-[12px] font-semibold cursor-pointer border',
                scope === s
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border',
              )}
            >
              {s === 'open' ? 'Open' : s === 'paid' ? 'Paid' : 'All'}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading invoices…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <FileText className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Invoices isn’t part of your role. Management sets the areas in each person’s role —
            when Invoices is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={() => load(q, scope)}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : invoices.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <FileText className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            {q.trim()
              ? `No invoices match “${q.trim()}”.`
              : scope === 'open'
                ? 'No open invoices for this location.'
                : 'No invoices in this view.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {invoices.map((inv) => (
            <InvoiceCard
              key={inv.id}
              inv={inv}
              userId={userId}
              canWrite={canWrite}
              onPaid={(msg) => {
                setNotice(msg);
                load(q, scope);
              }}
              onError={(msg) => setError(msg)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-xl shadow-card px-4 py-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn('font-bar text-lg font-semibold mt-0.5', warn ? 'text-destructive' : 'text-foreground')}>{value}</p>
    </div>
  );
}

function InvoiceCard({
  inv,
  userId,
  canWrite,
  onPaid,
  onError,
}: {
  inv: InvoiceRow;
  userId: string | undefined;
  canWrite: boolean;
  onPaid: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<InvoiceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [paying, setPaying] = useState(false);

  const openBalance = inv.balance > 0.005 && !['paid', 'void', 'cancelled', 'closed', 'rejected'].includes(inv.status);

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (detail || !userId) return;
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/employee/modules/invoices/${inv.id}?user_id=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load invoice');
      setDetail(j as InvoiceDetail);
      setAmount((j.invoice?.balance ?? inv.balance).toFixed(2));
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to load invoice');
    } finally {
      setDetailLoading(false);
    }
  };

  const recordPayment = async () => {
    if (!userId || paying) return;
    const amt = parseFloat(amount);
    if (!(amt > 0)) {
      onError('Enter a payment amount greater than $0.');
      return;
    }
    setPaying(true);
    try {
      const res = await fetch(`/api/employee/modules/invoices/${inv.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, amount: amt, method, reference: reference.trim() || undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to record payment');
      onPaid(
        `Payment ${j.paymentNumber} recorded on ${inv.invoice_number} — ${money(amt)} by ${method}. Balance now ${money(j.invoice?.balanceDue ?? 0)}.`,
      );
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to record payment');
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
      <button onClick={toggle} className="w-full px-4 py-3 flex items-center gap-3 text-left cursor-pointer">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
            {inv.invoice_number}
            <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border', STATUS_CLS[inv.status] || 'bg-muted text-muted-foreground border-border')}>
              {STATUS_LABEL[inv.status] || inv.status}
            </span>
            {inv.past_due && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-destructive/10 text-destructive border-destructive/20">
                Past due
              </span>
            )}
          </p>
          <p className="text-[12px] text-muted-foreground truncate">
            {inv.customer_name || inv.customer_email || 'Customer'} · {fmtDay(inv.invoice_date) || '—'}
            {inv.due_date ? ` · due ${fmtDay(inv.due_date)}` : ''}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[13px] font-semibold text-foreground">{money(inv.balance)} <span className="text-muted-foreground font-normal">of {money(inv.total)}</span></p>
          <p className="text-[11px] text-muted-foreground">
            paid {money(inv.amount_paid)}
            {inv.amount_credited > 0 ? ` · credited ${money(inv.amount_credited)}` : ''}
            {inv.deposit_paid > 0 ? ` · deposit ${money(inv.deposit_paid)}` : ''}
          </p>
        </div>
        {open ? <X className="size-4 text-muted-foreground shrink-0" /> : <ChevronDown className="size-4 text-muted-foreground shrink-0" />}
      </button>

      {open && (
        <div className="border-t border-border px-4 py-3 space-y-4">
          {detailLoading ? (
            <p className="text-[13px] text-muted-foreground flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" /> Loading detail…
            </p>
          ) : detail ? (
            <>
              {detail.lines.length > 0 && (
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Lines</p>
                  <div className="divide-y divide-border">
                    {detail.lines.map((l, i) => (
                      <div key={i} className="py-1.5 flex items-baseline gap-3 text-[13px]">
                        <span className="flex-1 text-foreground">{l.description}</span>
                        <span className="text-muted-foreground">
                          {l.quantity} × {money(l.unit_price)}
                        </span>
                        <span className="font-medium text-foreground">{money(l.line_subtotal + l.tax_amount - l.discount_amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {detail.payments.length > 0 && (
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Payments</p>
                  <div className="divide-y divide-border">
                    {detail.payments.map((p) => (
                      <div key={p.payment_number} className="py-1.5 flex items-baseline gap-3 text-[13px]">
                        <span className="flex-1 text-foreground">
                          {p.payment_number} <span className="text-muted-foreground">· {p.method_name || '—'} · {fmtWhen(p.created_at)}</span>
                        </span>
                        <span className="font-medium text-foreground">{money(p.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {detail.deposits.length > 0 && (
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Deposits applied</p>
                  <div className="divide-y divide-border">
                    {detail.deposits.map((d) => (
                      <div key={d.deposit_number} className="py-1.5 flex items-baseline gap-3 text-[13px]">
                        <span className="flex-1 text-foreground">
                          {d.deposit_number} <span className="text-muted-foreground">· {d.status}</span>
                        </span>
                        <span className="font-medium text-foreground">{money(d.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {canWrite && openBalance ? (
                <div className="bg-muted/40 border border-border rounded-lg p-3">
                  <p className="text-[12px] font-semibold text-foreground mb-2">Record payment</p>
                  <div className="flex gap-2 flex-wrap items-end">
                    <label className="block">
                      <span className="text-[11px] text-muted-foreground">Amount</span>
                      <input
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        inputMode="decimal"
                        className={cn(inputCls, 'w-32')}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-muted-foreground">Method</span>
                      <select value={method} onChange={(e) => setMethod(e.target.value)} className={cn(inputCls, 'w-32')}>
                        <option value="cash">Cash</option>
                        <option value="card">Card</option>
                        <option value="check">Check</option>
                        <option value="venmo">Venmo</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label className="block flex-1 min-w-[140px]">
                      <span className="text-[11px] text-muted-foreground">Reference (optional)</span>
                      <input
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="Check #, auth code…"
                        className={inputCls}
                      />
                    </label>
                    <button
                      onClick={recordPayment}
                      disabled={paying}
                      className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {paying ? 'Recording…' : 'Record payment'}
                    </button>
                  </div>
                </div>
              ) : openBalance ? (
                <p className="text-[12px] text-muted-foreground">
                  Your level here is read-only — recording a payment takes a write assignment.
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-[13px] text-muted-foreground">Detail unavailable.</p>
          )}
        </div>
      )}
    </div>
  );
}
