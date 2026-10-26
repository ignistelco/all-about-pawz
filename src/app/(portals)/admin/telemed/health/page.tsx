'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §20.7 — marketplace health & partner analytics, the
// admin page over GET /api/admin/telemed/health. Every number is a
// count of a designed store, read live; the payload names its source
// per block and there is deliberately no composite score (no designed
// definition for one exists — health.ts census).

type Count = { key: string; count: number };

type Health = {
  supply: {
    directory: { total: number; active: number; emergency: number; open24hr: number; geocoded: number; byState: Count[] };
    vcprPosture: { states: number; virtualAllowed: number; virtualBarred: number; controlledSubstancesAllowed: number };
    bookableRoster: { total: number; byCredentialStatus: Count[]; byStatus: Count[] };
  };
  partners: {
    vetApplications: { total: number; byStatus: Count[] };
    pharmacyApplications: { total: number; byStatus: Count[] };
    pharmacyProfiles: { total: number };
  };
  activity: {
    consults: { total: number; byStatus: Count[] };
    prescriptions: { total: number; byStatus: Count[]; byPharmacyStatus: Count[] };
    triage: { total: number; byUrgency: Count[] };
    referrals: { total: number; byStatus: Count[] };
    insuranceClaims: { total: number; byStatus: Count[] };
    supportTickets: { byRequesterType: Count[] };
  };
};

function CountList({ title, rows }: { title: string; rows: Count[] }) {
  if (!rows || rows.length === 0) return null;
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-neutral-400">{title}</div>
      <ul className="mt-1 space-y-0.5 text-sm text-neutral-700">
        {rows.map((r) => (
          <li key={r.key} className="flex justify-between gap-6">
            <span>{r.key}</span>
            <span className="font-medium text-neutral-900">{r.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Block({
  title,
  source,
  children,
}: {
  title: string;
  source: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-neutral-200 p-4">
      <h2 className="text-sm font-semibold text-neutral-900">{title}</h2>
      <p className="text-xs text-neutral-400">Source: {source}</p>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function Big({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-neutral-600">{label}</span>
      <span className="font-semibold text-neutral-900">{value}</span>
    </div>
  );
}

export default function AdminTelemedHealthPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/admin/telemed/health');
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not load marketplace health.');
        return;
      }
      setHealth(body as Health);
    })().catch(() => setError('Could not load marketplace health.'));
  }, []);

  // A failed read throws to the error boundary — no designed failure wall (standing rule).
  if (error) throw new Error(error);
  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <Link href="/admin/telemed" className="text-sm text-orange-600 hover:underline">
        ← Telemedicine desk
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Marketplace health</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Live counts of the telemedicine stores — supply, partners, and
        activity. No composite score: none is defined.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : !health ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <Block title="Referral directory (supply)" source="vet_referrals">
            <Big label="Total practices" value={health.supply.directory.total} />
            <Big label="Active" value={health.supply.directory.active} />
            <Big label="Emergency" value={health.supply.directory.emergency} />
            <Big label="Open 24 hours" value={health.supply.directory.open24hr} />
            <Big label="Geocoded" value={health.supply.directory.geocoded} />
            <CountList title="By state" rows={health.supply.directory.byState} />
          </Block>

          <Block title="VCPR posture" source="state_vcpr_rules">
            <Big label="States" value={health.supply.vcprPosture.states} />
            <Big label="Virtual VCPR allowed" value={health.supply.vcprPosture.virtualAllowed} />
            <Big label="Virtual VCPR barred" value={health.supply.vcprPosture.virtualBarred} />
            <Big
              label="Controlled substances allowed"
              value={health.supply.vcprPosture.controlledSubstancesAllowed}
            />
          </Block>

          <Block title="Bookable roster" source="veterinarians">
            <Big label="Veterinarians" value={health.supply.bookableRoster.total} />
            <CountList title="By credential status" rows={health.supply.bookableRoster.byCredentialStatus} />
            <CountList title="By status" rows={health.supply.bookableRoster.byStatus} />
          </Block>

          <Block title="Partner pipeline" source="vet_partner_applications · pharmacy_partner_applications · pharmacy_profiles">
            <Big label="Vet applications" value={health.partners.vetApplications.total} />
            <CountList title="Vet applications by status" rows={health.partners.vetApplications.byStatus} />
            <Big label="Pharmacy applications" value={health.partners.pharmacyApplications.total} />
            <CountList title="Pharmacy applications by status" rows={health.partners.pharmacyApplications.byStatus} />
            <Big label="Pharmacy profiles" value={health.partners.pharmacyProfiles.total} />
          </Block>

          <Block title="Consults" source="consultation_sessions">
            <Big label="Total" value={health.activity.consults.total} />
            <CountList title="By status" rows={health.activity.consults.byStatus} />
          </Block>

          <Block title="Prescriptions" source="prescriptions">
            <Big label="Total" value={health.activity.prescriptions.total} />
            <CountList title="By status" rows={health.activity.prescriptions.byStatus} />
            <CountList title="By pharmacy status" rows={health.activity.prescriptions.byPharmacyStatus} />
          </Block>

          <Block title="Triage" source="triage_sessions">
            <Big label="Total" value={health.activity.triage.total} />
            <CountList title="By urgency" rows={health.activity.triage.byUrgency} />
          </Block>

          <Block title="Referrals · claims · support" source="telemed_referrals · telemed_insurance_claims · support_tickets">
            <Big label="Referrals" value={health.activity.referrals.total} />
            <CountList title="Referrals by status" rows={health.activity.referrals.byStatus} />
            <Big label="Insurance claims" value={health.activity.insuranceClaims.total} />
            <CountList title="Claims by status" rows={health.activity.insuranceClaims.byStatus} />
            <CountList title="Support tickets by requester" rows={health.activity.supportTickets.byRequesterType} />
          </Block>
        </div>
      )}
    </div>
  );
}
