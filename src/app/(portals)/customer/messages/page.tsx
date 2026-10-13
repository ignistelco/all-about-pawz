'use client';

// Messages — SA-154 View Messages: the customer's two-way thread with
// the salon, backed by crm_messages via /api/customer/messages — the
// same store the salon's customer profile reads, so messages land in
// front of staff. Loading and send failures surface honestly.
import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ThreadMessage {
  id: string;
  from: 'salon' | 'customer';
  text: string;
  at: string | null;
  channel: string | null;
}

const fmtWhen = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';

export default function CustomerMessagesPage() {
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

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
    <div className="space-y-6">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Messages</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Your conversation with the salon — questions about a groom, a booking, or a product. We reply here.
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="max-h-[520px] overflow-y-auto p-4 space-y-3">
          {loading ? (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground py-8 justify-center">
              <Loader2 className="size-4 animate-spin" /> Loading your messages…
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
                No messages yet. Send the salon a note below and we’ll get back to you here.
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
        <div className="border-t border-border p-3">
          {sendError && <p className="text-[12px] text-destructive mb-2">{sendError}</p>}
          <div className="flex items-end gap-2">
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
              placeholder="Message the salon…"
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
    </div>
  );
}
