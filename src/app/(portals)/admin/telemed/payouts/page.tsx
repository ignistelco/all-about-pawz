'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §17 — the payouts & tax desk, over
// GET /api/admin/telemed/payouts and GET /api/admin/telemed/tax-documents.
// The owner decided the money model (2026-10-16): telemed money is
// Stripe Connect Express, the same rail as sellers. The desk therefore
// wires the acts: EXECUTE RELEASE runs a due payout through the payout
// executor (real Stripe transfer + journal entry, via
// POST /api/admin/telemed/payouts/execute) and freeze / unfreeze /
// cancel run the §17 state machine's recorded acts. A refusal from
// the executor (frozen by a Case, account not enabled, books not
// ready) is shown as the server states it — never papered over.

type PayoutOverview = {
  totals: { records: number; byStatus: Array<{ status: string; count: number; amountCents: number }> };
  dueForRelease: number;
  unscheduledCharges: number;
  recent: Array<{
    payout: {
      id: string;
      amountCents: number;
      currency: string;
      status: string;
      scheduledReleaseAt: string;
      releaseDue: boolean;
      frozenAt: string | null;
    };
    vetName: string | null;
    sessionId: string;
  }>;
};

type TaxOverview = {
  documents: Array<{
    id: string;
    vetName: string | null;
    docType: string;
    taxYear: number;
    status: string;
    documentUrl: string | null;
    createdAt: string;
  }>;
  yearTotals: Array<{
    taxYear: number;
    paidOutCents: number;
    payoutsReleased: number;
    reversedCents: number;
    outstandingCents: number;
  }>;
};

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export default function AdminTelemedPayoutsPage() {
  const [payouts, setPayouts] = useState<PayoutOverview | null>(null);
  const [tax, setTax] = useState<TaxOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const load = async () => {
    const [pRes, tRes] = await Promise.all([
      fetch('/api/admin/telemed/payouts'),
      fetch('/api/admin/telemed/tax-documents'),
    ]);
    const pBody = await pRes.json().catch(() => null);
    const tBody = await tRes.json().catch(() => null);
    if (!pRes.ok || pBody?.ok === false) {
      setError(pBody?.message ?? pBody?.error ?? 'Could not load payouts.');
      return;
    }
    setError(null);
    setPayouts(pBody?.payouts ?? null);
    if (tRes.ok && tBody?.ok !== false) setTax(tBody?.tax ?? null);
  };

  useEffect(() => {
    load().catch(() => setError('Could not load payouts.'));
  }, []);

  const act = async (payoutId: string, action: 'execute' | 'freeze' | 'unfreeze' | 'cancel') => {
    setNotice(null);
    let reason: string | undefined;
    if (action === 'freeze' || action === 'cancel') {
      const entered = window.prompt(
        action === 'freeze'
          ? 'Reason for freezing this payout (recorded on the audit trail):'
          : 'Reason for cancelling this payout (recorded on the audit trail):',
      );
      if (entered === null) return;
      if (!entered.trim()) {
        setNotice('A reason is required for that act — nothing was changed.');
        return;
      }
      reason = entered.trim();
    }
    setActingId(payoutId);
    try {
      const res = action === 'execute'
        ? await fetch('/api/admin/telemed/payouts/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ payoutId }),
          })
        : await fetch('/api/admin/telemed/payouts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, payoutId, reason }),
          });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.ok === false) {
        setNotice(body?.message ?? body?.error ?? `The ${action} act was refused.`);
      } else if (action === 'execute') {
        setNotice(
          `Released — Stripe transfer ${body.execution?.transferId ?? ''} in ${body.execution?.mode ?? ''} mode; journal entry recorded.`,
        );
      } else {
        setNotice(
          action === 'freeze'
            ? 'Payout frozen.'
            : action === 'unfreeze'
              ? 'Payout unfrozen.'
              : 'Payout cancelled.',
        );
      }
      await load();
    } catch {
      setNotice('The act could not reach the server — nothing was changed.');
    }
    setActingId(null);
  };

  // A failed read throws to the error boundary — no designed failure wall (standing rule).
  if (error) throw new Error(error);
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/admin/telemed" className="text-sm text-orange-600 hover:underline">
        ← Telemedicine desk
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Payouts &amp; tax</h1>
      <p className="mt-1 text-sm text-neutral-500">
        What the payout state machine has recorded: splits on charges,
        scheduled payouts, and 1099 documents. Vet payouts execute over
        Stripe Connect Express — the same rail as seller payouts: a due
        release runs a real transfer to the vet&rsquo;s connected account
        and posts its journal entry. Freeze holds a payout under an open
        Case; a frozen payout cannot execute until it is unfrozen.
      </p>

      {notice ? (
        <div className="mt-6 rounded-lg border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-800">
          {notice}
        </div>
      ) : null}

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : !payouts ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-neutral-200 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-neutral-400">Payout records</div>
              <div className="mt-1 text-lg font-semibold text-neutral-900">{payouts.totals.records}</div>
            </div>
            <div className="rounded-lg border border-neutral-200 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-neutral-400">Due for release</div>
              <div className="mt-1 text-lg font-semibold text-neutral-900">{payouts.dueForRelease}</div>
            </div>
            <div className="rounded-lg border border-neutral-200 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-neutral-400">Charges unscheduled</div>
              <div className="mt-1 text-lg font-semibold text-neutral-900">{payouts.unscheduledCharges}</div>
            </div>
          </div>

          {payouts.totals.byStatus.length > 0 ? (
            <ul className="mt-4 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
              {payouts.totals.byStatus.map((s) => (
                <li key={s.status} className="flex justify-between px-4 py-2 text-neutral-700">
                  <span>{s.status}</span>
                  <span>
                    {s.count} · {money(s.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-4 text-sm text-neutral-500">
              No payouts have ever been recorded — no consult charge has
              completed, so there is nothing to schedule or release.
            </p>
          )}

          {payouts.recent.length > 0 ? (
            <>
              <h2 className="mt-8 text-base font-semibold text-neutral-900">Recent payouts</h2>
              <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
                {payouts.recent.map(({ payout, vetName }) => {
                  const frozen = payout.status === 'frozen' || Boolean(payout.frozenAt);
                  const busy = actingId === payout.id;
                  const btn =
                    'rounded border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50';
                  const primaryBtn =
                    'rounded border border-border bg-card px-2.5 py-1 text-xs font-medium text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50';
                  return (
                    <li key={payout.id} className="px-4 py-3 text-neutral-700">
                      <div className="flex justify-between">
                        <span>
                          {vetName ?? 'Veterinarian'} · {money(payout.amountCents)}{' '}
                          {payout.currency.toUpperCase()} · {payout.status}
                          {payout.frozenAt ? ' · frozen' : ''}
                        </span>
                        <span className="text-neutral-500">
                          release {new Date(payout.scheduledReleaseAt).toLocaleDateString()}
                          {payout.releaseDue ? ' · due' : ''}
                        </span>
                      </div>
                      {(payout.status === 'scheduled' || frozen) && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {payout.status === 'scheduled' && !frozen && payout.releaseDue && (
                            <button className={primaryBtn} disabled={busy} onClick={() => act(payout.id, 'execute')}>
                              {busy ? 'Working…' : 'Execute release'}
                            </button>
                          )}
                          {payout.status === 'scheduled' && !frozen && (
                            <button className={btn} disabled={busy} onClick={() => act(payout.id, 'freeze')}>
                              Freeze
                            </button>
                          )}
                          {frozen && (
                            <button className={btn} disabled={busy} onClick={() => act(payout.id, 'unfreeze')}>
                              Unfreeze
                            </button>
                          )}
                          <button className={btn} disabled={busy} onClick={() => act(payout.id, 'cancel')}>
                            Cancel
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}

          <h2 className="mt-10 text-base font-semibold text-neutral-900">Tax documents &amp; year totals (§17.4)</h2>
          {!tax ? (
            <p className="mt-3 text-sm text-neutral-500">Tax overview unavailable.</p>
          ) : (
            <>
              {tax.yearTotals.length === 0 && tax.documents.length === 0 ? (
                <p className="mt-3 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-4 text-sm text-neutral-500">
                  No tax documents and no payout totals for any year — nothing
                  has been paid out to report.
                </p>
              ) : null}
              {tax.yearTotals.map((y) => (
                <div key={y.taxYear} className="mt-3 rounded-lg border border-neutral-200 px-4 py-3 text-sm text-neutral-700">
                  <strong className="text-neutral-900">{y.taxYear}</strong> · paid out{' '}
                  {money(y.paidOutCents)} across {y.payoutsReleased} releases · reversed{' '}
                  {money(y.reversedCents)} · outstanding {money(y.outstandingCents)}
                </div>
              ))}
              {tax.documents.length > 0 ? (
                <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
                  {tax.documents.map((d) => (
                    <li key={d.id} className="flex justify-between px-4 py-2 text-neutral-700">
                      <span>
                        {d.vetName ?? 'Veterinarian'} · {d.docType} · {d.taxYear}
                      </span>
                      <span className="text-neutral-500">{d.status}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
