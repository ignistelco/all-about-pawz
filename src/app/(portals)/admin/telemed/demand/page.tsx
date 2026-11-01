'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §22.1 — the partner-growth demand queue, the admin
// page over GET /api/admin/telemed/demand. Pet owners who asked for
// care where no bookable vet exists yet are the recruiting signal:
// the queue shows each lead, its routing state, and where unrouted
// demand clusters (by ZIP3) so recruiting follows real demand. The
// pharmacy side of invite-your-partner collapses into the single
// partner agreement per the owner's ruling — this queue is the vet
// side plus owner demand.

type Lead = {
  id: string;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerPhone: string | null;
  ownerZip: string | null;
  petName: string | null;
  petSpecies: string | null;
  petBreed: string | null;
  urgency: string;
  need: string | null;
  consentToContact: boolean;
  status: string;
  routedPractice: { name?: string } | null;
};

type Queue = {
  leads: Lead[];
  byStatus: { status: string; count: number }[];
  unroutedByZip3: { zip3: string; count: number }[];
  totals: { leads: number; unrouted: number };
};

export default function AdminTelemedDemandPage() {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/admin/telemed/demand');
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not load the demand queue.');
        return;
      }
      setQueue(body as Queue);
    })().catch(() => setError('Could not load the demand queue.'));
  }, []);

  // A failed read throws to the error boundary — no designed failure wall (standing rule).
  if (error) throw new Error(error);
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/admin/telemed" className="text-sm text-orange-600 hover:underline">
        ← Telemedicine desk
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Partner growth — demand queue</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Owners who asked for care where no bookable vet exists yet. Recruit
        where the demand already is.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : !queue ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-neutral-200 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-neutral-400">Leads</div>
              <div className="mt-1 text-lg font-semibold text-neutral-900">{queue.totals.leads}</div>
            </div>
            <div className="rounded-lg border border-neutral-200 px-4 py-3">
              <div className="text-xs uppercase tracking-wide text-neutral-400">Unrouted</div>
              <div className="mt-1 text-lg font-semibold text-neutral-900">{queue.totals.unrouted}</div>
            </div>
            {queue.byStatus.map((s) => (
              <div key={s.status} className="rounded-lg border border-neutral-200 px-4 py-3">
                <div className="text-xs uppercase tracking-wide text-neutral-400">{s.status}</div>
                <div className="mt-1 text-lg font-semibold text-neutral-900">{s.count}</div>
              </div>
            ))}
          </div>

          {queue.unroutedByZip3.length > 0 ? (
            <>
              <h2 className="mt-8 text-base font-semibold text-neutral-900">Unrouted demand by area (ZIP3)</h2>
              <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
                {queue.unroutedByZip3.map((z) => (
                  <li key={z.zip3} className="flex justify-between px-4 py-2 text-neutral-700">
                    <span>{z.zip3}xx</span>
                    <span className="font-medium text-neutral-900">{z.count}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <h2 className="mt-8 text-base font-semibold text-neutral-900">Leads</h2>
          {queue.leads.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500">
              No demand leads yet. When an owner asks for care in an area with
              no bookable vet, the request lands here.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
              {queue.leads.map((l) => (
                <li key={l.id} className="px-4 py-3">
                  <span className="font-medium text-neutral-900">
                    {l.ownerName ?? 'Pet owner'}
                    {l.petName ? ` · ${l.petName}` : ''}
                    {l.petSpecies ? ` (${l.petSpecies}${l.petBreed ? `, ${l.petBreed}` : ''})` : ''}
                  </span>
                  <span className="text-neutral-500">
                    {' '}
                    · {l.status} · {l.urgency}
                    {l.ownerZip ? ` · ZIP ${l.ownerZip}` : ''}
                    {l.routedPractice?.name ? ` · routed to ${l.routedPractice.name}` : ' · unrouted'}
                    {l.consentToContact ? ' · consented to contact' : ' · no contact consent'}
                  </span>
                  {l.need ? <div className="text-neutral-600">{l.need}</div> : null}
                  <div className="text-xs text-neutral-400">
                    {[l.ownerEmail, l.ownerPhone].filter(Boolean).join(' · ')}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
