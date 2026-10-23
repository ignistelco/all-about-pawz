'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Mail, MessageSquare, Search, Send } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Communications — §7.11 as a scoped surface INSIDE the employee
// portal (Sunny, 2026-10-14). The correspondence person's page: the
// salon's customer conversations — the same record the customer reads
// in their portal (M1 ↔ M9: same record, two views) — from GET
// /api/employee/modules/communications, with one customer's full
// record and, at write level or above, a reply composer that sends a
// real email through the platform's own send path and lands on the
// customer's thread, exactly as the admin profile's send does. This
// is not the Support Desk: tickets and SLAs live behind the Support
// assignment. The API enforces the assignment; a person without it
// gets the plain not-part-of-your-role state.
// ============================================================================

interface ThreadRow {
  customerId: string;
  name: string | null;
  email: string | null;
  messageCount: number;
  lastAt: string | null;
  lastDirection: string | null;
  lastChannel: string | null;
  lastPreview: string;
  awaitingReply: boolean;
  openTicketRef: string | null;
}

interface ThreadMessage {
  id: string;
  from: 'customer' | 'salon';
  direction: string;
  channel: string;
  status: string;
  subject: string | null;
  text: string;
  at: string;
}

interface EmailHistoryRow {
  id: string;
  channel: string;
  direction: string;
  subject: string;
  preview: string;
  status: string;
  at: string | null;
}

interface CustomerRecord {
  customer: { id: string; name: string | null; email: string | null; phone: string | null };
  thread: ThreadMessage[];
  emailHistory: EmailHistoryRow[];
  accessLevel: string;
}

const fmtAt = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function EmployeeCommunicationsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [accessLevel, setAccessLevel] = useState<string>('read');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [record, setRecord] = useState<CustomerRecord | null>(null);
  const [recordLoading, setRecordLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sendChannel, setSendChannel] = useState<'email' | 'sms'>('email');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendDone, setSendDone] = useState<string | null>(null);

  const canWrite = accessLevel === 'write' || accessLevel === 'full';

  const loadInbox = useCallback(
    async (search: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId });
        if (search.trim()) qs.set('q', search.trim());
        const res = await fetch(`/api/employee/modules/communications?${qs.toString()}`, { cache: 'no-store' });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setThreads([]);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load communications');
        setThreads(Array.isArray(j.threads) ? j.threads : []);
        if (j.accessLevel) setAccessLevel(j.accessLevel);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load communications');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  const loadRecord = useCallback(
    async (customerId: string) => {
      if (!userId) return;
      setRecordLoading(true);
      setSendError(null);
      setSendDone(null);
      try {
        const res = await fetch(
          `/api/employee/modules/communications/${encodeURIComponent(customerId)}?user_id=${encodeURIComponent(userId)}`,
          { cache: 'no-store' },
        );
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setRecord(null);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load the conversation');
        setRecord(j as CustomerRecord);
        if (j.accessLevel) setAccessLevel(j.accessLevel);
      } catch (e) {
        setSendError(e instanceof Error ? e.message : 'Failed to load the conversation');
        setRecord(null);
      } finally {
        setRecordLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadInbox('');
  }, [loadInbox]);

  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => loadInbox(q), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const select = (customerId: string) => {
    setSelectedId(customerId);
    setDraft('');
    void loadRecord(customerId);
  };

  const send = async () => {
    if (!selectedId || !record || sending) return;
    const body = draft.trim();
    if (!body) {
      setSendError('Write a message first.');
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch(`/api/employee/modules/communications/${encodeURIComponent(selectedId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, channel: sendChannel, body }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not send the message');
      setDraft('');
      setSendDone(
        j.thread?.ticketRef
          ? `${sendChannel === 'sms' ? 'Text sent' : 'Sent'} — and on the customer's conversation (${j.thread.ticketRef}).`
          : 'Sent.',
      );
      await loadRecord(selectedId);
      await loadInbox(q);
    } catch (e) {
      setSendError(e instanceof Error ? e.message : 'Could not send the message');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Communications</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          The salon’s conversations with customers — the same threads customers read in their portal.
        </p>
      </div>

      <div className="relative max-w-md">
        <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search customers by name or email…"
          className={cn(inputCls, 'pl-9')}
        />
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading conversations…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <MessageSquare className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Communications isn’t part of your role. Management sets the areas in each person’s role —
            when Communications is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={() => loadInbox(q)}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : threads.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <MessageSquare className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            {q.trim() ? 'No conversations match this search.' : 'No customer conversations yet.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[380px_1fr] items-start">
          <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            <div className="divide-y divide-border">
              {threads.map((t) => (
                <button
                  key={t.customerId}
                  onClick={() => select(t.customerId)}
                  className={cn(
                    'w-full text-left px-4 py-3 cursor-pointer transition-colors',
                    selectedId === t.customerId ? 'bg-primary/5' : 'hover:bg-muted/40',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <p className="text-[13px] font-semibold text-foreground truncate flex-1">
                      {t.name || t.email || 'Customer'}
                    </p>
                    {t.awaitingReply && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-warning/10 text-warning border-warning/20 shrink-0">
                        Awaiting reply
                      </span>
                    )}
                    <span className="text-[11px] text-muted-foreground shrink-0">{fmtAt(t.lastAt)}</span>
                  </div>
                  <p className="text-[12px] text-muted-foreground truncate mt-0.5">
                    {t.lastDirection === 'inbound' ? '' : 'You: '}
                    {t.lastPreview || '(no message text)'}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {t.messageCount} message{t.messageCount === 1 ? '' : 's'}
                    {t.openTicketRef ? ` · conversation ${t.openTicketRef}` : ''}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            {!selectedId ? (
              <div className="p-10 text-center">
                <MessageSquare className="size-8 text-muted-foreground mx-auto mb-3" />
                <p className="text-[13px] text-muted-foreground">
                  Pick a conversation to read the full record.
                </p>
              </div>
            ) : recordLoading && !record ? (
              <div className="p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
                <Loader2 className="size-4 animate-spin" /> Loading the conversation…
              </div>
            ) : !record ? (
              <div className="p-10 text-center">
                <p className="text-[13px] text-muted-foreground">This conversation couldn’t be loaded.</p>
              </div>
            ) : (
              <div>
                <div className="px-4 py-3 border-b border-border">
                  <p className="text-[13px] font-semibold text-foreground">
                    {record.customer.name || record.customer.email || 'Customer'}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    {record.customer.email || 'No email on file'}
                    {record.customer.phone ? ` · ${record.customer.phone}` : ' · No phone on file'}
                  </p>
                </div>

                <div className="px-4 py-3 space-y-3 max-h-[520px] overflow-y-auto">
                  {record.thread.length === 0 ? (
                    <p className="text-[13px] text-muted-foreground text-center py-6">
                      No messages on this conversation yet.
                    </p>
                  ) : (
                    record.thread.map((m) => (
                      <div key={m.id} className={cn('flex', m.from === 'customer' ? 'justify-start' : 'justify-end')}>
                        <div
                          className={cn(
                            'max-w-[80%] rounded-xl px-3 py-2 border',
                            m.from === 'customer'
                              ? 'bg-muted/50 border-border'
                              : 'bg-primary/10 border-primary/20',
                          )}
                        >
                          <p className="text-[13px] text-foreground whitespace-pre-wrap">{m.text}</p>
                          <p className="text-[11px] text-muted-foreground mt-1">
                            {m.from === 'customer' ? 'Customer' : 'Salon'} · {m.channel} · {fmtAt(m.at)}
                            {m.status ? ` · ${m.status}` : ''}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {record.emailHistory.length > 0 && (
                  <div className="border-t border-border px-4 py-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                      <Mail className="size-3.5" /> Email history
                    </p>
                    <div className="divide-y divide-border mt-1">
                      {record.emailHistory.map((h) => (
                        <div key={h.id} className="py-2">
                          <div className="flex items-center gap-2">
                            <p className="text-[12px] font-medium text-foreground truncate flex-1">{h.subject}</p>
                            <span className="text-[11px] text-muted-foreground shrink-0">{fmtAt(h.at)}</span>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {h.channel} · {h.direction} · {h.status}
                            {h.preview ? ` — ${h.preview}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {canWrite ? (
                  <div className="border-t border-border px-4 py-3 space-y-2">
                    <div className="flex gap-1.5">
                      {(
                        [
                          { v: 'email', label: 'Email' },
                          { v: 'sms', label: 'Text message' },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.v}
                          onClick={() => setSendChannel(c.v)}
                          className={cn(
                            'px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer border',
                            sendChannel === c.v
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-card text-muted-foreground border-border',
                          )}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      rows={3}
                      placeholder={
                        sendChannel === 'sms'
                          ? 'Write a text to this customer — it is sent to their phone and added to their conversation.'
                          : 'Write a message to this customer — it is emailed to them and added to their conversation.'
                      }
                      className={inputCls}
                    />
                    {sendError && <p className="text-[12px] text-destructive">{sendError}</p>}
                    {sendDone && (
                      <p className="text-[12px] text-success flex items-center gap-1.5">
                        <Check className="size-3.5" /> {sendDone}
                      </p>
                    )}
                    <div className="flex justify-end">
                      <button
                        onClick={send}
                        disabled={sending || !draft.trim()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {sending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                        Send message
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="border-t border-border px-4 py-3">
                    <p className="text-[12px] text-muted-foreground">
                      You have read access to Communications — sending is part of the write level.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
