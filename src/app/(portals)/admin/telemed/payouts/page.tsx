'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §17 — the payouts & tax REVIEW desk, over
// GET /api/admin/telemed/payouts and GET /api/admin/telemed/tax-documents.
// READ + REVIEW ONLY, deliberately: the state machine's acts
// (schedule / freeze / release / reverse / cancel) exist on the API
// but executing money movement waits on the owner's money-model
// decision and live Connect accounts — neither exists. This page
// therefore wires no action buttons and says so, rather than
// presenting acts that cannot settle.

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

  useEffect(() => {
    (async () => {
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
      setPayouts(pBody?.payouts ?? null);
      if (tRes.ok && tBody?.ok !== false) setTax(tBody?.tax ?? null);
    })().catch(() => setError('Could not load payouts.'));
  }, []);

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/admin/telemed" className="text-sm text-orange-600 hover:underline">
        ← Telemedicine desk
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-gray-900">Payouts &amp; tax — review</h1>
      <p className="mt-1 text-sm text-gray-500">
        What the payout state machine has recorded: splits on charges,
        scheduled payouts, and 1099 documents. Review only — executing a
        release, freeze, or reversal waits on the platform&rsquo;s money-model
        decision and connected payout accounts, so no action buttons are
        offered here.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : !payouts ? (
        <p className="mt-6 text-sm text-gray-500">Loading…</p>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-gray-200 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-gray-400">Payout records</div>
              <div className="mt-1 text-lg font-semibold text-gray-900">{payouts.totals.records}</div>
            </div>
            <div className="rounded-lg border border-gray-200 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-gray-400">Due for release</div>
              <div className="mt-1 text-lg font-semibold text-gray-900">{payouts.dueForRelease}</div>
            </div>
            <div className="rounded-lg border border-gray-200 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-gray-400">Charges unscheduled</div>
              <div className="mt-1 text-lg font-semibold text-gray-900">{payouts.unscheduledCharges}</div>
            </div>
          </div>

          {payouts.totals.byStatus.length > 0 ? (
            <ul className="mt-4 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
              {payouts.totals.byStatus.map((s) => (
                <li key={s.status} className="flex justify-between px-4 py-2 text-gray-700">
                  <span>{s.status}</span>
                  <span>
                    {s.count} · {money(s.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-4 text-sm text-gray-500">
              No payouts have ever been recorded — no consult charge has
              completed, so there is nothing to schedule or release.
            </p>
          )}

          {payouts.recent.length > 0 ? (
            <>
              <h2 className="mt-8 text-base font-semibold text-gray-900">Recent payouts</h2>
              <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
                {payouts.recent.map(({ payout, vetName }) => (
                  <li key={payout.id} className="flex justify-between px-4 py-3 text-gray-700">
                    <span>
                      {vetName ?? 'Veterinarian'} · {money(payout.amountCents)}{' '}
                      {payout.currency.toUpperCase()} · {payout.status}
                      {payout.frozenAt ? ' · frozen' : ''}
                    </span>
                    <span className="text-gray-500">
                      release {new Date(payout.scheduledReleaseAt).toLocaleDateString()}
                      {payout.releaseDue ? ' · due' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <h2 className="mt-10 text-base font-semibold text-gray-900">Tax documents &amp; year totals (§17.4)</h2>
          {!tax ? (
            <p className="mt-3 text-sm text-gray-500">Tax overview unavailable.</p>
          ) : (
            <>
              {tax.yearTotals.length === 0 && tax.documents.length === 0 ? (
                <p className="mt-3 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-4 text-sm text-gray-500">
                  No tax documents and no payout totals for any year — nothing
                  has been paid out to report.
                </p>
              ) : null}
              {tax.yearTotals.map((y) => (
                <div key={y.taxYear} className="mt-3 rounded-lg border border-gray-200 px-4 py-3 text-sm text-gray-700">
                  <strong className="text-gray-900">{y.taxYear}</strong> · paid out{' '}
                  {money(y.paidOutCents)} across {y.payoutsReleased} releases · reversed{' '}
                  {money(y.reversedCents)} · outstanding {money(y.outstandingCents)}
                </div>
              ))}
              {tax.documents.length > 0 ? (
                <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
                  {tax.documents.map((d) => (
                    <li key={d.id} className="flex justify-between px-4 py-2 text-gray-700">
                      <span>
                        {d.vetName ?? 'Veterinarian'} · {d.docType} · {d.taxYear}
                      </span>
                      <span className="text-gray-500">{d.status}</span>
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
