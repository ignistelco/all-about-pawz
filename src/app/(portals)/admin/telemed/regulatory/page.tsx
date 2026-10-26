'use client';

import { useEffect, useState } from 'react';

// Telemedicine §21 — REGULATORY & COMPLIANCE + the legal-review desk
// (BL-14), the admin page over GET/POST /api/admin/telemed/regulatory.
// The per-state VCPR rules table is the law the booking gate, the
// VCPR writer, and the prescription gates enforce; its
// legal_reviewed stamps had NO surface that could set them (0 of 51
// at census). This page is that surface: each row carries its stamp
// (or its absence) and the desk act — mark reviewed / clear stamp —
// audited in telemedicine's trail. Every other block is the §21 read
// exactly as the API names it (source store per block; the
// non-resident pharmacy license gap stated, not papered over).

type Count = { key: string; count: number };

type StateRow = {
  stateCode: string;
  stateName: string;
  virtualVcprAllowed: boolean;
  requiresSynchronousVideo: boolean;
  maxNonAntimicrobialDays: number | null;
  maxAntimicrobialDays: number | null;
  maxFleaTickDays: number | null;
  allowsControlledSubstances: boolean;
  allowsCompounding: boolean;
  allowsExtraLabelUse: boolean;
  notes: string | null;
  legalReviewed: boolean;
  legalReviewedAt: string | null;
  legalReviewedBy: string | null;
};

type Regulatory = {
  stateRules: {
    summary: {
      states: number;
      virtualAllowed: number;
      virtualBarred: number;
      requiresSynchronousVideo: number;
      controlledSubstancesAllowed: number;
      compoundingAllowed: number;
      extraLabelAllowed: number;
      legalReviewed: number;
    };
    states: StateRow[];
  };
  licensure: {
    vetLicenses: { total: number; vetsCovered: number; byState: Count[] };
    partnerPharmacy: {
      profiles: number;
      licenseStates: Count[];
      nonResidentLicenses: { represented: false };
    };
  };
  controlledSubstances: {
    deaGateEnforcedAt: string;
    stateFlagEnforcement: string;
    statesAllowing: number;
  };
  paymentsCompliance: {
    chargeModel: string;
    platformRole: string;
    payments: { total: number; byStatus: Count[] };
  };
};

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

const yn = (b: boolean) => (b ? 'Yes' : 'No');
const cap = (n: number | null, unit = 'd') => (n == null ? '—' : `${n}${unit}`);

export default function AdminTelemedRegulatoryPage() {
  const [data, setData] = useState<Regulatory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch('/api/admin/telemed/regulatory', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.stateRules) setData(d as Regulatory);
        else setError('The regulatory read is unavailable.');
      })
      .catch(() => setError('The regulatory read is unavailable.'));
  }, []);

  const setReview = async (row: StateRow, reviewed: boolean) => {
    setBusyCode(row.stateCode);
    setRowError((e) => ({ ...e, [row.stateCode]: '' }));
    try {
      const res = await fetch('/api/admin/telemed/regulatory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: reviewed ? 'mark_legal_reviewed' : 'clear_legal_review',
          stateCode: row.stateCode,
        }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.state) {
        setData((prev) => {
          if (!prev) return prev;
          const states = prev.stateRules.states.map((s) =>
            s.stateCode === row.stateCode ? (d.state as StateRow) : s,
          );
          return {
            ...prev,
            stateRules: {
              ...prev.stateRules,
              states,
              summary: {
                ...prev.stateRules.summary,
                legalReviewed: states.filter((s) => s.legalReviewed).length,
              },
            },
          };
        });
      } else {
        setRowError((e) => ({
          ...e,
          [row.stateCode]: d?.message || 'The stamp could not be saved.',
        }));
      }
    } catch {
      setRowError((e) => ({ ...e, [row.stateCode]: 'The stamp could not be saved.' }));
    } finally {
      setBusyCode(null);
    }
  };

  if (error) {
    return (
      <div className="p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Regulatory &amp; compliance</h1>
        <p className="mt-2 text-sm text-red-600">{error}</p>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Regulatory &amp; compliance</h1>
        <p className="mt-2 text-sm text-neutral-500">Loading the state rules…</p>
      </div>
    );
  }

  const s = data.stateRules.summary;

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900">Regulatory &amp; compliance</h1>
        <p className="mt-1 text-sm text-neutral-500">
          The per-state VCPR rules the platform enforces, their legal-review stamps, licensure
          coverage, and the payments-compliance record. Stamping a state records that its rule row
          has had its legal review — the stamp, the time, and the reviewer ride the row and the
          audit trail.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Block title="State rules posture" source="state_vcpr_rules">
          <Big label="States" value={s.states} />
          <Big label="Virtual VCPR allowed" value={s.virtualAllowed} />
          <Big label="Virtual VCPR barred" value={s.virtualBarred} />
          <Big label="Synchronous video required" value={s.requiresSynchronousVideo} />
          <Big label="Legally reviewed" value={s.legalReviewed} />
        </Block>
        <Block title="Licensure" source="veterinarian_licenses + pharmacy_profiles">
          <Big label="Vet license rows" value={data.licensure.vetLicenses.total} />
          <Big label="Vets covered" value={data.licensure.vetLicenses.vetsCovered} />
          <Big label="Partner pharmacy profiles" value={data.licensure.partnerPharmacy.profiles} />
          <CountList title="Vet licenses by state" rows={data.licensure.vetLicenses.byState} />
          <CountList
            title="Partner license states"
            rows={data.licensure.partnerPharmacy.licenseStates}
          />
          <p className="text-xs text-neutral-400">
            Non-resident pharmacy licenses are not represented in any store — under the
            single-partner model, national licensure coverage is a partner-agreement fact.
          </p>
        </Block>
        <Block title="Payments compliance" source="consultation_payments">
          <Big label="Charge records" value={data.paymentsCompliance.payments.total} />
          <p className="text-sm text-neutral-600">
            Model: destination charge · platform is merchant of record.
          </p>
          <CountList title="By status" rows={data.paymentsCompliance.payments.byStatus} />
          <p className="text-xs text-neutral-400">
            Controlled substances: the partner DEA packet is enforced at transmission, and the
            state rule flag below is enforced with it — {data.controlledSubstances.statesAllowing}{' '}
            state(s) currently allow.
          </p>
        </Block>
      </div>

      <Block title="Legal-review desk — state VCPR rules" source="state_vcpr_rules">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-400">
                <th className="py-2 pr-3 font-medium">State</th>
                <th className="py-2 pr-3 font-medium">Virtual VCPR</th>
                <th className="py-2 pr-3 font-medium">Sync video</th>
                <th className="py-2 pr-3 font-medium">Controlled</th>
                <th className="py-2 pr-3 font-medium">Compounding</th>
                <th className="py-2 pr-3 font-medium">Extra-label</th>
                <th className="py-2 pr-3 font-medium">Day caps (non-AM / AM / flea-tick)</th>
                <th className="py-2 pr-3 font-medium">Legal review</th>
                <th className="py-2 font-medium">Desk</th>
              </tr>
            </thead>
            <tbody>
              {data.stateRules.states.map((row) => (
                <tr key={row.stateCode} className="border-b border-neutral-100 align-top">
                  <td className="py-2 pr-3">
                    <span className="font-medium text-neutral-900">{row.stateCode}</span>{' '}
                    <span className="text-neutral-500">{row.stateName}</span>
                    {row.notes ? (
                      <div className="max-w-xs text-xs text-neutral-400">{row.notes}</div>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3">{row.virtualVcprAllowed ? 'Allowed' : 'Barred'}</td>
                  <td className="py-2 pr-3">{yn(row.requiresSynchronousVideo)}</td>
                  <td className="py-2 pr-3">{yn(row.allowsControlledSubstances)}</td>
                  <td className="py-2 pr-3">{yn(row.allowsCompounding)}</td>
                  <td className="py-2 pr-3">{yn(row.allowsExtraLabelUse)}</td>
                  <td className="py-2 pr-3 tabular-nums">
                    {cap(row.maxNonAntimicrobialDays)} / {cap(row.maxAntimicrobialDays)} /{' '}
                    {cap(row.maxFleaTickDays)}
                  </td>
                  <td className="py-2 pr-3">
                    {row.legalReviewed ? (
                      <span className="text-neutral-700">
                        Reviewed
                        {row.legalReviewedAt ? (
                          <span className="block text-xs text-neutral-400">
                            {new Date(row.legalReviewedAt).toLocaleDateString('en-US')}
                            {row.legalReviewedBy ? ` · ${row.legalReviewedBy}` : ''}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-neutral-400">Not reviewed</span>
                    )}
                    {rowError[row.stateCode] ? (
                      <span className="block text-xs text-red-600">{rowError[row.stateCode]}</span>
                    ) : null}
                  </td>
                  <td className="py-2">
                    <button
                      type="button"
                      disabled={busyCode === row.stateCode}
                      onClick={() => setReview(row, !row.legalReviewed)}
                      className="rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-60"
                    >
                      {busyCode === row.stateCode
                        ? 'Saving…'
                        : row.legalReviewed
                          ? 'Clear stamp'
                          : 'Mark reviewed'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Block>
    </div>
  );
}
