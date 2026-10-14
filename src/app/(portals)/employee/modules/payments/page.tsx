'use client';

import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Loader2, Search } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Payments — §7.3 as a scoped surface INSIDE the employee portal (Sunny,
// 2026-10-14). The location's payment ledger for assigned staff: what
// came in, when, how, from whom, and what it settled — from
// GET /api/employee/modules/payments. Read-only by design: payments are
// recorded against an invoice (Invoices surface) or at the register.
// The API enforces the assignment; a person without it gets the plain
// not-part-of-your-role state (the API 403s).
// ============================================================================

interface PaymentRow {
  id: string;
  payment_number: string;
  amount: number;
  status: string;
  created_at: string;
  method_name: string | null;
  method_type: string | null;
  customer_name: string | null;
  customer_email: string | null;
  invoice_number: string | null;
}

interface Summary {
  total_rows: number;
  received_total: number;
  received_count: number;
  pending_count: number;
  refunded_count: number;
}

const TZ = 'America/Chicago';
const fmtWhen = (iso: string | null) =>
  iso
    ? `${new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })} · ${new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`
    : null;
const money = (n: number) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_LABEL: Record<string, string> = {
  succeeded: 'Received',
  captured: 'Received',
  pending: 'Pending',
  processing: 'Processing',
  authorized: 'Authorized',
  refunded: 'Refunded',
  partially_refunded: 'Partially refunded',
  failed: 'Failed',
  cancelled: 'Cancelled',
  disputed: 'Disputed',
};
const STATUS_CLS: Record<string, string> = {
  succeeded: 'bg-success/10 text-success border-success/20',
  captured: 'bg-success/10 text-success border-success/20',
  refunded: 'bg-warning/10 text-warning border-warning/20',
  partially_refunded: 'bg-warning/10 text-warning border-warning/20',
  failed: 'bg-destructive/10 text-destructive border-destructive/20',
  cancelled: 'bg-destructive/10 text-destructive border-destructive/20',
  disputed: 'bg-destructive/10 text-destructive border-destructive/20',
};

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeePaymentsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');

  const load = useCallback(
    async (search: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId });
        if (search.trim()) qs.set('q', search.trim());
        const res = await fetch(`/api/employee/modules/payments?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setPayments([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load payments');
        setPayments(Array.isArray(j.payments) ? j.payments : []);
        if (j.summary) setSummary(j.summary);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load payments');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('');
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => load(q), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Payments</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Money in at this location — every payment, what it settled, and how it was taken.
        </p>
      </div>

      {summary && !notAssigned && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Received" value={money(summary.received_total)} />
          <SummaryCard label="Payments received" value={String(summary.received_count)} />
          <SummaryCard label="Pending" value={String(summary.pending_count)} />
          <SummaryCard label="Refunded" value={String(summary.refunded_count)} />
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search payment #, customer, or invoice #…"
          className={cn(inputCls, 'pl-9')}
        />
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading payments…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <CreditCard className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Payments isn’t part of your role. Management sets the areas in each person’s role —
            when Payments is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={() => load(q)}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : payments.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <CreditCard className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            {q.trim() ? `No payments match “${q.trim()}”.` : 'No payments recorded for this location yet.'}
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
          <div className="divide-y divide-border">
            {payments.map((p) => (
              <div key={p.id} className="px-4 py-3 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                    {p.payment_number}
                    <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border', STATUS_CLS[p.status] || 'bg-muted text-muted-foreground border-border')}>
                      {STATUS_LABEL[p.status] || p.status}
                    </span>
                  </p>
                  <p className="text-[12px] text-muted-foreground truncate">
                    {p.customer_name || p.customer_email || 'Customer'} · {p.method_name || '—'}
                    {p.invoice_number ? ` · invoice ${p.invoice_number}` : ''} · {fmtWhen(p.created_at)}
                  </p>
                </div>
                <p className="text-[13px] font-semibold text-foreground shrink-0">{money(p.amount)}</p>
              </div>
            ))}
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
