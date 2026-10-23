'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, PiggyBank, Search } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Deposits — §7.5 as a scoped surface INSIDE the employee portal (Sunny,
// 2026-10-14). The location's deposit registry for assigned front-desk
// staff: whose money is held, how much, since when, and where it landed
// — from GET /api/employee/modules/deposits. Staff at write level or
// above also work the registry: Collect takes a new deposit in, and
// each held deposit resolves in place (Apply to an invoice / Release /
// Forfeit / Refund) through POST /deposits and /deposits/[id] — the
// same acts, in the same shapes, as the admin finance actions, so the
// two doors never disagree about the same deposit or invoice. The API
// enforces the assignment; a person without it gets the plain
// not-part-of-your-role state.
// ============================================================================

interface DepositRow {
  id: string;
  deposit_number: string;
  amount: number;
  currency: string | null;
  method: string | null;
  status: string;
  deposit_type: string | null;
  collected_at: string | null;
  customer_name: string | null;
  customer_email: string | null;
  pet_name: string | null;
  applied_invoice_number: string | null;
}

interface Summary {
  held_count: number;
  held_total: number;
  applied_count: number;
  total_count: number;
}

interface CustomerOpt {
  id: string;
  name: string | null;
  email: string | null;
}

interface OpenInvoice {
  id: string;
  invoice_number: string;
  balance_due: number;
}

const TZ = 'America/Chicago';
const fmtWhen = (iso: string | null) =>
  iso
    ? `${new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })} · ${new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}`
    : null;
const money = (n: number) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_LABEL: Record<string, string> = {
  held: 'Held',
  applied: 'Applied',
  released: 'Released',
  forfeited: 'Forfeited',
  refunded: 'Refunded',
};
const STATUS_CLS: Record<string, string> = {
  held: 'bg-warning/10 text-warning border-warning/20',
  applied: 'bg-success/10 text-success border-success/20',
  refunded: 'bg-primary/10 text-primary border-primary/20',
};
const TYPE_LABEL: Record<string, string> = {
  booking: 'Booking',
  security: 'Security',
  package_prepay: 'Package prepay',
  no_show_hold: 'No-show hold',
  other: 'Other',
};

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeDepositsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [accessLevel, setAccessLevel] = useState<string>('read');
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [openInvoices, setOpenInvoices] = useState<OpenInvoice[]>([]);
  const [collectCustomer, setCollectCustomer] = useState('');
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState('card');
  const [collectType, setCollectType] = useState('booking');
  const [collecting, setCollecting] = useState(false);
  const [applyInvoice, setApplyInvoice] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<{ id: string; action: 'apply' | 'release' | 'forfeit' | 'refund' } | null>(null);
  const [acting, setActing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  const canWrite = accessLevel === 'write' || accessLevel === 'full';

  const load = useCallback(
    async (search: string, st: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId });
        if (search.trim()) qs.set('q', search.trim());
        if (st) qs.set('status', st);
        const res = await fetch(`/api/employee/modules/deposits?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setDeposits([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load deposits');
        setDeposits(Array.isArray(j.deposits) ? j.deposits : []);
        if (j.summary) setSummary(j.summary);
        if (typeof j.accessLevel === 'string') setAccessLevel(j.accessLevel);
        if (Array.isArray(j.customers)) {
          setCustomers(j.customers);
          setCollectCustomer((cur) => cur || j.customers[0]?.id || '');
        }
        if (Array.isArray(j.openInvoices)) setOpenInvoices(j.openInvoices);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load deposits');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  const collect = async () => {
    if (!userId || !collectCustomer) return;
    const amount = parseFloat(collectAmount);
    if (!(amount > 0)) {
      setActError('Enter a deposit amount greater than $0.');
      return;
    }
    setCollecting(true);
    setActError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/employee/modules/deposits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          customer_id: collectCustomer,
          amount,
          method: collectMethod,
          deposit_type: collectType,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to collect the deposit');
      setNotice(`Deposit ${j.depositNumber} collected — ${money(j.amount)} held.`);
      setCollectAmount('');
      await load(q, status);
    } catch (e) {
      setActError(e instanceof Error ? e.message : 'Failed to collect the deposit');
    } finally {
      setCollecting(false);
    }
  };

  const resolveDeposit = async (d: DepositRow) => {
    if (!userId || !confirm || confirm.id !== d.id) return;
    setActing(true);
    setActError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/employee/modules/deposits/${d.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          action: confirm.action,
          invoice_id: confirm.action === 'apply' ? applyInvoice[d.id] || openInvoices[0]?.id : undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to resolve the deposit');
      setNotice(`Deposit ${d.deposit_number} ${j.status}.`);
      setConfirm(null);
      await load(q, status);
    } catch (e) {
      setActError(e instanceof Error ? e.message : 'Failed to resolve the deposit');
    } finally {
      setActing(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('', '');
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => load(q, status), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, status]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Deposits</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Deposits this location is holding, and where each one landed.
        </p>
      </div>

      {summary && !notAssigned && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Held now" value={String(summary.held_count)} />
          <SummaryCard label="Held total" value={money(summary.held_total)} />
          <SummaryCard label="Applied" value={String(summary.applied_count)} />
          <SummaryCard label="All deposits" value={String(summary.total_count)} />
        </div>
      )}

      {canWrite && !notAssigned && (
        <div className="bg-card border border-border rounded-xl shadow-card p-4 space-y-3">
          <p className="text-[13px] font-semibold text-foreground">Collect a deposit</p>
          {customers.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No customers on file to collect a deposit from.</p>
          ) : (
            <div className="flex items-end gap-3 flex-wrap">
              <label className="block min-w-[220px] flex-1 max-w-sm">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Customer</span>
                <select value={collectCustomer} onChange={(e) => setCollectCustomer(e.target.value)} className={inputCls}>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || c.email || 'Customer'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block w-32">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Amount</span>
                <input
                  value={collectAmount}
                  onChange={(e) => setCollectAmount(e.target.value)}
                  inputMode="decimal"
                  placeholder="0.00"
                  className={inputCls}
                />
              </label>
              <label className="block w-36">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Method</span>
                <select value={collectMethod} onChange={(e) => setCollectMethod(e.target.value)} className={inputCls}>
                  <option value="card">Card</option>
                  <option value="cash">Cash</option>
                  <option value="check">Check</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="block w-44">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Type</span>
                <select value={collectType} onChange={(e) => setCollectType(e.target.value)} className={inputCls}>
                  {Object.entries(TYPE_LABEL).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                onClick={collect}
                disabled={collecting || !collectCustomer}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-[13px] font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                {collecting && <Loader2 className="size-4 animate-spin" />} Collect
              </button>
            </div>
          )}
          {notice && <p className="text-[13px] text-success">{notice}</p>}
          {actError && <p className="text-[13px] text-destructive">{actError}</p>}
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative max-w-md flex-1 min-w-[220px]">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search deposit #, customer, or email…"
            className={cn(inputCls, 'pl-9')}
          />
        </div>
        <div className="flex gap-1.5">
          {['', 'held', 'applied', 'released', 'forfeited', 'refunded'].map((s) => (
            <button
              key={s || 'all'}
              onClick={() => setStatus(s)}
              className={cn(
                'px-3 py-2 rounded-lg text-[12px] font-semibold cursor-pointer border',
                status === s
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border',
              )}
            >
              {s === '' ? 'All' : STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading deposits…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <PiggyBank className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Deposits isn’t part of your role. Management sets the areas in each person’s role —
            when Deposits is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={() => load(q, status)}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : deposits.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <PiggyBank className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            {q.trim() || status ? 'No deposits match this view.' : 'No deposits recorded for this location yet.'}
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
          <div className="divide-y divide-border">
            {deposits.map((d) => (
              <div key={d.id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                      {d.deposit_number}
                      <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border', STATUS_CLS[d.status] || 'bg-muted text-muted-foreground border-border')}>
                        {STATUS_LABEL[d.status] || d.status}
                      </span>
                    </p>
                    <p className="text-[12px] text-muted-foreground truncate">
                      {d.customer_name || d.customer_email || 'Customer'}
                      {d.pet_name ? ` · ${d.pet_name}` : ''}
                      {d.deposit_type ? ` · ${TYPE_LABEL[d.deposit_type] || d.deposit_type}` : ''}
                      {d.method ? ` · ${d.method}` : ''}
                      {d.applied_invoice_number ? ` · applied to ${d.applied_invoice_number}` : ''}
                      {d.collected_at ? ` · ${fmtWhen(d.collected_at)}` : ''}
                    </p>
                  </div>
                  <p className="text-[13px] font-semibold text-foreground shrink-0">{money(d.amount)}</p>
                </div>
                {canWrite && d.status === 'held' && (
                  <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                    {confirm?.id === d.id ? (
                      <>
                        <span className="text-[12px] text-foreground">
                          {confirm.action === 'apply'
                            ? `Apply ${d.deposit_number} to ${openInvoices.find((i) => i.id === (applyInvoice[d.id] || openInvoices[0]?.id))?.invoice_number || 'the selected invoice'}?`
                            : `${confirm.action[0].toUpperCase()}${confirm.action.slice(1)} ${d.deposit_number} (${money(d.amount)})?`}
                        </span>
                        <button
                          onClick={() => resolveDeposit(d)}
                          disabled={acting}
                          className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {acting ? 'Working…' : 'Confirm'}
                        </button>
                        <button
                          onClick={() => setConfirm(null)}
                          disabled={acting}
                          className="px-3 py-1.5 rounded-lg bg-card text-muted-foreground border border-border text-[12px] font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        {openInvoices.length > 0 && (
                          <>
                            <select
                              value={applyInvoice[d.id] || openInvoices[0]?.id || ''}
                              onChange={(e) => setApplyInvoice((m) => ({ ...m, [d.id]: e.target.value }))}
                              className="rounded-lg border border-border bg-background px-2 py-1.5 text-[12px] text-foreground"
                            >
                              {openInvoices.map((i) => (
                                <option key={i.id} value={i.id}>
                                  {i.invoice_number} — {money(i.balance_due)} due
                                </option>
                              ))}
                            </select>
                            <button
                              onClick={() => setConfirm({ id: d.id, action: 'apply' })}
                              className="px-3 py-1.5 rounded-lg bg-primary/10 text-primary border border-primary/20 text-[12px] font-semibold cursor-pointer"
                            >
                              Apply
                            </button>
                          </>
                        )}
                        {(['release', 'forfeit', 'refund'] as const).map((a) => (
                          <button
                            key={a}
                            onClick={() => setConfirm({ id: d.id, action: a })}
                            className="px-3 py-1.5 rounded-lg bg-card text-muted-foreground border border-border text-[12px] font-semibold cursor-pointer"
                          >
                            {a[0].toUpperCase() + a.slice(1)}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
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
