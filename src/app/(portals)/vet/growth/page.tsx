'use client';

import { useEffect, useState } from 'react';

// Telemedicine §22.1 — invite-your-pharmacy / invite-your-vet. A
// partner on the telemedicine roster (vet or pharmacy) creates a
// referral-code invite for the other kind of partner, sees their
// invites and their state (sent / accepted / revoked), and can revoke
// a still-sent invite. The data face is /api/telemed/invites over
// clinical.telemed_partner_invites; acceptance happens by code via
// /api/telemed/invites/accept (the invitee pastes the code once
// signed in — e.g. while completing the self-serve partner door).

type Invite = {
  id: string;
  inviterKind: string;
  inviteeKind: string;
  inviteeName: string | null;
  inviteeEmail: string | null;
  code: string;
  status: string;
  createdAt: string;
  acceptedAt: string | null;
};

const inputCls =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900';

export default function VetGrowthPage() {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [inviterKind, setInviterKind] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ inviteeName: '', inviteeEmail: '' });
  const [acceptCode, setAcceptCode] = useState('');

  async function load() {
    const res = await fetch('/api/telemed/invites');
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setError(body?.error ?? 'Could not load your invites.');
      setInvites([]);
      return;
    }
    setInviterKind(typeof body?.inviterKind === 'string' ? body.inviterKind : null);
    setInvites(Array.isArray(body?.invites) ? body.invites : []);
  }

  useEffect(() => {
    load().catch(() => setError('Could not load your invites.'));
  }, []);

  const inviteeKind = inviterKind === 'pharmacy' ? 'vet' : 'pharmacy';
  const inviteeLabel = inviteeKind === 'vet' ? 'veterinarian' : 'pharmacy';

  async function createInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/telemed/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inviteeKind,
          inviteeName: form.inviteeName || null,
          inviteeEmail: form.inviteeEmail || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not create the invite.');
        return;
      }
      setNotice(`Invite created — share code ${body.invite.code} with your ${inviteeLabel}.`);
      setForm({ inviteeName: '', inviteeEmail: '' });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/telemed/invites?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not revoke that invite.');
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function acceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/telemed/invites/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: acceptCode }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'That invite code was not accepted.');
        return;
      }
      setNotice('Invite accepted — the inviter can see it on their list.');
      setAcceptCode('');
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="text-xl font-semibold text-neutral-900">Invite a partner</h1>
      <p className="mt-2 text-sm leading-6 text-neutral-600">
        Telemedicine works best when your {inviteeLabel} is on the same
        roster. Create an invite code, share it, and when they sign in and
        enter it, the invite is stamped accepted here — no approval queue,
        the code is the introduction.
      </p>

      {error ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      <form onSubmit={createInvite} className="mt-6 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-700">
            {inviteeLabel === 'veterinarian' ? "Veterinarian / practice name" : 'Pharmacy name'} (optional)
          </span>
          <input
            className={inputCls}
            value={form.inviteeName}
            onChange={(e) => setForm({ ...form, inviteeName: e.target.value })}
            placeholder={inviteeLabel === 'veterinarian' ? 'Dr. Rivera / Rivera Animal Clinic' : 'Rivera Pharmacy'}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-700">Email (optional)</span>
          <input
            className={inputCls}
            type="email"
            value={form.inviteeEmail}
            onChange={(e) => setForm({ ...form, inviteeEmail: e.target.value })}
            placeholder="partner@example.com"
          />
        </label>
        <div>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
          >
            Create invite code
          </button>
        </div>
      </form>

      <h2 className="mt-10 text-sm font-semibold tracking-wide text-neutral-900">YOUR INVITES</h2>
      {invites === null ? (
        <p className="mt-3 text-sm text-neutral-500">Loading…</p>
      ) : invites.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500">
          No invites yet. Create your first code above — it stays here with
          its state, so you can see when your partner accepts.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-200 rounded-lg border border-neutral-200">
          {invites.map((inv) => (
            <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <div className="font-mono text-sm font-semibold text-neutral-900">{inv.code}</div>
                <div className="text-xs text-neutral-500">
                  To {inv.inviteeName || `a ${inv.inviteeKind}`}
                  {inv.inviteeEmail ? ` · ${inv.inviteeEmail}` : ''} · created{' '}
                  {new Date(inv.createdAt).toLocaleDateString()}
                  {inv.acceptedAt ? ` · accepted ${new Date(inv.acceptedAt).toLocaleDateString()}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-700">
                  {inv.status}
                </span>
                {inv.status === 'sent' ? (
                  <button
                    onClick={() => revoke(inv.id)}
                    disabled={busy}
                    className="text-xs font-medium text-red-700 underline underline-offset-2 disabled:opacity-50"
                  >
                    Revoke
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-10 text-sm font-semibold tracking-wide text-neutral-900">HAVE A CODE?</h2>
      <form onSubmit={acceptInvite} className="mt-3 flex gap-3">
        <input
          className={`${inputCls} max-w-xs font-mono uppercase`}
          value={acceptCode}
          onChange={(e) => setAcceptCode(e.target.value)}
          placeholder="INVITE CODE"
          maxLength={12}
        />
        <button
          type="submit"
          disabled={busy || acceptCode.trim().length !== 12}
          className="rounded-lg border border-neutral-900 px-4 py-2 text-sm font-medium text-neutral-900 disabled:opacity-50"
        >
          Accept invite
        </button>
      </form>
    </div>
  );
}
