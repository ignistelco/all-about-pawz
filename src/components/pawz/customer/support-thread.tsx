'use client';

// SupportThread — the customer's two-way support conversation with the
// shop, backed by crm_messages via /api/customer/messages — the SAME
// store the admin customer profile reads, so a message sent here lands
// in front of staff, and staff replies land here. This is an
// asynchronous inbox, not live chat: no presence, no typing state.
// (Extracted from the old /customer/messages page when Support became
// the conversation's one customer-facing home.)
import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, Loader2, Paperclip, Download } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ThreadMessage {
  id: string;
  from: 'salon' | 'customer';
  text: string;
  at: string | null;
  channel: string | null;
}

interface ThreadAttachment {
  id: string;
  filename: string | null;
  sizeBytes: number | null;
  scanStatus: string;
  createdAt: string;
}

const fmtBytes = (n: number | null) => {
  if (n === null || n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};

const fmtWhen = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';

export function SupportThread() {
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<ThreadAttachment[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/customer/messages', { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not load your messages');
      setMessages(Array.isArray(j.messages) ? j.messages : []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load your messages');
    } finally {
      setLoading(false);
    }
  }, []);

  // Attachments on this conversation — yours and the shop's public
  // files. Nothing here downloads until its security scan is clean;
  // a file still being scanned says so, plainly.
  const loadAttachments = useCallback(async () => {
    try {
      const res = await fetch('/api/customer/support/attachments', { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(j.attachments)) setAttachments(j.attachments);
    } catch { /* the thread itself still works without the file list */ }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    loadAttachments();
  }, [load, loadAttachments]);

  const attach = async (file: File) => {
    setAttaching(true);
    setAttachError(null);
    try {
      const fd = new FormData();
      fd.set('file', file);
      const res = await fetch('/api/customer/support/attachments', { method: 'POST', body: fd });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not attach the file');
      await loadAttachments();
    } catch (e) {
      setAttachError(e instanceof Error ? e.message : 'Could not attach the file');
    } finally {
      setAttaching(false);
    }
  };

  const download = async (a: ThreadAttachment) => {
    try {
      const res = await fetch(`/api/customer/support/attachments/${a.id}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Download failed');
      if (j.url) window.open(j.url, '_blank', 'noopener');
    } catch (e) {
      setAttachError(e instanceof Error ? e.message : 'Download failed');
    }
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch('/api/customer/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not send your message');
      setDraft('');
      if (j.message) setMessages((m) => [...m, j.message]);
      else await load();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : 'Could not send your message');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="max-h-[520px] overflow-y-auto p-4 space-y-3">
        {loading ? (
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground py-8 justify-center">
            <Loader2 className="size-4 animate-spin" /> Loading your conversation…
          </p>
        ) : loadError ? (
          <div className="py-8 text-center">
            <p className="text-[13px] text-destructive">{loadError}</p>
            <button onClick={load} className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer">
              Retry
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-10 text-center">
            <MessageSquare className="size-8 text-muted-foreground mx-auto mb-3" />
            <p className="text-[13px] text-muted-foreground">
              No messages yet. Write to us below — about a groom, a booking, an order, anything — and the shop team will reply right here.
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={cn('flex', m.from === 'customer' ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[80%] rounded-2xl px-4 py-2.5',
                  m.from === 'customer'
                    ? 'bg-primary text-primary-foreground rounded-br-md'
                    : 'bg-muted text-foreground rounded-bl-md',
                )}
              >
                <p className="text-[13px] whitespace-pre-wrap">{m.text}</p>
                <p className={cn('text-[10px] mt-1', m.from === 'customer' ? 'text-primary-foreground/70' : 'text-muted-foreground')}>
                  {m.from === 'customer' ? 'You' : 'All About Pawz'} · {fmtWhen(m.at)}
                </p>
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
      {attachments.length > 0 && (
        <div className="border-t border-border px-3 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Files on this conversation</p>
          <ul className="space-y-1.5">
            {attachments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                <Paperclip className="size-3.5 text-muted-foreground" />
                <span className="font-medium text-foreground">{a.filename || 'Untitled file'}</span>
                {a.sizeBytes !== null && <span className="text-muted-foreground">{fmtBytes(a.sizeBytes)}</span>}
                {a.scanStatus === 'clean' ? (
                  <button onClick={() => download(a)} className="ml-auto inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer">
                    <Download className="size-3.5" /> Download
                  </button>
                ) : a.scanStatus === 'pending' ? (
                  <span className="ml-auto text-[12px] text-muted-foreground">Awaiting scan — downloads open once the file is checked</span>
                ) : (
                  <span className="ml-auto text-[12px] text-destructive">Unavailable — this file did not pass its security scan</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="border-t border-border p-3">
        {sendError && <p className="text-[12px] text-destructive mb-2">{sendError}</p>}
        {attachError && <p className="text-[12px] text-destructive mb-2">{attachError}</p>}
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) attach(f);
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={attaching}
            title="Attach a file (10 MB max) — a photo of the issue, a receipt, an invoice…"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background text-[13px] font-medium text-foreground hover:bg-muted disabled:opacity-60 cursor-pointer"
          >
            {attaching ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />} Attach
          </button>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={2}
            maxLength={4000}
            placeholder="Write to the shop team…"
            className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary resize-none"
          />
          <button
            onClick={send}
            disabled={sending || !draft.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-[13px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
          >
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send
          </button>
        </div>
      </div>
    </div>
  );
}
