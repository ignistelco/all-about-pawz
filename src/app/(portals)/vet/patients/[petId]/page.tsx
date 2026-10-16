'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

// Telemedicine §3.3 — one patient's record for a vet who holds a real
// clinical link to the pet. Renders exactly what
// GET /api/telemed/patients/:petId (and /notes) return. Two honest
// absences are stated, never filled in: there is no standalone
// medication list (the prescription record IS the medication record)
// and no allergy store exists in the platform.

type PatientDetail = {
  profile: {
    petId: string;
    name: string;
    species: string | null;
    breed: string | null;
    sex: string | null;
    alteredStatus: string | null;
    color: string | null;
    dateOfBirth: string | null;
    weight: number | null;
    weightUnit: string | null;
    microchipNumber: string | null;
    status: string | null;
    regularVetName: string | null;
    regularVetPhone: string | null;
    medicalAlert: boolean;
    permanentAlert: string | null;
    medicalNotes: string | null;
    handlingNotes: string | null;
    behavioralNotes: string | null;
    ownerName: string | null;
  };
  vaccinations: {
    id: string;
    vaccineName: string | null;
    vaccineCode: string | null;
    administeredOn: string | null;
    expiresOn: string | null;
    lotNumber: string | null;
    veterinarianName: string | null;
    status: string | null;
    notes: string | null;
  }[];
  medications: {
    prescriptionId: string;
    medicationName: string;
    strength: string | null;
    quantity: number | null;
    refillsAllowed: number | null;
    daysSupply: number | null;
    sigInstructions: string | null;
    isControlledSubstance: boolean;
    status: string;
    prescribedAt: string;
  }[];
  allergies: { storeExists: false };
  history: {
    consults: {
      id: string;
      vetName: string | null;
      status: string;
      patientState: string | null;
      chiefComplaint: string | null;
      urgencyLevel: string | null;
      scheduledAt: string | null;
      createdAt: string;
      soapFinalizedAt: string | null;
    }[];
    referrals: {
      id: string;
      specialty: string | null;
      reason: string | null;
      urgency: string | null;
      status: string;
      targetName: string | null;
      createdAt: string;
    }[];
  };
  vcprs: {
    id: string;
    vetName: string | null;
    stateCode: string | null;
    establishedAt: string;
    expiresAt: string;
    isActive: boolean;
    activeNow: boolean;
  }[];
  insurance: {
    hasInsuranceOnRecord: boolean;
    coverage: { insurerName: string; policyNumber: string | null }[];
    claims: {
      id: string;
      insurerName: string;
      policyNumber: string | null;
      claimNumber: string | null;
      amountClaimedCents: number | null;
      amountApprovedCents: number | null;
      status: string;
      submittedAt: string | null;
      denialReason: string | null;
    }[];
  };
};

type VisitNote = {
  sessionId: string;
  vetName: string | null;
  sessionStatus: string;
  createdAt: string;
  isOwn: boolean;
  finalizedAt: string | null;
  soap: {
    subjective: string | null;
    objective: string | null;
    assessment: string | null;
    plan: string | null;
  };
};

function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

function money(cents: number | null) {
  return cents == null ? '—' : `$${(cents / 100).toFixed(2)}`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-base font-semibold text-gray-900">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-4 text-sm text-gray-500">
      {text}
    </p>
  );
}

export default function VetPatientDetailPage() {
  const params = useParams();
  const petId = String(params?.petId ?? '');
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [notes, setNotes] = useState<VisitNote[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!petId) return;
    (async () => {
      try {
        const [detailRes, notesRes] = await Promise.all([
          fetch(`/api/telemed/patients/${petId}`),
          fetch(`/api/telemed/patients/${petId}/notes`),
        ]);
        const detailBody = await detailRes.json().catch(() => null);
        if (!detailRes.ok) {
          setError(detailBody?.error ?? 'Could not load this patient.');
          return;
        }
        setPatient(detailBody?.patient ?? null);
        const notesBody = await notesRes.json().catch(() => null);
        setNotes(Array.isArray(notesBody?.notes) ? notesBody.notes : []);
      } catch {
        setError('Could not load this patient.');
      }
    })();
  }, [petId]);

  if (error) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-8">
        <Link href="/vet/patients" className="text-sm text-orange-600 hover:underline">
          ← All patients
        </Link>
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      </div>
    );
  }
  if (!patient) {
    return <div className="mx-auto max-w-4xl px-6 py-8 text-sm text-gray-500">Loading…</div>;
  }

  const p = patient.profile;

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/vet/patients" className="text-sm text-orange-600 hover:underline">
        ← All patients
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-gray-900">{p.name}</h1>
      <p className="mt-1 text-sm text-gray-500">
        {[p.species, p.breed, p.sex, p.alteredStatus, p.color].filter(Boolean).join(' · ') || '—'}
        {p.ownerName ? ` · Owner: ${p.ownerName}` : ''}
      </p>

      {p.medicalAlert && p.permanentAlert ? (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Medical alert:</strong> {p.permanentAlert}
        </div>
      ) : null}

      <Section title="Profile">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          {[
            ['Date of birth', fmtDate(p.dateOfBirth)],
            ['Weight', p.weight != null ? `${p.weight} ${p.weightUnit ?? ''}`.trim() : '—'],
            ['Microchip', p.microchipNumber ?? '—'],
            ['Status', p.status ?? '—'],
            ['Regular vet', p.regularVetName ?? '—'],
            ['Regular vet phone', p.regularVetPhone ?? '—'],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs uppercase tracking-wide text-gray-400">{label}</dt>
              <dd className="text-gray-800">{value}</dd>
            </div>
          ))}
        </dl>
        {[
          ['Medical notes', p.medicalNotes],
          ['Handling notes', p.handlingNotes],
          ['Behavioral notes', p.behavioralNotes],
        ]
          .filter(([, v]) => v)
          .map(([label, v]) => (
            <p key={label} className="mt-3 text-sm text-gray-700">
              <span className="font-medium">{label}: </span>
              {v}
            </p>
          ))}
      </Section>

      <Section title="Vaccinations">
        {patient.vaccinations.length === 0 ? (
          <Empty text="No vaccinations on record for this patient." />
        ) : (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
            {patient.vaccinations.map((v) => (
              <li key={v.id} className="px-4 py-3">
                <span className="font-medium text-gray-900">{v.vaccineName ?? v.vaccineCode ?? 'Vaccine'}</span>
                <span className="text-gray-500">
                  {' '}· given {fmtDate(v.administeredOn)}
                  {v.expiresOn ? ` · expires ${fmtDate(v.expiresOn)}` : ''}
                  {v.status ? ` · ${v.status}` : ''}
                  {v.veterinarianName ? ` · ${v.veterinarianName}` : ''}
                  {v.lotNumber ? ` · lot ${v.lotNumber}` : ''}
                </span>
                {v.notes ? <div className="text-gray-600">{v.notes}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Medications">
        <p className="mb-3 text-xs text-gray-500">
          The platform keeps no separate medication list — this is the
          patient&rsquo;s prescription record, which is the medication record.
        </p>
        {patient.medications.length === 0 ? (
          <Empty text="No prescriptions on record for this patient." />
        ) : (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
            {patient.medications.map((m) => (
              <li key={m.prescriptionId} className="px-4 py-3">
                <span className="font-medium text-gray-900">
                  {m.medicationName}
                  {m.strength ? ` ${m.strength}` : ''}
                </span>
                <span className="text-gray-500">
                  {' '}· {m.status} · prescribed {fmtDate(m.prescribedAt)}
                  {m.quantity != null ? ` · qty ${m.quantity}` : ''}
                  {m.daysSupply != null ? ` · ${m.daysSupply}-day supply` : ''}
                  {m.refillsAllowed != null ? ` · refills ${m.refillsAllowed}` : ''}
                  {m.isControlledSubstance ? ' · controlled substance' : ''}
                </span>
                {m.sigInstructions ? <div className="text-gray-600">{m.sigInstructions}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Allergies">
        <Empty text="No allergy record exists for patients in this platform yet — there is no allergy store to read. Medical, handling, and behavioral notes above are the closest record and are shown under their own names." />
      </Section>

      <Section title="Visit notes">
        {notes.length === 0 ? (
          <Empty text="No visit notes on this patient's record. Finalized visit notes are shared across the care team; your own drafts appear here too." />
        ) : (
          <div className="space-y-3">
            {notes.map((n) => (
              <div key={n.sessionId} className="rounded-lg border border-gray-200 px-4 py-3 text-sm">
                <div className="text-gray-500">
                  {fmtDate(n.createdAt)}
                  {n.vetName ? ` · ${n.vetName}` : ''}
                  {n.isOwn ? ' · yours' : ''}
                  {n.finalizedAt ? ` · finalized ${fmtDate(n.finalizedAt)}` : ' · draft'}
                </div>
                {(
                  [
                    ['Subjective', n.soap.subjective],
                    ['Objective', n.soap.objective],
                    ['Assessment', n.soap.assessment],
                    ['Plan', n.soap.plan],
                  ] as const
                )
                  .filter(([, v]) => v)
                  .map(([label, v]) => (
                    <p key={label} className="mt-1 text-gray-700">
                      <span className="font-medium">{label}: </span>
                      {v}
                    </p>
                  ))}
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="Consult history">
        {patient.history.consults.length === 0 ? (
          <Empty text="No consults on record for this patient." />
        ) : (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
            {patient.history.consults.map((c) => (
              <li key={c.id} className="px-4 py-3">
                <Link
                  href={`/vet/sessions/${c.id}`}
                  className="font-medium text-orange-600 hover:underline"
                >
                  {fmtDate(c.scheduledAt ?? c.createdAt)}
                </Link>
                <span className="text-gray-500">
                  {' '}· {c.status}
                  {c.vetName ? ` · ${c.vetName}` : ''}
                  {c.patientState ? ` · ${c.patientState}` : ''}
                  {c.urgencyLevel ? ` · ${c.urgencyLevel}` : ''}
                  {c.soapFinalizedAt ? ' · SOAP finalized' : ''}
                </span>
                {c.chiefComplaint ? <div className="text-gray-600">{c.chiefComplaint}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Referrals">
        {patient.history.referrals.length === 0 ? (
          <Empty text="No referrals on record for this patient." />
        ) : (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
            {patient.history.referrals.map((r) => (
              <li key={r.id} className="px-4 py-3">
                <span className="font-medium text-gray-900">{r.specialty ?? 'Referral'}</span>
                <span className="text-gray-500">
                  {' '}· {r.status}
                  {r.targetName ? ` · to ${r.targetName}` : ''}
                  {r.urgency ? ` · ${r.urgency}` : ''}
                  {' '}· {fmtDate(r.createdAt)}
                </span>
                {r.reason ? <div className="text-gray-600">{r.reason}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="VCPRs">
        {patient.vcprs.length === 0 ? (
          <Empty text="No VCPRs on record for this patient." />
        ) : (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
            {patient.vcprs.map((v) => (
              <li key={v.id} className="px-4 py-3 text-gray-700">
                {v.vetName ?? 'Veterinarian'}
                {v.stateCode ? ` · ${v.stateCode}` : ''}
                {' '}· established {fmtDate(v.establishedAt)} · expires {fmtDate(v.expiresAt)} ·{' '}
                {v.activeNow ? 'active now' : 'not active'}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Insurance">
        {!patient.insurance.hasInsuranceOnRecord ? (
          <Empty text="No insurance claims on record for this patient, so no coverage is on file." />
        ) : (
          <>
            {patient.insurance.coverage.length > 0 ? (
              <p className="mb-3 text-sm text-gray-700">
                Coverage seen on claims:{' '}
                {patient.insurance.coverage
                  .map((c) => `${c.insurerName}${c.policyNumber ? ` (policy ${c.policyNumber})` : ''}`)
                  .join('; ')}
              </p>
            ) : null}
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
              {patient.insurance.claims.map((c) => (
                <li key={c.id} className="px-4 py-3">
                  <span className="font-medium text-gray-900">{c.insurerName}</span>
                  <span className="text-gray-500">
                    {' '}· {c.status}
                    {c.claimNumber ? ` · claim ${c.claimNumber}` : ''}
                    {' '}· claimed {money(c.amountClaimedCents)} · approved {money(c.amountApprovedCents)}
                    {c.submittedAt ? ` · submitted ${fmtDate(c.submittedAt)}` : ''}
                  </span>
                  {c.denialReason ? <div className="text-gray-600">Denial reason: {c.denialReason}</div> : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </div>
  );
}
