'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §9.3 — the owner's medication reminders, over
// GET/POST /api/customer/telemedicine/reminders (+ PATCH/DELETE on
// [id]). Renders only the owner's own reminders and pets; the store
// not being provisioned yet is stated plainly (503 STORE_NOT_PROVISIONED).

type Reminder = {
  id: string;
  petId: string;
  petName: string | null;
  medicationName: string;
  dosage: string | null;
  frequency: string | null;
  timesOfDay: string[];
  startsOn: string;
  endsOn: string | null;
  isActive: boolean;
  notes: string | null;
};

type Pet = { id: string; name: string };

const inputCls =
  'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground';

export default function MedRemindersPage() {
  const [reminders, setReminders] = useState<Reminder[] | null>(null);
  const [pets, setPets] = useState<Pet[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    petId: '',
    medicationName: '',
    dosage: '',
    frequency: '',
    times: '',
    startsOn: '',
    endsOn: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  async function load() {
    const res = await fetch('/api/customer/telemedicine/reminders');
    const body = await res.json().catch(() => null);
    if (res.status === 503 && body?.code === 'STORE_NOT_PROVISIONED') {
      setNotice(body.error);
      setReminders([]);
      return;
    }
    if (!res.ok) {
      setError(body?.error ?? 'Could not load your reminders.');
      return;
    }
    setReminders(Array.isArray(body?.reminders) ? body.reminders : []);
    setPets(Array.isArray(body?.pets) ? body.pets : []);
  }

  useEffect(() => {
    load().catch(() => setError('Could not load your reminders.'));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/customer/telemedicine/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          petId: form.petId || pets[0]?.id,
          medicationName: form.medicationName,
          dosage: form.dosage || null,
          frequency: form.frequency || null,
          timesOfDay: form.times
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          startsOn: form.startsOn || null,
          endsOn: form.endsOn || null,
          notes: form.notes || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not save the reminder.');
        return;
      }
      setForm({
        petId: '',
        medicationName: '',
        dosage: '',
        frequency: '',
        times: '',
        startsOn: '',
        endsOn: '',
        notes: '',
      });
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function toggle(r: Reminder) {
    await fetch(`/api/customer/telemedicine/reminders/${r.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !r.isActive }),
    }).catch(() => setError('That reminder could not be updated. Please try again.'));
    await load();
  }

  async function remove(r: Reminder) {
    await fetch(`/api/customer/telemedicine/reminders/${r.id}`, {
      method: 'DELETE',
    }).catch(() => setError('That reminder could not be removed. Please try again.'));
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-3xl p-4 md:p-6">
      <Link href="/customer/health/telemedicine" className="text-sm text-primary hover:underline">
        ← Telemedicine
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-foreground">Medication reminders</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Reminders for your pets&rsquo; medications, sent by email and text on the
        days they&rsquo;re due.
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

      {reminders === null ? (
        <p className="mt-6 text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          {reminders.length === 0 && !notice ? (
            <p className="mt-6 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
              No reminders yet. Add one below and we&rsquo;ll nudge you when a dose is due.
            </p>
          ) : (
            <ul className="mt-6 divide-y divide-border rounded-xl border border-border">
              {reminders.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div className="text-sm">
                    <span className="font-medium text-foreground">
                      {r.medicationName}
                      {r.dosage ? ` · ${r.dosage}` : ''}
                    </span>
                    <div className="text-muted-foreground">
                      {r.petName ?? 'Pet'}
                      {r.frequency ? ` · ${r.frequency}` : ''}
                      {r.timesOfDay.length ? ` · ${r.timesOfDay.join(', ')}` : ''}
                      {' '}· from {r.startsOn}
                      {r.endsOn ? ` to ${r.endsOn}` : ''}
                      {r.isActive ? '' : ' · paused'}
                    </div>
                    {r.notes ? <div className="text-muted-foreground">{r.notes}</div> : null}
                  </div>
                  <div className="flex shrink-0 gap-2 text-xs">
                    <button
                      onClick={() => toggle(r)}
                      className="rounded-md border border-border px-2 py-1 hover:bg-muted"
                    >
                      {r.isActive ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      onClick={() => remove(r)}
                      className="rounded-md border border-border px-2 py-1 text-red-600 hover:bg-red-50"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {!notice ? (
            <form onSubmit={create} className="mt-8 space-y-3 rounded-xl border border-border p-4">
              <h2 className="text-sm font-semibold text-foreground">Add a reminder</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs text-muted-foreground">
                  Pet
                  <select
                    className={inputCls}
                    value={form.petId || pets[0]?.id || ''}
                    onChange={(e) => setForm({ ...form, petId: e.target.value })}
                    required
                  >
                    {pets.length === 0 ? <option value="">No pets on your account</option> : null}
                    {pets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-muted-foreground">
                  Medication
                  <input
                    className={inputCls}
                    value={form.medicationName}
                    onChange={(e) => setForm({ ...form, medicationName: e.target.value })}
                    required
                  />
                </label>
                <label className="block text-xs text-muted-foreground">
                  Dosage
                  <input
                    className={inputCls}
                    value={form.dosage}
                    onChange={(e) => setForm({ ...form, dosage: e.target.value })}
                    placeholder="e.g. 10 mg, one tablet"
                  />
                </label>
                <label className="block text-xs text-muted-foreground">
                  Frequency
                  <input
                    className={inputCls}
                    value={form.frequency}
                    onChange={(e) => setForm({ ...form, frequency: e.target.value })}
                    placeholder="e.g. twice daily"
                  />
                </label>
                <label className="block text-xs text-muted-foreground">
                  Times of day (24h, comma-separated)
                  <input
                    className={inputCls}
                    value={form.times}
                    onChange={(e) => setForm({ ...form, times: e.target.value })}
                    placeholder="08:00, 20:00"
                  />
                </label>
                <label className="block text-xs text-muted-foreground">
                  Starts on
                  <input
                    type="date"
                    className={inputCls}
                    value={form.startsOn}
                    onChange={(e) => setForm({ ...form, startsOn: e.target.value })}
                  />
                </label>
                <label className="block text-xs text-muted-foreground">
                  Ends on (optional)
                  <input
                    type="date"
                    className={inputCls}
                    value={form.endsOn}
                    onChange={(e) => setForm({ ...form, endsOn: e.target.value })}
                  />
                </label>
                <label className="block text-xs text-muted-foreground sm:col-span-2">
                  Notes (optional)
                  <input
                    className={inputCls}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={saving || pets.length === 0}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save reminder'}
              </button>
            </form>
          ) : null}
        </>
      )}
    </div>
  );
}
