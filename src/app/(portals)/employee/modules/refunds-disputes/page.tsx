'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RotateCcw, Search } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Refunds & Disputes — §7.6 as a scoped surface INSIDE the employee
// portal (Sunny, 2026-10-14). For assigned staff answering customers
// about money already in motion: refund state, dispute state — from
// GET /api/employee/modules/refunds-disputes. Read-only: issuing a
// refund runs the platform's processor path with its approval flow on
// the admin side; this surface reports state truthfully and takes no
// money action. The API enforces the assignment; a person without it
// gets the plain not-part-of-your-role state (the API 403s).
// ============================================================================

interface RefundRow {
  id: string;
  refund_number: string;
  amount: number;
  reason: string | null;
  reason_code: string | null;
  status: string;
  refund_method: string | null;
  requires_approval: boolean;
  created_at: string;
  processed_at: string | null;
  as_store_credit: boolean;
  customer_email: string | null;
}

interface DisputeRow {
  id: string;
  dispute_number: string;
  reason: string | null;
  status: string;
  amount: number;
  opened_at: string | null;
  responded_at: string | null;
  resolved_at: string | null;
  payment_number: string | null;
}

interface Summary {
  refunds_open: number;
  refunds_completed_total: number;
  disputes_open: number;
}

const TZ = 'America/Chicago';
const fmtDay = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })
    : null;
const money = (n: number) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const REFUND_LABEL: Record<string, string> = {
  pending: 'Pending',
  requires_approval: 'Needs approval',
  approved: 'Approved',
  rejected: 'Rejected',
  processing: 'Processing',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  void: 'Void',
};
const DISPUTE_LABEL: Record<string, string> = {
  open: 'Open',
  under_review: 'Under review',
  won: 'Won',
  lost: 'Lost',
  accepted: 'Accepted',
};
const OPEN_CLS = 'bg-warning/10 text-warning border-warning/20';
const DONE_CLS = 'bg-success/10 text-success border-success/20';
const BAD_CLS = 'bg-destructive/10 text-destructive border-destructive/20';
const refundCls = (s: string) =>
  s === 'completed' || s === 'approved'
    ? DONE_CLS
    : s === 'rejected' || s === 'failed' || s === 'void'
      ? BAD_CLS
      : OPEN_CLS;
const disputeCls = (s: string) =>
  s === 'won' ? DONE_CLS : s === 'lost' || s === 'accepted' ? BAD_CLS : OPEN_CLS;

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeRefundsDisputesPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [disputes, setDisputes] = useState<DisputeRow[]>([]);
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
        const res = await fetch(`/api/employee/modules/refunds-disputes?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setRefunds([]);
          setDisputes([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load refunds & disputes');
        setRefunds(Array.isArray(j.refunds) ? j.refunds : []);
        setDisputes(Array.isArray(j.disputes) ? j.disputes : []);
        if (j.summary) setSummary(j.summary);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load refunds & disputes');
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
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Refunds &amp; Disputes</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Money on its way back, and card disputes — the current state of each case at this location.
        </p>
      </div>

      {summary && !notAssigned && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <SummaryCard label="Refunds in progress" value={String(summary.refunds_open)} />
          <SummaryCard label="Refunded to date" value={money(summary.refunds_completed_total)} />
          <SummaryCard label="Disputes open" value={String(summary.disputes_open)} />
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search refund #, dispute #, reason, or email…"
          className={cn(inputCls, 'pl-9')}
        />
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading refunds &amp; disputes…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <RotateCcw className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Refunds &amp; Disputes isn’t part of your role. Management sets the areas in each person’s role —
            when Refunds &amp; Disputes is one of yours, it appears here as a regular page.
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
      ) : (
        <div className="space-y-6">
          <section className="space-y-2">
            <h2 className="text-[13px] font-semibold text-foreground">Refunds</h2>
            {refunds.length === 0 ? (
              <div className="bg-card border border-border rounded-xl shadow-card p-6 text-center">
                <p className="text-[13px] text-muted-foreground">
                  {q.trim() ? `No refunds match “${q.trim()}”.` : 'No refunds recorded for this location.'}
                </p>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
                <div className="divide-y divide-border">
                  {refunds.map((r) => (
                    <div key={r.id} className="px-4 py-3 flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                          {r.refund_number}
                          <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border', refundCls(r.status))}>
                            {REFUND_LABEL[r.status] || r.status}
                          </span>
                          {r.requires_approval && r.status !== 'completed' && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-warning/10 text-warning border-warning/20">
                              Awaiting approval
                            </span>
                          )}
                        </p>
                        <p className="text-[12px] text-muted-foreground truncate">
                          {r.customer_email || 'Customer'}
                          {r.reason ? ` · ${r.reason}` : ''}
                          {r.refund_method ? ` · via ${r.refund_method.replace(/_/g, ' ')}` : ''}
                          {r.as_store_credit ? ' · as store credit' : ''}
                          {` · ${fmtDay(r.created_at)}`}
                          {r.processed_at ? ` · processed ${fmtDay(r.processed_at)}` : ''}
                        </p>
                      </div>
                      <p className="text-[13px] font-semibold text-foreground shrink-0">{money(r.amount)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-[13px] font-semibold text-foreground">Disputes</h2>
            {disputes.length === 0 ? (
              <div className="bg-card border border-border rounded-xl shadow-card p-6 text-center">
                <p className="text-[13px] text-muted-foreground">
                  {q.trim() ? `No disputes match “${q.trim()}”.` : 'No disputes on record for this location.'}
                </p>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
                <div className="divide-y divide-border">
                  {disputes.map((d) => (
                    <div key={d.id} className="px-4 py-3 flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                          {d.dispute_number}
                          <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border', disputeCls(d.status))}>
                            {DISPUTE_LABEL[d.status] || d.status}
                          </span>
                        </p>
                        <p className="text-[12px] text-muted-foreground truncate">
                          {d.reason || 'Card dispute'}
                          {d.payment_number ? ` · payment ${d.payment_number}` : ''}
                          {d.opened_at ? ` · opened ${fmtDay(d.opened_at)}` : ''}
                          {d.resolved_at ? ` · resolved ${fmtDay(d.resolved_at)}` : ''}
                        </p>
                      </div>
                      <p className="text-[13px] font-semibold text-foreground shrink-0">{money(d.amount)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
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
