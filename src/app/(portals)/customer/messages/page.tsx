'use client';

// Messages — the customer's inbox (§6.8.1 / §6.14).
// Two real conversations live here:
//   · The salon — the Support conversation (crm_messages) at
//     /customer/support, one click away.
//   · Sellers — threads started from a shop's Contact Seller form or
//     a product page's question box. They ride the seller inbox's own
//     store (seller_message_threads / seller_messages via
//     /api/customer/seller-messages), so what you send here is what
//     the seller's inbox shows, and their replies land here.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { MessagesSquare, LifeBuoy, Send, Store } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';
import { cn } from '@/lib/utils';

interface Thread {
  id: string;
  seller_id: string;
  subject: string | null;
  status: string;
  last_message_at: string | null;
  created_at: string;
  seller_name: string | null;
  seller_slug: string | null;
}
interface Msg { id: string; sender_type: string; body: string; created_at: string }

export default function CustomerMessagesPage() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadThreads = useCallback(async () => {
    try {
      const r = await fetch('/api/customer/seller-messages', { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      setThreads(Array.isArray(d.threads) ? d.threads : []);
    } catch {
      setThreads([]);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void loadThreads(); }, [loadThreads]);

  const openThread = async (id: string) => {
    setActiveId(id);
    setError(null);
    try {
      const r = await fetch(`/api/customer/seller-messages?thread=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      setMessages(Array.isArray(d.messages) ? d.messages : []);
    } catch {
      setMessages([]);
    }
  };

  const sendReply = async () => {
    if (!activeId || !reply.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/customer/seller-messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId: activeId, body: reply.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'The reply could not be sent.');
      setReply('');
      if (d.message) setMessages((m) => [...m, d.message]);
      void loadThreads();
    } catch (e: any) {
      setError(e?.message || 'The reply could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  const active = threads.find((t) => t.id === activeId) || null;

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <MessagesSquare className="size-5" /> Messages
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Your conversations with the salon and with the shops you buy from.
        </p>
      </div>

      <Link
        href="/customer/support"
        className="flex items-center justify-between gap-3 border border-border rounded-2xl bg-card p-4 hover:border-primary/40"
      >
        <span className="flex items-center gap-3">
          <LifeBuoy className="size-5 text-primary" />
          <span>
            <span className="block text-[13px] font-semibold">Talk to the salon — Support</span>
            <span className="block text-[12px] text-muted-foreground">
              Grooming, bookings, orders, anything about your account.
            </span>
          </span>
        </span>
        <span className="text-[12px] font-semibold text-primary">Open →</span>
      </Link>

      {!loaded ? (
        <p className="text-[13px] text-muted-foreground">Loading your messages…</p>
      ) : threads.length === 0 ? (
        <PortalEmptyState
          icon={Store}
          title="No seller conversations yet"
          description="When you message a shop — from its Contact Seller form or the question box on a product page — the conversation lives here, and the seller's replies come back to this inbox."
          cta={{ label: 'Browse the Shop', href: '/shop' }}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <div className="space-y-2">
            {threads.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void openThread(t.id)}
                className={cn(
                  'w-full text-left border rounded-2xl p-3.5 transition',
                  activeId === t.id ? 'border-primary bg-primary/5' : 'border-border bg-card hover:border-primary/40',
                )}
              >
                <p className="text-[13px] font-semibold">{t.seller_name || 'A shop'}</p>
                <p className="text-[12px] text-muted-foreground truncate">{t.subject || 'Conversation'}</p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {t.last_message_at ? new Date(t.last_message_at).toLocaleString() : new Date(t.created_at).toLocaleString()}
                </p>
              </button>
            ))}
          </div>

          <div className="border border-border rounded-2xl bg-card p-4 min-h-[300px] flex flex-col">
            {!active ? (
              <p className="text-[13px] text-muted-foreground m-auto">Pick a conversation to read it.</p>
            ) : (
              <>
                <p className="text-[13px] font-semibold">
                  {active.seller_name || 'A shop'}
                  <span className="ml-2 text-[12px] font-normal text-muted-foreground">{active.subject || ''}</span>
                </p>
                <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={cn(
                        'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px]',
                        m.sender_type === 'customer'
                          ? 'ml-auto bg-primary text-primary-foreground'
                          : 'bg-muted text-foreground',
                      )}
                    >
                      <p>{m.body}</p>
                      <p className={cn('mt-1 text-[10px]', m.sender_type === 'customer' ? 'text-primary-foreground/70' : 'text-muted-foreground')}>
                        {m.sender_type === 'customer' ? 'You' : active.seller_name || 'Seller'} · {new Date(m.created_at).toLocaleString()}
                      </p>
                    </div>
                  ))}
                  {messages.length === 0 && (
                    <p className="text-[12px] text-muted-foreground">No messages in this conversation yet.</p>
                  )}
                </div>
                {error && <p className="mt-2 text-[12px] font-medium text-destructive">{error}</p>}
                <div className="mt-3 flex gap-2">
                  <input
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void sendReply(); }}
                    placeholder="Write a reply…"
                    className="h-9 flex-1 rounded-md border border-border bg-background px-3 text-[13px]"
                  />
                  <button
                    type="button"
                    disabled={busy || !reply.trim()}
                    onClick={() => void sendReply()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-[12px] font-semibold text-primary-foreground disabled:opacity-40"
                  >
                    <Send className="size-3.5" /> Send
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
