'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §3.1 — the vet's patient list. Renders exactly what
// GET /api/telemed/patients returns: pets tied to this vet by a real
// clinical link (consult, handoff, VCPR, or authored referral — the
// predicate is enforced in SQL). A vet with no links sees an honest
// empty state, never the CRM.

type Patient = {
  petId: string;
  name: string;
  species: string | null;
  breed: string | null;
  sex: string | null;
  dateOfBirth: string | null;
  ownerName: string | null;
  consultCount: number;
  lastConsultAt: string | null;
  hasActiveVcpr: boolean;
};

function fmtDate(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

export default function VetPatientsPage() {
  const [patients, setPatients] = useState<Patient[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/telemed/patients');
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          setError(body?.error ?? 'Could not load your patients.');
          return;
        }
        setPatients(Array.isArray(body?.patients) ? body.patients : []);
      } catch {
        setError('Could not load your patients.');
      }
    })();
  }, []);

  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-neutral-900">Patients</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Pets connected to you through a consult, a handoff, a VCPR, or a
        referral you wrote.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : patients === null ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : patients.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-8 text-center text-sm text-neutral-500">
          No patients yet. Pets appear here once you have a consult, a
          handoff, a VCPR, or a referral with them.
        </div>
      ) : (
        <div className="mt-6 overflow-hidden rounded-lg border border-neutral-200">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Patient</th>
                <th className="px-4 py-3 font-medium">Owner</th>
                <th className="px-4 py-3 font-medium">Consults</th>
                <th className="px-4 py-3 font-medium">Last consult</th>
                <th className="px-4 py-3 font-medium">VCPR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {patients.map((p) => (
                <tr key={p.petId} className="hover:bg-neutral-50">
                  <td className="px-4 py-3">
                    <Link
                      href={`/vet/patients/${p.petId}`}
                      className="font-medium text-orange-600 hover:underline"
                    >
                      {p.name}
                    </Link>
                    <div className="text-xs text-neutral-500">
                      {[p.species, p.breed, p.sex].filter(Boolean).join(' · ') || '—'}
                      {p.dateOfBirth ? ` · born ${fmtDate(p.dateOfBirth)}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-neutral-700">{p.ownerName ?? '—'}</td>
                  <td className="px-4 py-3 text-neutral-700">{p.consultCount}</td>
                  <td className="px-4 py-3 text-neutral-700">{fmtDate(p.lastConsultAt)}</td>
                  <td className="px-4 py-3">
                    {p.hasActiveVcpr ? (
                      <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                        Active
                      </span>
                    ) : (
                      <span className="text-xs text-neutral-400">None active</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
