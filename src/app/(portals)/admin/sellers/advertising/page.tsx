'use client';

import { useCallback, useEffect, useState } from 'react';
import { Megaphone, RefreshCw } from 'lucide-react';

// ============================================================================
// /admin/sellers/advertising — the seller-advertising enrollment queue.
//
// Sellers enroll through /api/seller/advertising (a row in
// public.seller_advertising_enrollments). Until ship-ads (2026-10-23)
// nothing reviewed the queue: enrollments sat at 'pending' forever and
// the can_advertise capability was a manual checkbox elsewhere. This
// console lists the queue from GET /api/admin/seller-advertising and
// decides it — an approval flips seller_capabilities.can_advertise in
// the same transaction, which is the flag the seller's own advertising
// surface reads.
// ============================================================================

type Enrollment = {
  id: string;
  seller_id: string;
  placement_keys: string[] | null;
  status: string;
  created_at: string;
  display_name: string | null;
  legal_name: string | null;
  slug: string | null;
  seller_status: string | null;
  can_advertise: boolean | null;
};

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export default function SellerAdvertisingQueuePage() {
  const [rows, setRows] = useState<Enrollment[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/seller-advertising');
      if (!res.ok) throw new Error('load_failed');
      const data = await res.json();
      setRows(Array.isArray(data.enrollments) ? data.enrollments : []);
      setError('');
    } catch {
      setError("The enrollment queue couldn't be loaded — refresh to try again.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (row: Enrollment, decision: 'approved' | 'declined') => {
    if (busyId) return;
    setBusyId(row.id);
    try {
      const res = await fetch('/api/admin/seller-advertising', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enrollment_id: row.id, decision }),
      });
      if (!res.ok) throw new Error('decision_failed');
      await load();
    } catch {
      setError('That decision could not be saved — refresh and try again.');
    } finally {
      setBusyId(null);
    }
  };

  const pending = rows?.filter((r) => r.status === 'pending').length ?? 0;

  return (
    <div className="mx-auto max-w-5xl p-6">
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-neutral-900">
            <Megaphone className="h-6 w-6" /> Seller Advertising
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-neutral-500">
            Sellers enroll to advertise on the marketplace. Approving an enrollment grants
            the seller advertising access (their Advertising page reads it immediately);
            declining records the decision on the enrollment.
          </p>
        </div>
        <button
          onClick={() => void load()}
          className="inline-flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
        >
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {rows === null && !error && <p className="text-sm text-neutral-500">Loading the queue…</p>}

      {rows !== null && rows.length === 0 && (
        <div className="rounded-xl border border-neutral-200 bg-white p-6 text-sm text-neutral-500">
          No seller has enrolled for advertising yet. Enrollments appear here the moment a
          seller submits one from their Advertising page.
        </div>
      )}

      {rows !== null && rows.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
          <div className="border-b border-neutral-100 px-5 py-3 text-sm font-medium text-neutral-900">
            {pending} awaiting review · {rows.length} total
          </div>
          <ul className="divide-y divide-neutral-100">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-neutral-900">
                    {row.display_name ?? row.legal_name ?? row.slug ?? 'Seller'}
                    {row.slug && <span className="ml-2 text-sm font-normal text-neutral-400">/{row.slug}</span>}
                  </p>
                  <p className="mt-0.5 text-sm text-neutral-500">
                    Enrolled {when(row.created_at)}
                    {row.placement_keys && row.placement_keys.length > 0
                      ? ` · placements: ${row.placement_keys.join(', ')}`
                      : ' · all placements'}
                    {row.can_advertise ? ' · advertising access already on' : ''}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${
                    row.status === 'approved'
                      ? 'bg-emerald-50 text-emerald-700'
                      : row.status === 'declined'
                        ? 'bg-red-50 text-red-700'
                        : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {row.status}
                </span>
                {row.status === 'pending' && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => void decide(row, 'approved')}
                      disabled={busyId === row.id}
                      className="rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => void decide(row, 'declined')}
                      disabled={busyId === row.id}
                      className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                    >
                      Decline
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
