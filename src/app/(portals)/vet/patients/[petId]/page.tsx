'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

// Telemedicine §3.3 — one patient's record for a vet who holds a real
// clinical link to the pet. Renders what GET /api/telemed/patients/
// :petId (and /notes) return. The Medications section shows the
// chart's current medication list (clinical.pet_medications) above
// the prescription record, and Allergies shows the allergy record
// (clinical.pet_allergies) — both stores are migration 20261176,
// both lists are writable from this page through the
// /medications and /allergies sub-routes (relationship-gated,
// audited), and the owner keeps the same lists for their own pets.
// The Recommended products section is §22.3 (migration 20261177):
// the vet recommends real sellable catalog products for this patient
// through the /recommendations sub-route (picker fed by
// /api/telemed/catalog/search); the owner reads the same rows under
// "Recommended by your vet".

type PetMedication = {
  id: string;
  medicationName: string;
  dose: string | null;
  frequency: string | null;
  startedOn: string | null;
  endedOn: string | null;
  prescriberNote: string | null;
  isActive: boolean;
  recordedByType: 'vet' | 'owner';
};

type PetAllergy = {
  id: string;
  allergen: string;
  reaction: string | null;
  severity: 'mild' | 'moderate' | 'severe' | 'life_threatening' | null;
  notedAt: string;
  recordedByType: 'vet' | 'owner';
};

type VetRecommendation = {
  id: string;
  productName: string;
  brand: string | null;
  slug: string | null;
  priceCents: number | null;
  note: string | null;
  vetName: string | null;
  createdAt: string;
};

type CatalogHit = {
  id: string;
  name: string;
  brand: string | null;
  slug: string | null;
  priceCents: number | null;
};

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
  currentMedications: PetMedication[];
  allergies: PetAllergy[];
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

const inputCls =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900';

function severityLabel(s: PetAllergy['severity']) {
  return s ? s.replace('_', ' ') : null;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-base font-semibold text-neutral-900">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-4 text-sm text-neutral-500">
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
  const [meds, setMeds] = useState<PetMedication[]>([]);
  const [allergies, setAllergies] = useState<PetAllergy[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [medForm, setMedForm] = useState({
    medicationName: '',
    dose: '',
    frequency: '',
    startedOn: '',
    prescriberNote: '',
  });
  const [allergyForm, setAllergyForm] = useState({
    allergen: '',
    reaction: '',
    severity: '',
  });
  const [savingMed, setSavingMed] = useState(false);
  const [savingAllergy, setSavingAllergy] = useState(false);
  const [recs, setRecs] = useState<VetRecommendation[]>([]);
  const [recQuery, setRecQuery] = useState('');
  const [recResults, setRecResults] = useState<CatalogHit[]>([]);
  const [recSelected, setRecSelected] = useState<CatalogHit | null>(null);
  const [recNote, setRecNote] = useState('');
  const [savingRec, setSavingRec] = useState(false);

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
        setMeds(
          Array.isArray(detailBody?.patient?.currentMedications)
            ? detailBody.patient.currentMedications
            : [],
        );
        setAllergies(
          Array.isArray(detailBody?.patient?.allergies) ? detailBody.patient.allergies : [],
        );
        const recRes = await fetch(`/api/telemed/patients/${petId}/recommendations`);
        const recBody = await recRes.json().catch(() => null);
        if (recRes.ok) {
          setRecs(Array.isArray(recBody?.recommendations) ? recBody.recommendations : []);
        }
        const notesBody = await notesRes.json().catch(() => null);
        setNotes(Array.isArray(notesBody?.notes) ? notesBody.notes : []);
      } catch {
        setError('Could not load this patient.');
      }
    })();
  }, [petId]);

  async function refreshMeds() {
    const res = await fetch(`/api/telemed/patients/${petId}/medications`);
    const body = await res.json().catch(() => null);
    if (res.ok) setMeds(Array.isArray(body?.medications) ? body.medications : []);
  }

  async function refreshAllergies() {
    const res = await fetch(`/api/telemed/patients/${petId}/allergies`);
    const body = await res.json().catch(() => null);
    if (res.ok) setAllergies(Array.isArray(body?.allergies) ? body.allergies : []);
  }

  async function refreshRecs() {
    const res = await fetch(`/api/telemed/patients/${petId}/recommendations`);
    const body = await res.json().catch(() => null);
    if (res.ok) setRecs(Array.isArray(body?.recommendations) ? body.recommendations : []);
  }

  async function searchRecProducts(q: string) {
    setRecQuery(q);
    setRecSelected(null);
    if (q.trim().length < 2) {
      setRecResults([]);
      return;
    }
    const res = await fetch(`/api/telemed/catalog/search?q=${encodeURIComponent(q)}`).catch(() => null);
    const body = await res?.json().catch(() => null);
    setRecResults(res?.ok && Array.isArray(body?.results) ? body.results : []);
  }

  async function addRec(e: React.FormEvent) {
    e.preventDefault();
    if (!recSelected) {
      setActionError('Choose a product from the search results to recommend.');
      return;
    }
    setSavingRec(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/telemed/patients/${petId}/recommendations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalogItemId: recSelected.id,
          note: recNote || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(body?.error ?? 'Could not add the recommendation.');
        return;
      }
      setRecQuery('');
      setRecResults([]);
      setRecSelected(null);
      setRecNote('');
      await refreshRecs();
    } finally {
      setSavingRec(false);
    }
  }

  async function removeRec(r: VetRecommendation) {
    setActionError(null);
    const res = await fetch(`/api/telemed/patients/${petId}/recommendations/${r.id}`, {
      method: 'DELETE',
    }).catch(() => null);
    if (!res?.ok) {
      setActionError('That recommendation could not be withdrawn. Please try again.');
      return;
    }
    await refreshRecs();
  }

  async function addMed(e: React.FormEvent) {
    e.preventDefault();
    setSavingMed(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/telemed/patients/${petId}/medications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          medicationName: medForm.medicationName,
          dose: medForm.dose || null,
          frequency: medForm.frequency || null,
          startedOn: medForm.startedOn || null,
          prescriberNote: medForm.prescriberNote || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(body?.error ?? 'Could not add the medication.');
        return;
      }
      setMedForm({ medicationName: '', dose: '', frequency: '', startedOn: '', prescriberNote: '' });
      await refreshMeds();
    } finally {
      setSavingMed(false);
    }
  }

  async function stopMed(m: PetMedication) {
    setActionError(null);
    const res = await fetch(`/api/telemed/patients/${petId}/medications/${m.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isActive: false,
        endedOn: new Date().toISOString().slice(0, 10),
      }),
    }).catch(() => null);
    if (!res?.ok) {
      setActionError('That medication could not be updated. Please try again.');
      return;
    }
    await refreshMeds();
  }

  async function removeMed(m: PetMedication) {
    setActionError(null);
    const res = await fetch(`/api/telemed/patients/${petId}/medications/${m.id}`, {
      method: 'DELETE',
    }).catch(() => null);
    if (!res?.ok) {
      setActionError('That medication could not be removed. Please try again.');
      return;
    }
    await refreshMeds();
  }

  async function addAllergy(e: React.FormEvent) {
    e.preventDefault();
    setSavingAllergy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/telemed/patients/${petId}/allergies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          allergen: allergyForm.allergen,
          reaction: allergyForm.reaction || null,
          severity: allergyForm.severity || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(body?.error ?? 'Could not add the allergy.');
        return;
      }
      setAllergyForm({ allergen: '', reaction: '', severity: '' });
      await refreshAllergies();
    } finally {
      setSavingAllergy(false);
    }
  }

  async function removeAllergy(a: PetAllergy) {
    setActionError(null);
    const res = await fetch(`/api/telemed/patients/${petId}/allergies/${a.id}`, {
      method: 'DELETE',
    }).catch(() => null);
    if (!res?.ok) {
      setActionError('That allergy could not be removed. Please try again.');
      return;
    }
    await refreshAllergies();
  }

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
    return <div className="mx-auto max-w-4xl px-6 py-8 text-sm text-neutral-500">Loading…</div>;
  }

  const p = patient.profile;

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/vet/patients" className="text-sm text-orange-600 hover:underline">
        ← All patients
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">{p.name}</h1>
      <p className="mt-1 text-sm text-neutral-500">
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
              <dt className="text-xs uppercase tracking-wide text-neutral-400">{label}</dt>
              <dd className="text-neutral-800">{value}</dd>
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
            <p key={label} className="mt-3 text-sm text-neutral-700">
              <span className="font-medium">{label}: </span>
              {v}
            </p>
          ))}
      </Section>

      <Section title="Vaccinations">
        {patient.vaccinations.length === 0 ? (
          <Empty text="No vaccinations on record for this patient." />
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {patient.vaccinations.map((v) => (
              <li key={v.id} className="px-4 py-3">
                <span className="font-medium text-neutral-900">{v.vaccineName ?? v.vaccineCode ?? 'Vaccine'}</span>
                <span className="text-neutral-500">
                  {' '}· given {fmtDate(v.administeredOn)}
                  {v.expiresOn ? ` · expires ${fmtDate(v.expiresOn)}` : ''}
                  {v.status ? ` · ${v.status}` : ''}
                  {v.veterinarianName ? ` · ${v.veterinarianName}` : ''}
                  {v.lotNumber ? ` · lot ${v.lotNumber}` : ''}
                </span>
                {v.notes ? <div className="text-neutral-600">{v.notes}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {actionError ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {actionError}
        </div>
      ) : null}

      <Section title="Medications">
        {meds.length === 0 ? (
          <Empty text="No medications on this patient's list yet. Add the first one below." />
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {meds.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-4 px-4 py-3">
                <div>
                  <span className="font-medium text-neutral-900">
                    {m.medicationName}
                    {m.dose ? ` · ${m.dose}` : ''}
                  </span>
                  <span className="text-neutral-500">
                    {m.frequency ? ` · ${m.frequency}` : ''}
                    {m.startedOn ? ` · from ${fmtDate(m.startedOn)}` : ''}
                    {m.endedOn ? ` · to ${fmtDate(m.endedOn)}` : ''}
                    {' '}· {m.isActive ? 'active' : 'stopped'}
                    {' '}· recorded by {m.recordedByType === 'vet' ? 'the care team' : 'the owner'}
                  </span>
                  {m.prescriberNote ? <div className="text-neutral-600">{m.prescriberNote}</div> : null}
                </div>
                <div className="flex shrink-0 gap-2 text-xs">
                  {m.isActive ? (
                    <button
                      onClick={() => stopMed(m)}
                      className="rounded-lg border border-neutral-300 px-2 py-1 text-neutral-700 hover:bg-neutral-50"
                    >
                      Mark stopped
                    </button>
                  ) : null}
                  <button
                    onClick={() => removeMed(m)}
                    className="rounded-lg border border-neutral-300 px-2 py-1 text-red-600 hover:bg-red-50"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={addMed} className="mt-4 space-y-3 rounded-lg border border-neutral-200 p-4">
          <h3 className="text-sm font-semibold text-neutral-900">Add a medication</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-neutral-500">
              Medication
              <input
                className={inputCls}
                value={medForm.medicationName}
                onChange={(e) => setMedForm({ ...medForm, medicationName: e.target.value })}
                required
              />
            </label>
            <label className="block text-xs text-neutral-500">
              Dose
              <input
                className={inputCls}
                value={medForm.dose}
                onChange={(e) => setMedForm({ ...medForm, dose: e.target.value })}
                placeholder="e.g. 75 mg, one tablet"
              />
            </label>
            <label className="block text-xs text-neutral-500">
              Frequency
              <input
                className={inputCls}
                value={medForm.frequency}
                onChange={(e) => setMedForm({ ...medForm, frequency: e.target.value })}
                placeholder="e.g. twice daily"
              />
            </label>
            <label className="block text-xs text-neutral-500">
              Started on
              <input
                type="date"
                className={inputCls}
                value={medForm.startedOn}
                onChange={(e) => setMedForm({ ...medForm, startedOn: e.target.value })}
              />
            </label>
            <label className="block text-xs text-neutral-500 sm:col-span-2">
              Prescriber note
              <input
                className={inputCls}
                value={medForm.prescriberNote}
                onChange={(e) => setMedForm({ ...medForm, prescriberNote: e.target.value })}
                placeholder="Why it's prescribed, cautions, administration"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={savingMed}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {savingMed ? 'Saving…' : 'Add medication'}
          </button>
        </form>

        <h3 className="mt-6 text-sm font-semibold text-neutral-900">Prescription record</h3>
        <p className="mb-3 mt-1 text-xs text-neutral-500">
          Prescriptions this platform has issued for this patient.
        </p>
        {patient.medications.length === 0 ? (
          <Empty text="No prescriptions on record for this patient." />
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {patient.medications.map((m) => (
              <li key={m.prescriptionId} className="px-4 py-3">
                <span className="font-medium text-neutral-900">
                  {m.medicationName}
                  {m.strength ? ` ${m.strength}` : ''}
                </span>
                <span className="text-neutral-500">
                  {' '}· {m.status} · prescribed {fmtDate(m.prescribedAt)}
                  {m.quantity != null ? ` · qty ${m.quantity}` : ''}
                  {m.daysSupply != null ? ` · ${m.daysSupply}-day supply` : ''}
                  {m.refillsAllowed != null ? ` · refills ${m.refillsAllowed}` : ''}
                  {m.isControlledSubstance ? ' · controlled substance' : ''}
                </span>
                {m.sigInstructions ? <div className="text-neutral-600">{m.sigInstructions}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Allergies">
        {allergies.length === 0 ? (
          <Empty text="No allergies on record for this patient." />
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {allergies.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-4 px-4 py-3">
                <div className="text-sm">
                  <span className="font-medium text-neutral-900">{a.allergen}</span>
                  <span className="text-neutral-500">
                    {a.severity ? ` · ${severityLabel(a.severity)}` : ''}
                    {' '}· noted {fmtDate(a.notedAt)}
                    {' '}· recorded by {a.recordedByType === 'vet' ? 'the care team' : 'the owner'}
                  </span>
                  {a.reaction ? <div className="text-neutral-600">Reaction: {a.reaction}</div> : null}
                </div>
                <button
                  onClick={() => removeAllergy(a)}
                  className="shrink-0 rounded-lg border border-neutral-300 px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={addAllergy} className="mt-4 space-y-3 rounded-lg border border-neutral-200 p-4">
          <h3 className="text-sm font-semibold text-neutral-900">Add an allergy</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-neutral-500">
              Allergen
              <input
                className={inputCls}
                value={allergyForm.allergen}
                onChange={(e) => setAllergyForm({ ...allergyForm, allergen: e.target.value })}
                placeholder="e.g. chicken, penicillin, bee stings"
                required
              />
            </label>
            <label className="block text-xs text-neutral-500">
              Severity
              <select
                className={inputCls}
                value={allergyForm.severity}
                onChange={(e) => setAllergyForm({ ...allergyForm, severity: e.target.value })}
              >
                <option value="">Not recorded</option>
                <option value="mild">Mild</option>
                <option value="moderate">Moderate</option>
                <option value="severe">Severe</option>
                <option value="life_threatening">Life threatening</option>
              </select>
            </label>
            <label className="block text-xs text-neutral-500 sm:col-span-2">
              Reaction
              <input
                className={inputCls}
                value={allergyForm.reaction}
                onChange={(e) => setAllergyForm({ ...allergyForm, reaction: e.target.value })}
                placeholder="What happens on exposure — hives, swelling, vomiting…"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={savingAllergy}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {savingAllergy ? 'Saving…' : 'Add allergy'}
          </button>
        </form>
      </Section>

      <Section title="Recommended products">
        <p className="mb-3 text-xs text-neutral-500">
          Over-the-counter and diet products you recommend for this patient (§22.3). The owner
          sees these under “Recommended by your vet” and buys through the shop.
        </p>
        {recs.length === 0 ? (
          <Empty text="No products recommended for this patient yet. Search the catalog below to add the first one." />
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {recs.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-4 px-4 py-3">
                <div>
                  <span className="font-medium text-neutral-900">{r.productName}</span>
                  <span className="text-neutral-500">
                    {r.brand ? ` · ${r.brand}` : ''}
                    {r.priceCents != null ? ` · $${(r.priceCents / 100).toFixed(2)}` : ''}
                    {' '}· recommended {fmtDate(r.createdAt)}
                    {r.vetName ? ` by ${r.vetName}` : ''}
                  </span>
                  {r.note ? <div className="text-neutral-600">{r.note}</div> : null}
                </div>
                <button
                  onClick={() => removeRec(r)}
                  className="shrink-0 rounded-lg border border-neutral-300 px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                >
                  Withdraw
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={addRec} className="mt-4 space-y-3 rounded-lg border border-neutral-200 p-4">
          <h3 className="text-sm font-semibold text-neutral-900">Recommend a product</h3>
          <label className="block text-xs text-neutral-500">
            Search the catalog
            <input
              className={inputCls}
              value={recQuery}
              onChange={(e) => searchRecProducts(e.target.value)}
              placeholder="e.g. joint supplement, dental chews, sensitive-stomach food"
            />
          </label>
          {recResults.length > 0 && !recSelected ? (
            <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
              {recResults.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setRecSelected(h);
                      setRecQuery(h.name);
                      setRecResults([]);
                    }}
                    className="w-full px-4 py-2 text-left hover:bg-neutral-50"
                  >
                    <span className="font-medium text-neutral-900">{h.name}</span>
                    <span className="text-neutral-500">
                      {h.brand ? ` · ${h.brand}` : ''}
                      {h.priceCents != null ? ` · $${(h.priceCents / 100).toFixed(2)}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {recSelected ? (
            <p className="text-sm text-neutral-700">
              Selected: <span className="font-medium text-neutral-900">{recSelected.name}</span>
              {recSelected.priceCents != null
                ? ` · $${(recSelected.priceCents / 100).toFixed(2)}`
                : ''}
            </p>
          ) : null}
          <label className="block text-xs text-neutral-500">
            Note for the owner (optional)
            <input
              className={inputCls}
              value={recNote}
              onChange={(e) => setRecNote(e.target.value)}
              placeholder="Why this product, how to use it"
            />
          </label>
          <button
            type="submit"
            disabled={savingRec || !recSelected}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {savingRec ? 'Saving…' : 'Add recommendation'}
          </button>
        </form>
      </Section>

      <Section title="Visit notes">
        {notes.length === 0 ? (
          <Empty text="No visit notes on this patient's record. Finalized visit notes are shared across the care team; your own drafts appear here too." />
        ) : (
          <div className="space-y-3">
            {notes.map((n) => (
              <div key={n.sessionId} className="rounded-lg border border-neutral-200 px-4 py-3 text-sm">
                <div className="text-neutral-500">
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
                    <p key={label} className="mt-1 text-neutral-700">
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
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {patient.history.consults.map((c) => (
              <li key={c.id} className="px-4 py-3">
                <Link
                  href={`/vet/sessions/${c.id}`}
                  className="font-medium text-orange-600 hover:underline"
                >
                  {fmtDate(c.scheduledAt ?? c.createdAt)}
                </Link>
                <span className="text-neutral-500">
                  {' '}· {c.status}
                  {c.vetName ? ` · ${c.vetName}` : ''}
                  {c.patientState ? ` · ${c.patientState}` : ''}
                  {c.urgencyLevel ? ` · ${c.urgencyLevel}` : ''}
                  {c.soapFinalizedAt ? ' · SOAP finalized' : ''}
                </span>
                {c.chiefComplaint ? <div className="text-neutral-600">{c.chiefComplaint}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Referrals">
        {patient.history.referrals.length === 0 ? (
          <Empty text="No referrals on record for this patient." />
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {patient.history.referrals.map((r) => (
              <li key={r.id} className="px-4 py-3">
                <span className="font-medium text-neutral-900">{r.specialty ?? 'Referral'}</span>
                <span className="text-neutral-500">
                  {' '}· {r.status}
                  {r.targetName ? ` · to ${r.targetName}` : ''}
                  {r.urgency ? ` · ${r.urgency}` : ''}
                  {' '}· {fmtDate(r.createdAt)}
                </span>
                {r.reason ? <div className="text-neutral-600">{r.reason}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="VCPRs">
        {patient.vcprs.length === 0 ? (
          <Empty text="No VCPRs on record for this patient." />
        ) : (
          <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {patient.vcprs.map((v) => (
              <li key={v.id} className="px-4 py-3 text-neutral-700">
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
              <p className="mb-3 text-sm text-neutral-700">
                Coverage seen on claims:{' '}
                {patient.insurance.coverage
                  .map((c) => `${c.insurerName}${c.policyNumber ? ` (policy ${c.policyNumber})` : ''}`)
                  .join('; ')}
              </p>
            ) : null}
            <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
              {patient.insurance.claims.map((c) => (
                <li key={c.id} className="px-4 py-3">
                  <span className="font-medium text-neutral-900">{c.insurerName}</span>
                  <span className="text-neutral-500">
                    {' '}· {c.status}
                    {c.claimNumber ? ` · claim ${c.claimNumber}` : ''}
                    {' '}· claimed {money(c.amountClaimedCents)} · approved {money(c.amountApprovedCents)}
                    {c.submittedAt ? ` · submitted ${fmtDate(c.submittedAt)}` : ''}
                  </span>
                  {c.denialReason ? <div className="text-neutral-600">Denial reason: {c.denialReason}</div> : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </div>
  );
}
