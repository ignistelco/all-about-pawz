'use client';

import { useEffect, useState } from 'react';

// Telemedicine §14.6 — the vet's earnings dashboard over
// GET /api/telemed/earnings. Every figure is computed on read from
// the real stores (the payload names its source per block) — consults
// and their recorded splits, charges by status, payouts by status,
// and the monthly roll-up. With no consults ever completed, the
// honest state is zeros, stated as zeros.

type Earnings = {
  sessions: { consults: number; grossCents: number; vetPayoutCents: number; platformFeeCents: number };
  charges: {
    byStatus: Array<{ status: string; count: number; vetPayoutCents: number }>;
    pendingCents: number;
    earnedCents: number;
    refundedCents: number;
  };
  payouts: {
    byStatus: Array<{ status: string; count: number; amountCents: number }>;
    awaitingReleaseCents: number;
    frozenCents: number;
    paidOutCents: number;
    nextReleaseAt: string | null;
  };
  monthly: Array<{ month: string; earnedCents: number; paidOutCents: number }>;
};

type Payout = {
  id: string;
  amountCents: number;
  currency: string;
  status: string;
  delayDays: number;
  scheduledReleaseAt: string;
  releaseDue: boolean;
  frozenAt: string | null;
};

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-neutral-200 px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-neutral-400">{label}</div>
      <div className="mt-1 text-lg font-semibold text-neutral-900">{value}</div>
    </div>
  );
}

export default function VetEarningsPage() {
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/telemed/earnings');
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.ok === false) {
        setError(
          body?.message ?? body?.error ?? 'Could not load your earnings.',
        );
        return;
      }
      setEarnings(body?.earnings ?? null);
      setPayouts(Array.isArray(body?.payouts) ? body.payouts : []);
    })().catch(() => setError('Could not load your earnings.'));
  }, []);

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-neutral-900">Earnings</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Computed from your consults, charges, and payouts — nothing here is a
        stored counter.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : !earnings ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : (
        <>
          {earnings.sessions.consults === 0 ? (
            <p className="mt-6 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500">
              No consults yet, so no earnings yet. When a consult completes and
              its charge records, the split appears here.
            </p>
          ) : null}

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Consults" value={String(earnings.sessions.consults)} />
            <Stat label="Gross fees" value={money(earnings.sessions.grossCents)} />
            <Stat label="Your share" value={money(earnings.sessions.vetPayoutCents)} />
            <Stat label="Platform fee" value={money(earnings.sessions.platformFeeCents)} />
            <Stat label="Earned (charges)" value={money(earnings.charges.earnedCents)} />
            <Stat label="Pending charges" value={money(earnings.charges.pendingCents)} />
            <Stat label="Refunded" value={money(earnings.charges.refundedCents)} />
            <Stat label="Paid out" value={money(earnings.payouts.paidOutCents)} />
            <Stat label="Awaiting release" value={money(earnings.payouts.awaitingReleaseCents)} />
            <Stat label="Frozen" value={money(earnings.payouts.frozenCents)} />
            <Stat
              label="Next release"
              value={
                earnings.payouts.nextReleaseAt
                  ? new Date(earnings.payouts.nextReleaseAt).toLocaleDateString()
                  : '—'
              }
            />
          </div>

          {earnings.monthly.length > 0 ? (
            <>
              <h2 className="mt-8 text-base font-semibold text-neutral-900">By month</h2>
              <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
                {earnings.monthly.map((m) => (
                  <li key={m.month} className="flex justify-between px-4 py-2 text-neutral-700">
                    <span>{m.month}</span>
                    <span>
                      earned {money(m.earnedCents)} · paid out {money(m.paidOutCents)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <h2 className="mt-8 text-base font-semibold text-neutral-900">Payouts</h2>
          {payouts.length === 0 ? (
            <p className="mt-3 text-sm text-neutral-500">
              No payouts recorded. Payouts are released by the platform on the
              schedule shown on each payout once a charge settles.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
              {payouts.map((p) => (
                <li key={p.id} className="flex justify-between px-4 py-3 text-neutral-700">
                  <span>
                    {money(p.amountCents)} {p.currency.toUpperCase()} · {p.status}
                    {p.frozenAt ? ' · frozen' : ''}
                  </span>
                  <span className="text-neutral-500">
                    release {new Date(p.scheduledReleaseAt).toLocaleDateString()}
                    {p.releaseDue ? ' · due' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
