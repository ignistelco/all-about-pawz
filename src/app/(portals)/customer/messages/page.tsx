'use client';

// Messages — the customer's inbox (§6.8.1 / §6.14).
// Real conversations live here, each on its own live store:
//   · Your groomer — the salon conversation (crm_messages via
//     /api/customer/messages, the support-ticket thread). Salon staff
//     answer from the employee communications module, which reads and
//     writes the SAME records, so what you send here is what the salon
//     sees.
//   · Your vet — threads with the vets who have cared for your pets
//     (vet_message_threads / vet_messages via /api/customer/vet-messages
//     and the vet's /api/vet/messages inbox), decision sweep 2026-10-25
//     item 6: Messages is no longer sellers-only.
//   · Sellers — threads started from a shop's Contact Seller form or
//     a product page's question box (seller_message_threads /
//     seller_messages via /api/customer/seller-messages).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { MessagesSquare, Send, Store, Scissors, Stethoscope } from 'lucide-react';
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

interface SalonMsg { id: string; from: string; text: string; at: string }

interface VetThread {
  id: string;
  vet_id: string;
  subject: string | null;
  status: string;
  last_message_at: string | null;
  created_at: string;
  vet_name: string | null;
}
interface MyVet { id: string; name: string | null; photo_url: string | null }

const inputCls = 'h-9 flex-1 rounded-md border border-border bg-background px-3 text-[13px]';
const sendBtnCls =
  'inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-[12px] font-semibold text-primary-foreground disabled:opacity-40';

function Bubble({ mine, text, meta }: { mine: boolean; text: string; meta: string }) {
  return (
    <div
      className={cn(
        'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px]',
        mine ? 'ml-auto bg-primary text-primary-foreground' : 'bg-muted text-foreground',
      )}
    >
      <p className="whitespace-pre-wrap">{text}</p>
      <p className={cn('mt-1 text-[10px]', mine ? 'text-primary-foreground/70' : 'text-muted-foreground')}>{meta}</p>
    </div>
  );
}

export default function CustomerMessagesPage() {
  // --- seller threads (existing store) ---
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // --- groomer (salon) thread ---
  const [salonMsgs, setSalonMsgs] = useState<SalonMsg[]>([]);
  const [salonLoaded, setSalonLoaded] = useState(false);
  const [salonDraft, setSalonDraft] = useState('');
  const [salonBusy, setSalonBusy] = useState(false);
  const [salonError, setSalonError] = useState<string | null>(null);

  // --- vet threads ---
  const [vets, setVets] = useState<MyVet[]>([]);
  const [vetThreads, setVetThreads] = useState<VetThread[]>([]);
  const [vetLoaded, setVetLoaded] = useState(false);
  const [vetActiveId, setVetActiveId] = useState<string | null>(null);
  const [vetMessages, setVetMessages] = useState<Msg[]>([]);
  const [vetReply, setVetReply] = useState('');
  const [composeVetId, setComposeVetId] = useState<string | null>(null);
  const [composeText, setComposeText] = useState('');
  const [vetBusy, setVetBusy] = useState(false);
  const [vetError, setVetError] = useState<string | null>(null);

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

  const loadSalon = useCallback(async () => {
    try {
      const r = await fetch('/api/customer/messages', { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      setSalonMsgs(Array.isArray(d.messages) ? d.messages : []);
    } catch {
      setSalonMsgs([]);
    } finally {
      setSalonLoaded(true);
    }
  }, []);

  const loadVet = useCallback(async (thread?: string) => {
    try {
      const qs = thread ? `?thread=${encodeURIComponent(thread)}` : '';
      const r = await fetch(`/api/customer/vet-messages${qs}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      setVets(Array.isArray(d.vets) ? d.vets : []);
      setVetThreads(Array.isArray(d.threads) ? d.threads : []);
      if (thread) setVetMessages(Array.isArray(d.messages) ? d.messages : []);
    } catch {
      /* keep what we have */
    } finally {
      setVetLoaded(true);
    }
  }, []);

  useEffect(() => { void loadThreads(); }, [loadThreads]);
  useEffect(() => { void loadSalon(); }, [loadSalon]);
  useEffect(() => { void loadVet(); }, [loadVet]);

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

  const sendSalon = async () => {
    if (!salonDraft.trim()) return;
    setSalonBusy(true);
    setSalonError(null);
    try {
      const r = await fetch('/api/customer/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: salonDraft.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'That message could not be sent.');
      setSalonDraft('');
      await loadSalon();
    } catch (e: any) {
      setSalonError(e?.message || 'That message could not be sent.');
    } finally {
      setSalonBusy(false);
    }
  };

  const openVetThread = async (id: string) => {
    setVetActiveId(id);
    setComposeVetId(null);
    setVetError(null);
    setVetMessages([]);
    await loadVet(id);
  };

  const sendVetReply = async () => {
    if (!vetActiveId || !vetReply.trim()) return;
    setVetBusy(true);
    setVetError(null);
    try {
      const r = await fetch('/api/customer/vet-messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId: vetActiveId, body: vetReply.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'The reply could not be sent.');
      setVetReply('');
      if (d.message) setVetMessages((m) => [...m, d.message]);
      void loadVet(vetActiveId);
    } catch (e: any) {
      setVetError(e?.message || 'The reply could not be sent.');
    } finally {
      setVetBusy(false);
    }
  };

  const sendVetNew = async () => {
    if (!composeVetId || !composeText.trim()) return;
    setVetBusy(true);
    setVetError(null);
    try {
      const r = await fetch('/api/customer/vet-messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vetId: composeVetId, body: composeText.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'The message could not be sent.');
      setComposeText('');
      setComposeVetId(null);
      if (d.threadId) {
        setVetActiveId(d.threadId);
        await loadVet(d.threadId);
      } else {
        await loadVet();
      }
    } catch (e: any) {
      setVetError(e?.message || 'The message could not be sent.');
    } finally {
      setVetBusy(false);
    }
  };

  const active = threads.find((t) => t.id === activeId) || null;
  const vetActive = vetThreads.find((t) => t.id === vetActiveId) || null;
  const composeVet = vets.find((v) => v.id === composeVetId) || null;

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <MessagesSquare className="size-5" /> Messages
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Your conversations with your groomer, your vet, and the shops you buy from.
        </p>
      </div>

      {/* ---- Your groomer — the salon conversation ---- */}
      <section className="border border-border rounded-2xl bg-card p-4">
        <p className="text-[13px] font-semibold flex items-center gap-2">
          <Scissors className="size-4 text-primary" /> Your grooming team — All About Pawz
        </p>
        <p className="text-[12px] text-muted-foreground mt-0.5">
          Grooming, bookings, orders — the salon team answers here. For tickets and
          attachments, the same conversation continues on the{' '}
          <Link href="/customer/support" className="font-semibold text-primary">Support page</Link>.
        </p>
        <div className="mt-3 max-h-72 space-y-2.5 overflow-y-auto">
          {!salonLoaded ? (
            <p className="text-[12px] text-muted-foreground">Loading…</p>
          ) : salonMsgs.length === 0 ? (
            <p className="text-[12px] text-muted-foreground">
              No messages with the salon yet — say hello, or ask about your pet's next groom.
            </p>
          ) : (
            salonMsgs.map((m) => (
              <Bubble
                key={m.id}
                mine={m.from === 'customer'}
                text={m.text}
                meta={`${m.from === 'customer' ? 'You' : 'All About Pawz'} · ${new Date(m.at).toLocaleString()}`}
              />
            ))
          )}
        </div>
        {salonError && <p className="mt-2 text-[12px] font-medium text-destructive">{salonError}</p>}
        <div className="mt-3 flex gap-2">
          <input
            value={salonDraft}
            onChange={(e) => setSalonDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void sendSalon(); }}
            placeholder="Message your grooming team…"
            className={inputCls}
          />
          <button type="button" disabled={salonBusy || !salonDraft.trim()} onClick={() => void sendSalon()} className={sendBtnCls}>
            <Send className="size-3.5" /> Send
          </button>
        </div>
      </section>

      {/* ---- Your vet ---- */}
      <section className="border border-border rounded-2xl bg-card p-4">
        <p className="text-[13px] font-semibold flex items-center gap-2">
          <Stethoscope className="size-4 text-primary" /> Your vet
        </p>
        {!vetLoaded ? (
          <p className="mt-2 text-[12px] text-muted-foreground">Loading…</p>
        ) : vetThreads.length === 0 && vets.length === 0 ? (
          <div className="mt-2">
            <p className="text-[12px] text-muted-foreground">
              Once a vet has cared for your pet — a video consult, or an established
              care relationship — you can message them here between visits.
            </p>
            <Link
              href="/customer/health/telemedicine/book"
              className="mt-3 inline-flex h-9 items-center rounded-md bg-primary px-4 text-[12px] font-semibold text-primary-foreground"
            >
              Book a Vet Visit
            </Link>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {vets.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {vets.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => { setComposeVetId(v.id); setVetActiveId(null); setVetError(null); }}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-[12px] font-medium',
                      composeVetId === v.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40',
                    )}
                  >
                    Message {v.name || 'your vet'}
                  </button>
                ))}
              </div>
            )}

            {composeVet && (
              <div className="border border-border rounded-xl p-3">
                <p className="text-[12px] font-semibold">New message to {composeVet.name || 'your vet'}</p>
                <div className="mt-2 flex gap-2">
                  <input
                    value={composeText}
                    onChange={(e) => setComposeText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void sendVetNew(); }}
                    placeholder="Ask about your pet…"
                    className={inputCls}
                  />
                  <button type="button" disabled={vetBusy || !composeText.trim()} onClick={() => void sendVetNew()} className={sendBtnCls}>
                    <Send className="size-3.5" /> Send
                  </button>
                </div>
              </div>
            )}

            {vetThreads.map((t) => (
              <div key={t.id} className="border border-border rounded-xl">
                <button
                  type="button"
                  onClick={() => void openVetThread(t.id)}
                  className="w-full text-left p-3"
                >
                  <span className="text-[13px] font-semibold">{t.vet_name || 'Your vet'}</span>
                  <span className="block text-[12px] text-muted-foreground truncate">{t.subject || 'Conversation'}</span>
                  <span className="block text-[11px] text-muted-foreground mt-0.5">
                    {t.last_message_at ? new Date(t.last_message_at).toLocaleString() : new Date(t.created_at).toLocaleString()}
                  </span>
                </button>
                {vetActiveId === t.id && (
                  <div className="border-t border-border p-3">
                    <div className="max-h-72 space-y-2.5 overflow-y-auto">
                      {vetMessages.map((m) => (
                        <Bubble
                          key={m.id}
                          mine={m.sender_type === 'customer'}
                          text={m.body}
                          meta={`${m.sender_type === 'customer' ? 'You' : t.vet_name || 'Your vet'} · ${new Date(m.created_at).toLocaleString()}`}
                        />
                      ))}
                      {vetMessages.length === 0 && (
                        <p className="text-[12px] text-muted-foreground">No messages in this conversation yet.</p>
                      )}
                    </div>
                    {vetError && <p className="mt-2 text-[12px] font-medium text-destructive">{vetError}</p>}
                    <div className="mt-3 flex gap-2">
                      <input
                        value={vetReply}
                        onChange={(e) => setVetReply(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') void sendVetReply(); }}
                        placeholder="Write a reply…"
                        className={inputCls}
                      />
                      <button type="button" disabled={vetBusy || !vetReply.trim()} onClick={() => void sendVetReply()} className={sendBtnCls}>
                        <Send className="size-3.5" /> Send
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {vetError && !vetActive && <p className="text-[12px] font-medium text-destructive">{vetError}</p>}
            {vetActive === null && vetThreads.length > 0 && (
              <p className="text-[12px] text-muted-foreground">Pick a conversation to read it.</p>
            )}
          </div>
        )}
      </section>

      {/* ---- Sellers ---- */}
      <h2 className="text-[15px] font-bold flex items-center gap-2 pt-1">
        <Store className="size-4" /> Shops you've messaged
      </h2>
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
                    <Bubble
                      key={m.id}
                      mine={m.sender_type === 'customer'}
                      text={m.body}
                      meta={`${m.sender_type === 'customer' ? 'You' : active.seller_name || 'Seller'} · ${new Date(m.created_at).toLocaleString()}`}
                    />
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
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={busy || !reply.trim()}
                    onClick={() => void sendReply()}
                    className={sendBtnCls}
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
