'use client';

import { useEffect, useMemo, useState } from 'react';

// Telemedicine §14.3 + §10.2 — the vet's availability workbench over
// /api/telemed/availability (clinical.vet_shifts): declare windows,
// see what's booked, withdraw unbooked windows. This page replaces
// the read-only shifts table this section used to render. The
// coverage strip is §10.2's presentation: the hours your declared
// windows cover over the next 7 days, computed from the same shift
// rows — nothing else in the platform computes coverage, so what's
// shown is exactly what you declared.

type Shift = {
  id: string;
  stateCode: string;
  startTime: string;
  endTime: string;
  isBooked: boolean;
  consultationId: string | null;
  bookable: boolean;
};

const inputCls =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900';

function fmtRange(s: Shift) {
  const a = new Date(s.startTime);
  const b = new Date(s.endTime);
  return `${a.toLocaleString()} → ${b.toLocaleTimeString()}`;
}

export default function VetAvailabilityPage() {
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ stateCode: '', start: '', end: '' });
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch('/api/telemed/availability');
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setError(body?.error ?? 'Could not load your availability.');
      return;
    }
    setShifts(Array.isArray(body?.shifts) ? body.shifts : []);
  }

  useEffect(() => {
    load().catch(() => setError('Could not load your availability.'));
  }, []);

  const coverage = useMemo(() => {
    if (!shifts) return null;
    const now = Date.now();
    const horizon = now + 7 * 24 * 3600 * 1000;
    let ms = 0;
    const states = new Set<string>();
    for (const s of shifts) {
      const a = Math.max(new Date(s.startTime).getTime(), now);
      const b = Math.min(new Date(s.endTime).getTime(), horizon);
      if (b > a) {
        ms += b - a;
        states.add(s.stateCode);
      }
    }
    return { hours: Math.round((ms / 3600000) * 10) / 10, states: [...states].sort() };
  }, [shifts]);

  async function declare(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/telemed/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stateCode: form.stateCode.trim().toUpperCase(),
          startTime: form.start ? new Date(form.start).toISOString() : '',
          endTime: form.end ? new Date(form.end).toISOString() : '',
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not declare that window.');
        return;
      }
      setForm({ stateCode: '', start: '', end: '' });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/telemed/availability/${id}`, { method: 'DELETE' });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not withdraw that window.');
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  const upcoming = (shifts ?? []).filter((s) => new Date(s.endTime).getTime() > Date.now());
  const past = (shifts ?? []).filter((s) => new Date(s.endTime).getTime() <= Date.now());

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-neutral-900">Availability</h1>
      <p className="mt-1 text-sm text-neutral-500">
        The windows you offer for telemedicine consults, per state. Routing
        prefers vets with an upcoming window but never requires one — these
        windows are how clients find you first.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {coverage ? (
        <div className="mt-6 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-700">
          <strong>Coverage, next 7 days:</strong> {coverage.hours} hours declared
          {coverage.states.length > 0 ? ` across ${coverage.states.join(', ')}` : ''}.
          {coverage.hours === 0
            ? ' With no windows declared, after-hours coverage from you is none — declare a window below to be covered.'
            : ''}
        </div>
      ) : null}

      <form onSubmit={declare} className="mt-6 space-y-3 rounded-lg border border-neutral-200 p-4">
        <h2 className="text-sm font-semibold text-neutral-900">Declare a window</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs text-neutral-500">
            State (two letters)
            <input
              className={inputCls}
              value={form.stateCode}
              onChange={(e) => setForm({ ...form, stateCode: e.target.value })}
              maxLength={2}
              placeholder="WI"
              required
            />
          </label>
          <label className="block text-xs text-neutral-500">
            Starts
            <input
              type="datetime-local"
              className={inputCls}
              value={form.start}
              onChange={(e) => setForm({ ...form, start: e.target.value })}
              required
            />
          </label>
          <label className="block text-xs text-neutral-500">
            Ends
            <input
              type="datetime-local"
              className={inputCls}
              value={form.end}
              onChange={(e) => setForm({ ...form, end: e.target.value })}
              required
            />
          </label>
        </div>
        <p className="text-xs text-neutral-400">
          Windows start in the future and run at most 24 hours.
        </p>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Working…' : 'Declare window'}
        </button>
      </form>

      <h2 className="mt-10 text-base font-semibold text-neutral-900">Upcoming windows</h2>
      {shifts === null ? (
        <p className="mt-3 text-sm text-neutral-500">Loading…</p>
      ) : upcoming.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500">
          No upcoming windows declared.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
          {upcoming.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-neutral-700">
                <span className="font-medium text-neutral-900">{s.stateCode}</span> · {fmtRange(s)}
                {s.isBooked ? ' · booked' : s.bookable ? ' · bookable' : ' · not bookable'}
              </span>
              {!s.isBooked ? (
                <button
                  onClick={() => withdraw(s.id)}
                  disabled={busy}
                  className="shrink-0 rounded-lg border border-neutral-300 px-2 py-1 text-xs text-neutral-600 disabled:opacity-50"
                >
                  Withdraw
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {past.length > 0 ? (
        <>
          <h2 className="mt-8 text-base font-semibold text-neutral-900">Past windows</h2>
          <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
            {past.slice(0, 20).map((s) => (
              <li key={s.id} className="px-4 py-3 text-neutral-500">
                <span className="font-medium text-neutral-700">{s.stateCode}</span> · {fmtRange(s)}
                {s.isBooked ? ' · was booked' : ''}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
