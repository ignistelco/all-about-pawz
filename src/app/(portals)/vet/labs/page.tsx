'use client';

import { useEffect, useState } from 'react';

// Telemedicine §4.2 — the care team's lab queue over
// /api/telemed/labs: order a test against a patient (by pet id from
// the patient record), then enter results as they come back. Status
// moves pending → resulted → reviewed; owners see the same rows in
// their Lab Results page.

type Lab = {
  id: string;
  petId: string;
  petName: string | null;
  testName: string;
  status: 'pending' | 'resulted' | 'reviewed';
  resultSummary: string | null;
  orderedAt: string;
  resultedAt: string | null;
};

const inputCls =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900';

export default function VetLabsPage() {
  const [labs, setLabs] = useState<Lab[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [order, setOrder] = useState({ petId: '', testName: '', sessionId: '' });
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch('/api/telemed/labs');
    const body = await res.json().catch(() => null);
    if (res.status === 503 && body?.code === 'STORE_NOT_PROVISIONED') {
      setNotice(body.error);
      setLabs([]);
      return;
    }
    if (!res.ok) {
      setError(body?.error ?? 'Could not load the lab queue.');
      return;
    }
    setLabs(Array.isArray(body?.labs) ? body.labs : []);
  }

  useEffect(() => {
    load().catch(() => setError('Could not load the lab queue.'));
  }, []);

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/telemed/labs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          petId: order.petId.trim(),
          testName: order.testName.trim(),
          sessionId: order.sessionId.trim() || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not place the order.');
        return;
      }
      setOrder({ petId: '', testName: '', sessionId: '' });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function enterResult(lab: Lab, markReviewed: boolean) {
    const summary = (summaries[lab.id] ?? '').trim();
    if (!summary) {
      setError('Enter a result summary first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/telemed/labs/${lab.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resultSummary: summary, markReviewed }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not save the result.');
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-gray-900">Lab results</h1>
      <p className="mt-1 text-sm text-gray-500">
        Tests ordered for patients, pending first. Owners see results on their
        own Lab Results page as soon as you enter them.
      </p>

      {notice ? (
        <div className="mt-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {labs === null ? (
        <p className="mt-6 text-sm text-gray-500">Loading…</p>
      ) : (
        <>
          {labs.length === 0 && !notice ? (
            <p className="mt-6 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
              No lab orders yet.
            </p>
          ) : (
            <ul className="mt-6 space-y-3">
              {labs.map((l) => (
                <li key={l.id} className="rounded-lg border border-gray-200 px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-gray-900">
                      {l.testName}
                      {l.petName ? ` · ${l.petName}` : ''}
                    </span>
                    <span
                      className={
                        l.status === 'pending'
                          ? 'rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800'
                          : 'rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800'
                      }
                    >
                      {l.status}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-gray-500">
                    Ordered {new Date(l.orderedAt).toLocaleString()}
                    {l.resultedAt ? ` · resulted ${new Date(l.resultedAt).toLocaleString()}` : ''}
                    {' '}· pet {l.petId}
                  </div>
                  {l.resultSummary ? (
                    <p className="mt-2 text-gray-700">{l.resultSummary}</p>
                  ) : (
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <input
                        className={inputCls}
                        placeholder="Result summary"
                        value={summaries[l.id] ?? ''}
                        onChange={(e) =>
                          setSummaries({ ...summaries, [l.id]: e.target.value })
                        }
                      />
                      <div className="flex shrink-0 gap-2">
                        <button
                          onClick={() => enterResult(l, false)}
                          disabled={busy}
                          className="rounded-lg bg-orange-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
                        >
                          Save result
                        </button>
                        <button
                          onClick={() => enterResult(l, true)}
                          disabled={busy}
                          className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-medium text-gray-700 disabled:opacity-50"
                        >
                          Save + mark reviewed
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {!notice ? (
            <form onSubmit={placeOrder} className="mt-8 space-y-3 rounded-lg border border-gray-200 p-4">
              <h2 className="text-sm font-semibold text-gray-900">Order a test</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-xs text-gray-500">
                  Patient (pet id, from the patient record)
                  <input
                    className={inputCls}
                    value={order.petId}
                    onChange={(e) => setOrder({ ...order, petId: e.target.value })}
                    required
                  />
                </label>
                <label className="block text-xs text-gray-500">
                  Test name
                  <input
                    className={inputCls}
                    value={order.testName}
                    onChange={(e) => setOrder({ ...order, testName: e.target.value })}
                    placeholder="e.g. CBC, Chemistry panel"
                    required
                  />
                </label>
                <label className="block text-xs text-gray-500">
                  Consult id (optional)
                  <input
                    className={inputCls}
                    value={order.sessionId}
                    onChange={(e) => setOrder({ ...order, sessionId: e.target.value })}
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {busy ? 'Working…' : 'Place order'}
              </button>
            </form>
          ) : null}
        </>
      )}
    </div>
  );
}
