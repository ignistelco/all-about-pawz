'use client';

import { useEffect, useState } from 'react';

// Telemedicine §14.2 + §14.4 — the vet's Listings & packages
// workbench. Service listings (the consult types offered, with
// durations) over /api/telemed/listings, and care packages &
// follow-up plans over /api/telemed/packages. Active entries present
// on the public storefront (§14.1); the consult fee itself is
// admin-set and is not edited here — these are the vet's own offers
// beside it.

type Listing = {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  isActive: boolean;
  sortOrder: number;
};

type CarePackage = {
  id: string;
  name: string;
  description: string | null;
  includes: string | null;
  priceCents: number;
  followUpCount: number;
  validityDays: number | null;
  isActive: boolean;
};

const inputCls =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900';

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export default function VetListingsPage() {
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [packages, setPackages] = useState<CarePackage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listingForm, setListingForm] = useState({ name: '', durationMinutes: '30', description: '' });
  const [packageForm, setPackageForm] = useState({
    name: '',
    price: '',
    followUpCount: '0',
    validityDays: '',
    includes: '',
    description: '',
  });

  async function loadListings() {
    const res = await fetch('/api/telemed/listings');
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setError(body?.error ?? 'Could not load your listings.');
      return;
    }
    setListings(Array.isArray(body?.listings) ? body.listings : []);
  }

  async function loadPackages() {
    const res = await fetch('/api/telemed/packages');
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setError(body?.error ?? 'Could not load your packages.');
      return;
    }
    setPackages(Array.isArray(body?.packages) ? body.packages : []);
  }

  useEffect(() => {
    loadListings().catch(() => setError('Could not load your listings.'));
    loadPackages().catch(() => setError('Could not load your packages.'));
  }, []);

  async function addListing(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/telemed/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: listingForm.name,
          durationMinutes: Number(listingForm.durationMinutes),
          description: listingForm.description || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not add that listing.');
        return;
      }
      setListingForm({ name: '', durationMinutes: '30', description: '' });
      await loadListings();
    } finally {
      setBusy(false);
    }
  }

  async function toggleListing(l: Listing) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/telemed/listings/${l.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !l.isActive }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) setError(body?.error ?? 'That listing could not be updated.');
      await loadListings();
    } finally {
      setBusy(false);
    }
  }

  async function removeListing(l: Listing) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/telemed/listings/${l.id}`, { method: 'DELETE' });
      const body = await res.json().catch(() => null);
      if (!res.ok) setError(body?.error ?? 'That listing could not be removed.');
      await loadListings();
    } finally {
      setBusy(false);
    }
  }

  async function addPackage(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const dollars = Number(packageForm.price);
      const res = await fetch('/api/telemed/packages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: packageForm.name,
          priceCents: Number.isFinite(dollars) ? Math.round(dollars * 100) : -1,
          followUpCount: Number(packageForm.followUpCount),
          validityDays: packageForm.validityDays === '' ? null : Number(packageForm.validityDays),
          includes: packageForm.includes || null,
          description: packageForm.description || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not add that package.');
        return;
      }
      setPackageForm({ name: '', price: '', followUpCount: '0', validityDays: '', includes: '', description: '' });
      await loadPackages();
    } finally {
      setBusy(false);
    }
  }

  async function togglePackage(p: CarePackage) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/telemed/packages/${p.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) setError(body?.error ?? 'That package could not be updated.');
      await loadPackages();
    } finally {
      setBusy(false);
    }
  }

  async function removePackage(p: CarePackage) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/telemed/packages/${p.id}`, { method: 'DELETE' });
      const body = await res.json().catch(() => null);
      if (!res.ok) setError(body?.error ?? 'That package could not be removed.');
      await loadPackages();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-neutral-900">Listings &amp; packages</h1>
      <p className="mt-1 text-sm text-neutral-500">
        The consult types you offer and the care packages you sell beside them.
        Active entries present on your public storefront. The consult fee itself
        is set by the platform — packages are your own offers on top of it.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      <h2 className="mt-10 text-base font-semibold text-neutral-900">Service listings — consult types &amp; durations</h2>
      <form onSubmit={addListing} className="mt-4 space-y-3 rounded-lg border border-neutral-200 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs text-neutral-500 sm:col-span-2">
            Consult type
            <input
              className={inputCls}
              value={listingForm.name}
              onChange={(e) => setListingForm({ ...listingForm, name: e.target.value })}
              placeholder="Video consult"
              required
            />
          </label>
          <label className="block text-xs text-neutral-500">
            Duration (minutes)
            <input
              type="number"
              min={5}
              max={480}
              step={5}
              className={inputCls}
              value={listingForm.durationMinutes}
              onChange={(e) => setListingForm({ ...listingForm, durationMinutes: e.target.value })}
              required
            />
          </label>
        </div>
        <label className="block text-xs text-neutral-500">
          Description (optional)
          <input
            className={inputCls}
            value={listingForm.description}
            onChange={(e) => setListingForm({ ...listingForm, description: e.target.value })}
            placeholder="What this consult covers"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Working…' : 'Add listing'}
        </button>
      </form>

      {listings === null ? (
        <p className="mt-3 text-sm text-neutral-500">Loading…</p>
      ) : listings.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500">
          No listings yet. Add the first consult type above.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
          {listings.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-neutral-700">
                <span className="font-medium text-neutral-900">{l.name}</span> · {l.durationMinutes} min
                {l.description ? ` · ${l.description}` : ''}
                {l.isActive ? '' : ' · paused'}
              </span>
              <span className="flex shrink-0 gap-2">
                <button
                  onClick={() => toggleListing(l)}
                  disabled={busy}
                  className="rounded-lg border border-neutral-300 px-2 py-1 text-xs text-neutral-600 disabled:opacity-50"
                >
                  {l.isActive ? 'Pause' : 'Activate'}
                </button>
                <button
                  onClick={() => removeListing(l)}
                  disabled={busy}
                  className="rounded-lg border border-neutral-300 px-2 py-1 text-xs text-neutral-600 disabled:opacity-50"
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-12 text-base font-semibold text-neutral-900">Packages &amp; follow-up plans</h2>
      <form onSubmit={addPackage} className="mt-4 space-y-3 rounded-lg border border-neutral-200 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-neutral-500">
            Package name
            <input
              className={inputCls}
              value={packageForm.name}
              onChange={(e) => setPackageForm({ ...packageForm, name: e.target.value })}
              placeholder="Recovery follow-up plan"
              required
            />
          </label>
          <label className="block text-xs text-neutral-500">
            Price (USD)
            <input
              type="number"
              min={0}
              step="0.01"
              className={inputCls}
              value={packageForm.price}
              onChange={(e) => setPackageForm({ ...packageForm, price: e.target.value })}
              placeholder="49.00"
              required
            />
          </label>
          <label className="block text-xs text-neutral-500">
            Follow-up consults included
            <input
              type="number"
              min={0}
              max={52}
              className={inputCls}
              value={packageForm.followUpCount}
              onChange={(e) => setPackageForm({ ...packageForm, followUpCount: e.target.value })}
            />
          </label>
          <label className="block text-xs text-neutral-500">
            Valid for (days, blank = no expiry)
            <input
              type="number"
              min={1}
              max={730}
              className={inputCls}
              value={packageForm.validityDays}
              onChange={(e) => setPackageForm({ ...packageForm, validityDays: e.target.value })}
            />
          </label>
        </div>
        <label className="block text-xs text-neutral-500">
          What&apos;s included (optional)
          <input
            className={inputCls}
            value={packageForm.includes}
            onChange={(e) => setPackageForm({ ...packageForm, includes: e.target.value })}
            placeholder="Two follow-up video consults and message check-ins"
          />
        </label>
        <label className="block text-xs text-neutral-500">
          Description (optional)
          <input
            className={inputCls}
            value={packageForm.description}
            onChange={(e) => setPackageForm({ ...packageForm, description: e.target.value })}
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Working…' : 'Add package'}
        </button>
      </form>

      {packages === null ? (
        <p className="mt-3 text-sm text-neutral-500">Loading…</p>
      ) : packages.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500">
          No packages yet. Add the first plan above.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
          {packages.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-neutral-700">
                <span className="font-medium text-neutral-900">{p.name}</span> · {money(p.priceCents)}
                {p.followUpCount > 0 ? ` · ${p.followUpCount} follow-up${p.followUpCount === 1 ? '' : 's'}` : ''}
                {p.validityDays ? ` · valid ${p.validityDays} days` : ''}
                {p.includes ? ` · ${p.includes}` : ''}
                {p.isActive ? '' : ' · paused'}
              </span>
              <span className="flex shrink-0 gap-2">
                <button
                  onClick={() => togglePackage(p)}
                  disabled={busy}
                  className="rounded-lg border border-neutral-300 px-2 py-1 text-xs text-neutral-600 disabled:opacity-50"
                >
                  {p.isActive ? 'Pause' : 'Activate'}
                </button>
                <button
                  onClick={() => removePackage(p)}
                  disabled={busy}
                  className="rounded-lg border border-neutral-300 px-2 py-1 text-xs text-neutral-600 disabled:opacity-50"
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
