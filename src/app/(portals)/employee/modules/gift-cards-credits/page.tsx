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
// is the Check Card Balance act. Read-only: issuing, adding value, and
// redeeming settle through the register; this surface reports balances
// truthfully and moves no value. The API enforces the assignment; a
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
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load gift cards & credits');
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
                    <div key={c.id} className="px-4 py-3 flex items-center gap-3">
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
                    <div key={c.id} className="px-4 py-3 flex items-center gap-3">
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
