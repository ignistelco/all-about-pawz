'use client';

import { useCallback, useEffect, useState } from 'react';
import { Gift, Loader2, Search } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Gift Cards & Credits — §7.7 as a scoped surface INSIDE the employee
// portal (Sunny, 2026-10-14). The desk's balance book for assigned
// staff: what is left on a card, what credit a customer holds, and the
// location's outstanding totals — from
// GET /api/employee/modules/gift-cards-credits. Searching a card number
// is the Check Card Balance act. Staff at write level also work the
// book here: Issue a card, Issue a credit, Redeem against a card or a
// credit, and Add value to a card — the same acts, in the same shapes,
// as the admin finance actions. The API enforces the assignment; a
// person without it gets the plain not-part-of-your-role state.
// ============================================================================

interface CardRow {
  id: string;
  card_number: string;
  card_format: string | null;
  initial_value: number;
  balance: number;
  status: string;
  issued_at: string | null;
  expires_at: string | null;
  last_used_at: string | null;
  recipient_name: string | null;
  holder_name: string | null;
}

interface CreditRow {
  id: string;
  credit_number: string;
  original_amount: number;
  balance: number;
  status: string;
  issued_at: string | null;
  expires_at: string | null;
  customer_name: string | null;
  customer_email: string | null;
}

interface Summary {
  card_balance_outstanding: number;
  cards_active: number;
  credits_outstanding: number;
  credits_active: number;
}

const TZ = 'America/Chicago';
const fmtDay = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })
    : null;
const money = (n: number) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const CARD_LABEL: Record<string, string> = {
  active: 'Active',
  redeemed: 'Redeemed',
  partially_redeemed: 'Partially redeemed',
  expired: 'Expired',
  cancelled: 'Cancelled',
  replaced: 'Replaced',
  converted: 'Converted',
};
const CREDIT_LABEL: Record<string, string> = {
  active: 'Active',
  partially_used: 'Partially used',
  used: 'Used',
  expired: 'Expired',
  revoked: 'Revoked',
};
const liveCls = 'bg-success/10 text-success border-success/20';
const midCls = 'bg-warning/10 text-warning border-warning/20';
const deadCls = 'bg-muted text-muted-foreground border-border';
const statusCls = (s: string) =>
  s === 'active' ? liveCls : s === 'partially_redeemed' || s === 'partially_used' ? midCls : deadCls;

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeGiftCardsCreditsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [cards, setCards] = useState<CardRow[]>([]);
  const [credits, setCredits] = useState<CreditRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');
  const [accessLevel, setAccessLevel] = useState<string>('read');
  const [customers, setCustomers] = useState<{ id: string; name: string | null; email: string | null }[]>([]);
  const [cardAmount, setCardAmount] = useState('');
  const [cardCustomer, setCardCustomer] = useState('');
  const [cardRecipient, setCardRecipient] = useState('');
  const [creditAmount, setCreditAmount] = useState('');
  const [creditCustomer, setCreditCustomer] = useState('');
  const [creditExpires, setCreditExpires] = useState('');
  const [issuing, setIssuing] = useState<'card' | 'credit' | null>(null);
  const [rowAmount, setRowAmount] = useState<Record<string, string>>({});
  const [actingKey, setActingKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  const canWrite = accessLevel === 'write' || accessLevel === 'full';

  const load = useCallback(
    async (search: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId });
        if (search.trim()) qs.set('q', search.trim());
        const res = await fetch(`/api/employee/modules/gift-cards-credits?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setCards([]);
          setCredits([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load gift cards & credits');
        setCards(Array.isArray(j.cards) ? j.cards : []);
        setCredits(Array.isArray(j.credits) ? j.credits : []);
        if (j.summary) setSummary(j.summary);
        if (typeof j.accessLevel === 'string') setAccessLevel(j.accessLevel);
        if (Array.isArray(j.customers)) {
          setCustomers(j.customers);
          setCreditCustomer((cur) => cur || j.customers[0]?.id || '');
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load gift cards & credits');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  const issue = async (which: 'card' | 'credit') => {
    if (!userId || issuing) return;
    const amount = parseFloat(which === 'card' ? cardAmount : creditAmount);
    if (!(amount > 0)) {
      setActError('Enter an amount greater than $0.');
      return;
    }
    if (which === 'credit' && !creditCustomer) {
      setActError('Pick the customer the credit goes to.');
      return;
    }
    setIssuing(which);
    setActError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/employee/modules/gift-cards-credits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          action: which === 'card' ? 'issue_card' : 'issue_credit',
          amount,
          customer_id: which === 'card' ? cardCustomer || undefined : creditCustomer,
          recipient_name: which === 'card' ? cardRecipient.trim() || undefined : undefined,
          expires_at: which === 'credit' ? creditExpires || undefined : undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to issue');
      setNotice(
        which === 'card'
          ? `Gift card ${j.cardNumber} issued — ${money(amount)} on it.`
          : `Store credit ${j.creditNumber} issued — ${money(amount)}.`,
      );
      if (which === 'card') {
        setCardAmount('');
        setCardRecipient('');
      } else {
        setCreditAmount('');
        setCreditExpires('');
      }
      await load(q);
    } catch (e) {
      setActError(e instanceof Error ? e.message : 'Failed to issue');
    } finally {
      setIssuing(null);
    }
  };

  const rowAct = async (kind: 'card' | 'credit', id: string, action: 'redeem' | 'add_value', label: string) => {
    if (!userId || actingKey) return;
    const amount = parseFloat(rowAmount[id] || '');
    if (!(amount > 0)) {
      setActError('Enter an amount greater than $0.');
      return;
    }
    const key = `${kind}:${id}:${action}`;
    setActingKey(key);
    setActError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/employee/modules/gift-cards-credits/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, kind, action, amount }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to apply');
      setNotice(`${label}: ${money(amount)} applied — new balance ${money(j.balance)}.`);
      setRowAmount((m) => ({ ...m, [id]: '' }));
      await load(q);
    } catch (e) {
      setActError(e instanceof Error ? e.message : 'Failed to apply');
    } finally {
      setActingKey(null);
    }
  };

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
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Gift Cards &amp; Credits</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Balances at this location — search a card or credit number to check what is left on it.
        </p>
      </div>

      {summary && !notAssigned && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <SummaryCard label="Card balance outstanding" value={money(summary.card_balance_outstanding)} />
          <SummaryCard label="Cards in play" value={String(summary.cards_active)} />
          <SummaryCard label="Credits outstanding" value={money(summary.credits_outstanding)} />
          <SummaryCard label="Credits open" value={String(summary.credits_active)} />
        </div>
      )}

      {canWrite && !notAssigned && (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="bg-card border border-border rounded-xl shadow-card p-4 space-y-3">
            <p className="text-[13px] font-semibold text-foreground">Issue a gift card</p>
            <div className="flex items-end gap-3 flex-wrap">
              <label className="block w-28">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Amount</span>
                <input value={cardAmount} onChange={(e) => setCardAmount(e.target.value)} inputMode="decimal" placeholder="0.00" className={inputCls} />
              </label>
              <label className="block min-w-[160px] flex-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Buyer / holder</span>
                <select value={cardCustomer} onChange={(e) => setCardCustomer(e.target.value)} className={inputCls}>
                  <option value="">No customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || c.email || 'Customer'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block min-w-[140px] flex-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Recipient (a gift)</span>
                <input value={cardRecipient} onChange={(e) => setCardRecipient(e.target.value)} placeholder="Recipient name" className={inputCls} />
              </label>
              <button
                onClick={() => issue('card')}
                disabled={issuing !== null}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-[13px] font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                {issuing === 'card' && <Loader2 className="size-4 animate-spin" />} Issue card
              </button>
            </div>
          </div>
          <div className="bg-card border border-border rounded-xl shadow-card p-4 space-y-3">
            <p className="text-[13px] font-semibold text-foreground">Issue store credit</p>
            <div className="flex items-end gap-3 flex-wrap">
              <label className="block w-28">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Amount</span>
                <input value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} inputMode="decimal" placeholder="0.00" className={inputCls} />
              </label>
              <label className="block min-w-[160px] flex-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Customer</span>
                <select value={creditCustomer} onChange={(e) => setCreditCustomer(e.target.value)} className={inputCls}>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || c.email || 'Customer'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block w-40">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Expires (optional)</span>
                <input type="date" value={creditExpires} onChange={(e) => setCreditExpires(e.target.value)} className={inputCls} />
              </label>
              <button
                onClick={() => issue('credit')}
                disabled={issuing !== null || customers.length === 0}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-[13px] font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                {issuing === 'credit' && <Loader2 className="size-4 animate-spin" />} Issue credit
              </button>
            </div>
          </div>
        </div>
      )}
      {(notice || actError) && (
        <div>
          {notice && <p className="text-[13px] text-success">{notice}</p>}
          {actError && <p className="text-[13px] text-destructive">{actError}</p>}
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Card #, credit #, recipient, or customer…"
          className={cn(inputCls, 'pl-9')}
        />
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading gift cards &amp; credits…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <Gift className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Gift Cards &amp; Credits isn’t part of your role. Management sets the areas in each person’s role —
            when Gift Cards &amp; Credits is one of yours, it appears here as a regular page.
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
            <h2 className="text-[13px] font-semibold text-foreground">Gift cards</h2>
            {cards.length === 0 ? (
              <div className="bg-card border border-border rounded-xl shadow-card p-6 text-center">
                <p className="text-[13px] text-muted-foreground">
                  {q.trim() ? `No gift cards match “${q.trim()}”.` : 'No gift cards issued at this location yet.'}
                </p>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
                <div className="divide-y divide-border">
                  {cards.map((c) => (
                    <div key={c.id} className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                            {c.card_number}
                            <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border', statusCls(c.status))}>
                              {CARD_LABEL[c.status] || c.status}
                            </span>
                          </p>
                          <p className="text-[12px] text-muted-foreground truncate">
                            {c.card_format ? `${c.card_format} · ` : ''}
                            {c.recipient_name ? `for ${c.recipient_name} · ` : ''}
                            {c.holder_name ? `held by ${c.holder_name} · ` : ''}
                            issued {fmtDay(c.issued_at) || '—'}
                            {c.expires_at ? ` · expires ${fmtDay(c.expires_at)}` : ''}
                            {c.last_used_at ? ` · last used ${fmtDay(c.last_used_at)}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[13px] font-semibold text-foreground">{money(c.balance)}</p>
                          <p className="text-[11px] text-muted-foreground">of {money(c.initial_value)}</p>
                        </div>
                      </div>
                      {canWrite && (c.status === 'active' || c.status === 'partially_redeemed') && (
                        <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                          <input
                            value={rowAmount[c.id] || ''}
                            onChange={(e) => setRowAmount((m) => ({ ...m, [c.id]: e.target.value }))}
                            inputMode="decimal"
                            placeholder="0.00"
                            className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-[12px] text-foreground"
                          />
                          <button
                            onClick={() => rowAct('card', c.id, 'redeem', `Card ${c.card_number}`)}
                            disabled={actingKey !== null}
                            className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Redeem
                          </button>
                          <button
                            onClick={() => rowAct('card', c.id, 'add_value', `Card ${c.card_number}`)}
                            disabled={actingKey !== null}
                            className="px-3 py-1.5 rounded-lg bg-card text-muted-foreground border border-border text-[12px] font-semibold cursor-pointer"
                          >
                            Add value
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-[13px] font-semibold text-foreground">Store credits</h2>
            {credits.length === 0 ? (
              <div className="bg-card border border-border rounded-xl shadow-card p-6 text-center">
                <p className="text-[13px] text-muted-foreground">
                  {q.trim() ? `No store credits match “${q.trim()}”.` : 'No store credits outstanding at this location.'}
                </p>
              </div>
            ) : (
              <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
                <div className="divide-y divide-border">
                  {credits.map((c) => (
                    <div key={c.id} className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-foreground flex items-center gap-2 flex-wrap">
                            {c.credit_number}
                            <span className={cn('text-[10px] font-semibold px-1.5 py-0.5 rounded border', statusCls(c.status))}>
                              {CREDIT_LABEL[c.status] || c.status}
                            </span>
                          </p>
                          <p className="text-[12px] text-muted-foreground truncate">
                            {c.customer_name || c.customer_email || 'Customer'} · issued {fmtDay(c.issued_at) || '—'}
                            {c.expires_at ? ` · expires ${fmtDay(c.expires_at)}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[13px] font-semibold text-foreground">{money(c.balance)}</p>
                          <p className="text-[11px] text-muted-foreground">of {money(c.original_amount)}</p>
                        </div>
                      </div>
                      {canWrite && (c.status === 'active' || c.status === 'partially_used') && (
                        <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                          <input
                            value={rowAmount[c.id] || ''}
                            onChange={(e) => setRowAmount((m) => ({ ...m, [c.id]: e.target.value }))}
                            inputMode="decimal"
                            placeholder="0.00"
                            className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-[12px] text-foreground"
                          />
                          <button
                            onClick={() => rowAct('credit', c.id, 'redeem', `Credit ${c.credit_number}`)}
                            disabled={actingKey !== null}
                            className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Redeem
                          </button>
                        </div>
                      )}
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
