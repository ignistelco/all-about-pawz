'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// Telemedicine §7.2 — the insurance-partner register desk, over
// /api/admin/telemed/insurance-partners. Reference data only: real
// partners the platform works with on claims. The register ships
// empty and stays honest — a partner appears here only when an
// admin records it.

type Partner = {
  id: string;
  name: string;
  status: 'active' | 'inactive';
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  claimsPortalUrl: string | null;
  notes: string | null;
};

const inputCls =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900';

const emptyForm = {
  name: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  website: '',
  claimsPortalUrl: '',
  notes: '',
};

export default function AdminInsurancePartnersPage() {
  const [partners, setPartners] = useState<Partner[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch('/api/admin/telemed/insurance-partners');
    const body = await res.json().catch(() => null);
    if (res.status === 503 && body?.code === 'STORE_NOT_PROVISIONED') {
      setNotice(body.error);
      setPartners([]);
      return;
    }
    if (!res.ok) {
      setError(body?.error ?? 'Could not load the partner register.');
      return;
    }
    setPartners(Array.isArray(body?.partners) ? body.partners : []);
  }

  useEffect(() => {
    load().catch(() => setError('Could not load the partner register.'));
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(form)) payload[k] = v.trim() || null;
      payload.name = form.name.trim();
      const res = await fetch('/api/admin/telemed/insurance-partners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not add the partner.');
        return;
      }
      setForm(emptyForm);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(p: Partner) {
    setBusy(true);
    try {
      await fetch(`/api/admin/telemed/insurance-partners/${p.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: p.status === 'active' ? 'inactive' : 'active' }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/admin/telemed" className="text-sm text-orange-600 hover:underline">
        ← Telemedicine desk
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-gray-900">Insurance partners</h1>
      <p className="mt-1 text-sm text-gray-500">
        The insurers the platform works with on pet-insurance claims (§7.2).
        The care team sees the active partners on their claims surface.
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

      {partners === null ? (
        <p className="mt-6 text-sm text-gray-500">Loading…</p>
      ) : (
        <>
          {partners.length === 0 && !notice ? (
            <p className="mt-6 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
              No insurance partners recorded yet. Claims still record the
              insurer named on each claim; this register is where a partner&rsquo;s
              contacts and claims portal live once a relationship exists.
            </p>
          ) : (
            <ul className="mt-6 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
              {partners.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div>
                    <span className="font-medium text-gray-900">{p.name}</span>
                    <span className="text-gray-500">
                      {' '}
                      · {p.status}
                      {p.contactName ? ` · ${p.contactName}` : ''}
                      {p.contactEmail ? ` · ${p.contactEmail}` : ''}
                      {p.contactPhone ? ` · ${p.contactPhone}` : ''}
                    </span>
                    <div className="text-xs text-gray-400">
                      {[p.website, p.claimsPortalUrl].filter(Boolean).join(' · ')}
                    </div>
                    {p.notes ? <div className="text-gray-600">{p.notes}</div> : null}
                  </div>
                  <button
                    onClick={() => toggleStatus(p)}
                    disabled={busy}
                    className="shrink-0 rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 disabled:opacity-50"
                  >
                    {p.status === 'active' ? 'Deactivate' : 'Activate'}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {!notice ? (
            <form onSubmit={add} className="mt-8 space-y-3 rounded-lg border border-gray-200 p-4">
              <h2 className="text-sm font-semibold text-gray-900">Record a partner</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ['name', 'Partner name', true],
                    ['contactName', 'Contact name', false],
                    ['contactEmail', 'Contact email', false],
                    ['contactPhone', 'Contact phone', false],
                    ['website', 'Website', false],
                    ['claimsPortalUrl', 'Claims portal URL', false],
                  ] as const
                ).map(([key, label, required]) => (
                  <label key={key} className="block text-xs text-gray-500">
                    {label}
                    <input
                      className={inputCls}
                      value={form[key]}
                      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                      required={required}
                    />
                  </label>
                ))}
                <label className="block text-xs text-gray-500 sm:col-span-2">
                  Notes
                  <input
                    className={inputCls}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {busy ? 'Saving…' : 'Add partner'}
              </button>
            </form>
          ) : null}
        </>
      )}
    </div>
  );
}
