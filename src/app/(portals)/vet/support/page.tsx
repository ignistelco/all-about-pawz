'use client';

import { useEffect, useState } from 'react';

// Telemedicine §13 — the telemedicine portal's door into the ONE
// platform support desk. Filing and follow-ups ride
// /api/telemed/support, which writes into the same support_tickets
// store the admin desk works (lib/telemedicine/support.ts). The seven
// topics are the §13 leaves themselves. Pharmacy party accounts use
// the same page — the API resolves the party from the session.

type Topic = { leaf: string; label: string; category: string };
type TicketMessage = {
  id?: string;
  body?: string;
  direction?: string;
  createdAt?: string;
};
type TicketEntry = {
  ticket: {
    id: string;
    ticketRef: string;
    subject: string;
    status: string;
    priority: string;
    category: string;
    createdAt: string;
    lastMessageAt: string | null;
  };
  messages: TicketMessage[];
};

const inputCls =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900';

export default function TelemedSupportPage() {
  const [topics, setTopics] = useState<Record<string, Topic>>({});
  const [tickets, setTickets] = useState<TicketEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ topic: '', subject: '', body: '', priority: 'normal' });
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch('/api/telemed/support');
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setError(body?.error ?? 'Could not load support.');
      return;
    }
    setTopics(body?.topics ?? {});
    setTickets(Array.isArray(body?.tickets) ? body.tickets : []);
    if (!form.topic && body?.topics) {
      const first = Object.keys(body.topics)[0];
      if (first) setForm((f) => ({ ...f, topic: first }));
    }
  }

  useEffect(() => {
    load().catch(() => setError('Could not load support.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function file(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setConfirmation(null);
    try {
      const res = await fetch('/api/telemed/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.ok === false) {
        setError(body?.error ?? 'Could not file the ticket.');
        return;
      }
      setConfirmation(
        body?.ticketRef
          ? `Ticket ${body.ticketRef} filed with the support desk.`
          : 'Ticket filed with the support desk.',
      );
      setForm((f) => ({ ...f, subject: '', body: '' }));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function reply(ticketId: string) {
    const text = (replies[ticketId] ?? '').trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/telemed/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId, body: text }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.ok === false) {
        setError(body?.error ?? 'Could not add your message.');
        return;
      }
      setReplies((r) => ({ ...r, [ticketId]: '' }));
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="text-2xl font-semibold text-neutral-900">Support</h1>
      <p className="mt-1 text-sm text-neutral-500">
        One desk for everything — connection trouble, prescription errors,
        credentialing, payouts. Your tickets and the desk&rsquo;s replies live
        here.
      </p>

      {error ? (
        <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}
      {confirmation ? (
        <div className="mt-6 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {confirmation}
        </div>
      ) : null}

      <form onSubmit={file} className="mt-8 space-y-3 rounded-lg border border-neutral-200 p-4">
        <h2 className="text-sm font-semibold text-neutral-900">File a ticket</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-neutral-500">
            Topic
            <select
              className={inputCls}
              value={form.topic}
              onChange={(e) => setForm({ ...form, topic: e.target.value })}
              required
            >
              {Object.entries(topics).map(([key, t]) => (
                <option key={key} value={key}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-neutral-500">
            Priority
            <select
              className={inputCls}
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
          <label className="block text-xs text-neutral-500 sm:col-span-2">
            Subject (optional)
            <input
              className={inputCls}
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
            />
          </label>
          <label className="block text-xs text-neutral-500 sm:col-span-2">
            What&rsquo;s happening?
            <textarea
              className={inputCls}
              rows={4}
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              required
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Filing…' : 'File ticket'}
        </button>
      </form>

      <h2 className="mt-10 text-base font-semibold text-neutral-900">Your tickets</h2>
      {tickets === null ? (
        <p className="mt-3 text-sm text-neutral-500">Loading…</p>
      ) : tickets.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-500">
          No tickets yet. Anything you file appears here with the desk&rsquo;s replies.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {tickets.map(({ ticket, messages }) => (
            <div key={ticket.id} className="rounded-lg border border-neutral-200 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-neutral-900">
                  {ticket.ticketRef} · {ticket.subject}
                </span>
                <span className="text-xs text-neutral-500">
                  {ticket.status} · {ticket.priority} · opened{' '}
                  {new Date(ticket.createdAt).toLocaleDateString()}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {(messages ?? []).map((m, i) => (
                  <div
                    key={m.id ?? i}
                    className={
                      m.direction === 'outbound'
                        ? 'rounded-lg bg-neutral-50 px-3 py-2 text-neutral-700'
                        : 'rounded-lg bg-orange-50 px-3 py-2 text-neutral-800'
                    }
                  >
                    <div className="text-xs text-neutral-400">
                      {m.direction === 'outbound' ? 'Support desk' : 'You'}
                      {m.createdAt ? ` · ${new Date(m.createdAt).toLocaleString()}` : ''}
                    </div>
                    <p className="whitespace-pre-wrap">{m.body ?? ''}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  className={inputCls}
                  placeholder="Add a message…"
                  value={replies[ticket.id] ?? ''}
                  onChange={(e) => setReplies({ ...replies, [ticket.id]: e.target.value })}
                />
                <button
                  onClick={() => reply(ticket.id)}
                  disabled={busy}
                  className="shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-xs font-medium text-neutral-700 disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
