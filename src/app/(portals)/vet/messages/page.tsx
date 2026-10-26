'use client';

import { useCallback, useEffect, useState } from 'react';

// Client Messages — the vet's face of customer <-> vet messaging
// (decision sweep 2026-10-25, item 6). Clients write from their
// customer-portal Messages page; both sides ride the same store
// (public.vet_message_threads / public.vet_messages) through
// /api/vet/messages here and /api/customer/vet-messages there.
// The API scopes every read and write in SQL to threads where the
// signed-in veterinarian is the vet.

type Thread = {
  id: string;
  customer_id: string;
  subject: string | null;
  status: string;
  last_message_at: string | null;
  customer_name: string;
  customer_email: string;
};
type Msg = { id: string; sender_type: string; body: string; created_at: string };

const inputCls =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900';

export default function VetMessagesPage() {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async (thread?: string) => {
    const qs = thread ? `?thread=${encodeURIComponent(thread)}` : '';
    const res = await fetch(`/api/vet/messages${qs}`, { cache: 'no-store' });
    if (!res.ok) {
      setError('Messages could not be loaded.');
      setThreads([]);
      return;
    }
    const data = await res.json();
    setThreads(Array.isArray(data.threads) ? data.threads : []);
    if (thread) setMessages(Array.isArray(data.messages) ? data.messages : []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function open(id: string) {
    setOpenId(id);
    setMessages([]);
    await load(id);
  }

  async function send() {
    const text = draft.trim();
    if (!text || !openId || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/vet/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId: openId, body: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'That reply did not send.');
        return;
      }
      setDraft('');
      if (data.message) setMessages((prev) => [...prev, data.message]);
      await load(openId);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <h1 className="text-xl font-semibold text-neutral-900">Client Messages</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Conversations with your clients between consults. Clients can write to
        you once you have cared for their pets — a consult or an active VCPR.
      </p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="mt-5 space-y-3">
        {threads === null && <p className="text-sm text-neutral-500">Loading…</p>}
        {threads !== null && threads.length === 0 && (
          <div className="rounded-xl border border-neutral-200 bg-white p-5 text-sm text-neutral-600">
            No client conversations yet. When a client writes from their
            Messages page, the thread appears here.
          </div>
        )}
        {(threads ?? []).map((t) => {
          const isOpen = openId === t.id;
          return (
            <div key={t.id} className="rounded-xl border border-neutral-200 bg-white">
              <button
                type="button"
                onClick={() => (isOpen ? setOpenId(null) : void open(t.id))}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-neutral-900">
                    {t.customer_name || t.customer_email || 'Client'}
                  </span>
                  <span className="block truncate text-xs text-neutral-500">
                    {t.subject || 'Conversation'}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-neutral-400">
                  {t.last_message_at ? new Date(t.last_message_at).toLocaleDateString() : ''}
                </span>
              </button>
              {isOpen && (
                <div className="border-t border-neutral-100 px-4 py-3">
                  <div className="max-h-80 space-y-2 overflow-y-auto">
                    {messages.map((m) => (
                      <div
                        key={m.id}
                        className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                          m.sender_type === 'vet'
                            ? 'ml-auto bg-teal-700 text-white'
                            : 'bg-neutral-100 text-neutral-900'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{m.body}</p>
                        <p className={`mt-1 text-[11px] ${m.sender_type === 'vet' ? 'text-teal-100' : 'text-neutral-400'}`}>
                          {m.sender_type === 'vet' ? 'You' : t.customer_name || 'Client'} ·{' '}
                          {new Date(m.created_at).toLocaleString()}
                        </p>
                      </div>
                    ))}
                    {messages.length === 0 && (
                      <p className="text-sm text-neutral-500">No messages in this thread yet.</p>
                    )}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <input
                      className={inputCls}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void send();
                      }}
                      placeholder="Reply to your client…"
                    />
                    <button
                      type="button"
                      onClick={() => void send()}
                      disabled={sending || !draft.trim()}
                      className="shrink-0 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                    >
                      Send
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
