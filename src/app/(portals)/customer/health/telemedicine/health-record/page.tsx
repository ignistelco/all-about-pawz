'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §3.3.3 / §3.3.4 — the owner's side of their pets'
// medication lists and allergy records (clinical.pet_medications /
// clinical.pet_allergies, migration 20261176), over
// GET/POST /api/customer/telemedicine/medications and /allergies
// (+ PATCH/DELETE on [id]). The same rows the care team sees on
// the patient record: entries either side records appear here,
// labeled with which side recorded them.

type Medication = {
  id: string;
  petId: string;
  petName: string | null;
  medicationName: string;
  dose: string | null;
  frequency: string | null;
  startedOn: string | null;
  endedOn: string | null;
  prescriberNote: string | null;
  isActive: boolean;
  recordedByType: 'vet' | 'owner';
};

type Allergy = {
  id: string;
  petId: string;
  petName: string | null;
  allergen: string;
  reaction: string | null;
  severity: 'mild' | 'moderate' | 'severe' | 'life_threatening' | null;
  notedAt: string;
  recordedByType: 'vet' | 'owner';
};

type Pet = { id: string; name: string };

const inputCls =
  'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground';

const fmtDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString();
};

export default function HealthRecordPage() {
  const [medications, setMedications] = useState<Medication[] | null>(null);
  const [allergies, setAllergies] = useState<Allergy[] | null>(null);
  const [pets, setPets] = useState<Pet[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [medForm, setMedForm] = useState({
    petId: '',
    medicationName: '',
    dose: '',
    frequency: '',
    startsOn: '',
    endsOn: '',
    prescriberNote: '',
  });
  const [allergyForm, setAllergyForm] = useState({
    petId: '',
    allergen: '',
    reaction: '',
    severity: '',
  });
  const [savingMed, setSavingMed] = useState(false);
  const [savingAllergy, setSavingAllergy] = useState(false);

  async function load() {
    const [medRes, allergyRes] = await Promise.all([
      fetch('/api/customer/telemedicine/medications'),
      fetch('/api/customer/telemedicine/allergies'),
    ]);
    const medBody = await medRes.json().catch(() => null);
    const allergyBody = await allergyRes.json().catch(() => null);
    if (!medRes.ok || !allergyRes.ok) {
      setError(
        medBody?.error ?? allergyBody?.error ?? 'Could not load your pets’ health record.',
      );
      return;
    }
    setMedications(Array.isArray(medBody?.medications) ? medBody.medications : []);
    setAllergies(Array.isArray(allergyBody?.allergies) ? allergyBody.allergies : []);
    const petList = Array.isArray(medBody?.pets) ? medBody.pets : allergyBody?.pets;
    setPets(Array.isArray(petList) ? petList : []);
  }

  useEffect(() => {
    load().catch(() => setError('Could not load your pets’ health record.'));
  }, []);

  async function createMed(e: React.FormEvent) {
    e.preventDefault();
    setSavingMed(true);
    setError(null);
    try {
      const res = await fetch('/api/customer/telemedicine/medications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          petId: medForm.petId || pets[0]?.id,
          medicationName: medForm.medicationName,
          dose: medForm.dose || null,
          frequency: medForm.frequency || null,
          startsOn: medForm.startsOn || null,
          endedOn: medForm.endsOn || null,
          prescriberNote: medForm.prescriberNote || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not save the medication.');
        return;
      }
      setMedForm({
        petId: '',
        medicationName: '',
        dose: '',
        frequency: '',
        startsOn: '',
        endsOn: '',
        prescriberNote: '',
      });
      await load();
    } finally {
      setSavingMed(false);
    }
  }

  async function toggleMed(m: Medication) {
    await fetch(`/api/customer/telemedicine/medications/${m.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !m.isActive }),
    }).catch(() => setError('That medication could not be updated. Please try again.'));
    await load();
  }

  async function removeMed(m: Medication) {
    await fetch(`/api/customer/telemedicine/medications/${m.id}`, {
      method: 'DELETE',
    }).catch(() => setError('That medication could not be removed. Please try again.'));
    await load();
  }

  async function createAllergy(e: React.FormEvent) {
    e.preventDefault();
    setSavingAllergy(true);
    setError(null);
    try {
      const res = await fetch('/api/customer/telemedicine/allergies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          petId: allergyForm.petId || pets[0]?.id,
          allergen: allergyForm.allergen,
          reaction: allergyForm.reaction || null,
          severity: allergyForm.severity || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not save the allergy.');
        return;
      }
      setAllergyForm({ petId: '', allergen: '', reaction: '', severity: '' });
      await load();
    } finally {
      setSavingAllergy(false);
    }
  }

  async function removeAllergy(a: Allergy) {
    await fetch(`/api/customer/telemedicine/allergies/${a.id}`, {
      method: 'DELETE',
    }).catch(() => setError('That allergy could not be removed. Please try again.'));
    await load();
  }

  const petSelect = (
    value: string,
    onChange: (v: string) => void,
  ) => (
    <select
      className={inputCls}
      value={value || pets[0]?.id || ''}
      onChange={(e) => onChange(e.target.value)}
      required
    >
      {pets.length === 0 ? <option value="">No pets on your account</option> : null}
      {pets.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );

  // A failed read throws to the error boundary — no designed failure wall (standing rule).
  if (error) throw new Error(error);
  return (
    <div className="mx-auto w-full max-w-3xl p-4 md:p-6">
      <Link href="/customer/health/telemedicine" className="text-sm text-primary hover:underline">
        ← Telemedicine
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-foreground">Medications &amp; allergies</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        What your pets are taking and what they&rsquo;re allergic to. Your care team sees the
        same lists on your pet&rsquo;s record — and anything they record shows up here.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {medications === null || allergies === null ? (
        <p className="mt-6 text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <h2 className="mt-8 text-base font-semibold text-foreground">Medications</h2>
          {medications.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
              No medications recorded yet. Add the first one below.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
              {medications.map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div className="text-sm">
                    <span className="font-medium text-foreground">
                      {m.medicationName}
                      {m.dose ? ` · ${m.dose}` : ''}
                    </span>
                    <div className="text-muted-foreground">
                      {m.petName ?? 'Pet'}
                      {m.frequency ? ` · ${m.frequency}` : ''}
                      {m.startedOn ? ` · from ${fmtDate(m.startedOn)}` : ''}
                      {m.endedOn ? ` · to ${fmtDate(m.endedOn)}` : ''}
                      {m.isActive ? '' : ' · stopped'}
                      {m.recordedByType === 'vet' ? ' · recorded by your care team' : ''}
                    </div>
                    {m.prescriberNote ? (
                      <div className="text-muted-foreground">{m.prescriberNote}</div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-2 text-xs">
                    <button
                      onClick={() => toggleMed(m)}
                      className="rounded-md border border-border px-2 py-1 hover:bg-muted"
                    >
                      {m.isActive ? 'Mark stopped' : 'Resume'}
                    </button>
                    <button
                      onClick={() => removeMed(m)}
                      className="rounded-md border border-border px-2 py-1 text-red-600 hover:bg-red-50"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={createMed} className="mt-4 space-y-3 rounded-xl border border-border p-4">
            <h3 className="text-sm font-semibold text-foreground">Add a medication</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-muted-foreground">
                Pet
                {petSelect(medForm.petId, (v) => setMedForm({ ...medForm, petId: v }))}
              </label>
              <label className="block text-xs text-muted-foreground">
                Medication
                <input
                  className={inputCls}
                  value={medForm.medicationName}
                  onChange={(e) => setMedForm({ ...medForm, medicationName: e.target.value })}
                  required
                />
              </label>
              <label className="block text-xs text-muted-foreground">
                Dose
                <input
                  className={inputCls}
                  value={medForm.dose}
                  onChange={(e) => setMedForm({ ...medForm, dose: e.target.value })}
                  placeholder="e.g. 75 mg, one tablet"
                />
              </label>
              <label className="block text-xs text-muted-foreground">
                Frequency
                <input
                  className={inputCls}
                  value={medForm.frequency}
                  onChange={(e) => setMedForm({ ...medForm, frequency: e.target.value })}
                  placeholder="e.g. twice daily"
                />
              </label>
              <label className="block text-xs text-muted-foreground">
                Started on
                <input
                  type="date"
                  className={inputCls}
                  value={medForm.startsOn}
                  onChange={(e) => setMedForm({ ...medForm, startsOn: e.target.value })}
                />
              </label>
              <label className="block text-xs text-muted-foreground">
                Ends on (optional)
                <input
                  type="date"
                  className={inputCls}
                  value={medForm.endsOn}
                  onChange={(e) => setMedForm({ ...medForm, endsOn: e.target.value })}
                />
              </label>
              <label className="block text-xs text-muted-foreground sm:col-span-2">
                Note (optional)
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
              disabled={savingMed || pets.length === 0}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {savingMed ? 'Saving…' : 'Add medication'}
            </button>
          </form>

          <h2 className="mt-10 text-base font-semibold text-foreground">Allergies</h2>
          {allergies.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
              No allergies recorded. If your pet reacts to a food, medicine, or anything
              else, note it below so every vet who treats them sees it first.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
              {allergies.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div className="text-sm">
                    <span className="font-medium text-foreground">{a.allergen}</span>
                    <div className="text-muted-foreground">
                      {a.petName ?? 'Pet'}
                      {a.severity ? ` · ${a.severity.replace('_', ' ')}` : ''}
                      {' '}· noted {fmtDate(a.notedAt)}
                      {a.recordedByType === 'vet' ? ' · recorded by your care team' : ''}
                    </div>
                    {a.reaction ? <div className="text-muted-foreground">Reaction: {a.reaction}</div> : null}
                  </div>
                  <button
                    onClick={() => removeAllergy(a)}
                    className="shrink-0 rounded-md border border-border px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={createAllergy} className="mt-4 space-y-3 rounded-xl border border-border p-4">
            <h3 className="text-sm font-semibold text-foreground">Add an allergy</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-muted-foreground">
                Pet
                {petSelect(allergyForm.petId, (v) => setAllergyForm({ ...allergyForm, petId: v }))}
              </label>
              <label className="block text-xs text-muted-foreground">
                Allergen
                <input
                  className={inputCls}
                  value={allergyForm.allergen}
                  onChange={(e) => setAllergyForm({ ...allergyForm, allergen: e.target.value })}
                  placeholder="e.g. chicken, penicillin, bee stings"
                  required
                />
              </label>
              <label className="block text-xs text-muted-foreground">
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
              <label className="block text-xs text-muted-foreground">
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
              disabled={savingAllergy || pets.length === 0}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {savingAllergy ? 'Saving…' : 'Add allergy'}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
