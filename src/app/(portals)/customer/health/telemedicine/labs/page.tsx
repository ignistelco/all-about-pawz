'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §4.2 — the owner's lab results, read-only over
// GET /api/customer/telemedicine/labs. Results are entered by the
// care team; pending orders say so instead of showing blanks.

type Lab = {
  id: string;
  petName: string | null;
  testName: string;
  status: 'pending' | 'resulted' | 'reviewed';
  resultSummary: string | null;
  results: Record<string, unknown>;
  orderedAt: string;
  resultedAt: string | null;
};

function fmt(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

export default function LabResultsPage() {
  const [labs, setLabs] = useState<Lab[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/customer/telemedicine/labs');
      const body = await res.json().catch(() => null);
      if (res.status === 503 && body?.code === 'STORE_NOT_PROVISIONED') {
        setNotice(body.error);
        setLabs([]);
        return;
      }
      if (!res.ok) {
        setError(body?.error ?? 'Could not load lab results.');
        return;
      }
      setLabs(Array.isArray(body?.labs) ? body.labs : []);
    })().catch(() => setError('Could not load lab results.'));
  }, []);

  return (
    <div className="mx-auto w-full max-w-3xl p-4 md:p-6">
      <Link href="/customer/health/telemedicine" className="text-sm text-primary hover:underline">
        ← Telemedicine
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-foreground">Lab results</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Tests your care team has ordered for your pets, and their results as
        they come in.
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
        <p className="mt-6 text-sm text-muted-foreground">Loading…</p>
      ) : labs.length === 0 && !notice ? (
        <p className="mt-6 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
          No lab work on record yet. When your veterinarian orders a test,
          it will appear here.
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {labs.map((l) => (
            <li key={l.id} className="rounded-xl border border-border px-4 py-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium text-foreground">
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
                  {l.status === 'pending'
                    ? 'Awaiting results'
                    : l.status === 'reviewed'
                      ? 'Reviewed'
                      : 'Results in'}
                </span>
              </div>
              <div className="mt-1 text-muted-foreground">
                Ordered {fmt(l.orderedAt)}
                {l.resultedAt ? ` · resulted ${fmt(l.resultedAt)}` : ''}
              </div>
              {l.status === 'pending' ? (
                <p className="mt-2 text-muted-foreground">
                  Results haven&rsquo;t come back yet — this page updates as soon
                  as your care team enters them.
                </p>
              ) : (
                <>
                  {l.resultSummary ? <p className="mt-2 text-foreground">{l.resultSummary}</p> : null}
                  {Object.keys(l.results ?? {}).length > 0 ? (
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
                      {Object.entries(l.results).map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-xs uppercase tracking-wide text-muted-foreground">{k}</dt>
                          <dd className="text-foreground">{String(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
