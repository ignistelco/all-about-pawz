'use client';

import { useCallback, useEffect, useState } from 'react';
import { Megaphone, Send, Loader2, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';

// ============================================================================
// Admin · Notifications · Sellers (K3) — the seller broadcast composer.
//
// Store: public.seller_notifications (per-seller rows; tenant + seller_id).
// This page is the WRITER the seller notification list has been waiting
// on: sellers read their copies in the seller portal (Communication →
// Notifications). A broadcast goes to sellers of the admin's currently
// selected tenant only — all of them with a live relationship (closed
// sellers are excluded), or a named selection. Every send is written to
// the CRM audit log by the API.
// ============================================================================

type Seller = { id: string; name: string; email: string | null; status: string };
type Broadcast = {
  title: string | null;
  body: string | null;
  link: string | null;
  createdAt: string;
  recipients: number;
  readCount: number;
};

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

export default function AdminSellerNotificationsPage() {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [link, setLink] = useState('');
  const [audience, setAudience] = useState<'all' | 'selected'>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentNote, setSentNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/admin/notifications/seller-broadcast', { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load broadcast data');
      setSellers(Array.isArray(j.sellers) ? j.sellers : []);
      setBroadcasts(Array.isArray(j.broadcasts) ? j.broadcasts : []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Failed to load broadcast data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const recipientCount = audience === 'all' ? sellers.length : selected.size;

  const toggleSeller = (id: string) => {
    setConfirming(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const send = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setSending(true);
    setSendError(null);
    setSentNote(null);
    try {
      const res = await fetch('/api/admin/notifications/seller-broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          body: bodyText.trim() || undefined,
          link: link.trim() || undefined,
          audience,
          sellerIds: audience === 'selected' ? [...selected] : undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Send failed');
      setSentNote(`Broadcast sent to ${j.sent} seller${j.sent === 1 ? '' : 's'}.`);
      setTitle('');
      setBodyText('');
      setLink('');
      setSelected(new Set());
      setConfirming(false);
      await load();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : 'Send failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Megaphone className="size-6" /> Seller Broadcasts
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            K3 · Notifications — announcements to the selected tenant&apos;s sellers. Each seller gets
            their own copy in their seller-portal notifications. Closed sellers are not sent to.
          </p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="flex items-center gap-2 bg-card border border-border rounded-lg px-3 py-2 text-[13px] cursor-pointer hover:bg-muted/50 disabled:opacity-50"
        >
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {loadError ? (
        <div className="bg-card border border-border rounded-lg p-4 flex items-start gap-2 text-[13px] text-foreground">
          <AlertCircle className="size-4 mt-0.5 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : null}

      <div className="bg-card border border-border rounded-lg p-5 space-y-4">
        <h2 className="font-semibold text-foreground text-sm uppercase tracking-wide">Compose broadcast</h2>

        <div className="space-y-1">
          <label className="text-[13px] font-medium text-foreground" htmlFor="sb-title">Title</label>
          <input
            id="sb-title"
            value={title}
            onChange={(e) => { setTitle(e.target.value); setConfirming(false); }}
            maxLength={200}
            placeholder="e.g. Updated commission schedule"
            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm outline-none"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[13px] font-medium text-foreground" htmlFor="sb-body">Message</label>
          <textarea
            id="sb-body"
            value={bodyText}
            onChange={(e) => { setBodyText(e.target.value); setConfirming(false); }}
            maxLength={2000}
            rows={4}
            placeholder="What sellers need to know…"
            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm outline-none resize-y"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[13px] font-medium text-foreground" htmlFor="sb-link">Link (optional)</label>
          <input
            id="sb-link"
            value={link}
            onChange={(e) => { setLink(e.target.value); setConfirming(false); }}
            maxLength={500}
            placeholder="/seller/… — opens inside the seller portal"
            className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm outline-none"
          />
        </div>

        <div className="space-y-2">
          <span className="text-[13px] font-medium text-foreground">Audience</span>
          <div className="flex items-center border border-border rounded-lg overflow-hidden w-fit" role="tablist" aria-label="Audience">
            {(
              [
                ['all', `All sellers (${sellers.length})`],
                ['selected', 'Selected sellers'],
              ] as ['all' | 'selected', string][]
            ).map(([value, label]) => (
              <button
                key={value}
                role="tab"
                aria-selected={audience === value}
                onClick={() => { setAudience(value); setConfirming(false); }}
                className={`px-3 py-2 text-[13px] cursor-pointer ${
                  audience === value
                    ? 'bg-muted font-semibold text-foreground'
                    : 'bg-card text-muted-foreground hover:bg-muted/50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {audience === 'selected' ? (
            <div className="border border-border rounded-lg max-h-56 overflow-y-auto divide-y divide-border">
              {sellers.length === 0 ? (
                <p className="px-3 py-2 text-[13px] text-muted-foreground">No sellers in the selected tenant.</p>
              ) : (
                sellers.map((s) => (
                  <label key={s.id} className="flex items-center gap-3 px-3 py-2 text-[13px] cursor-pointer hover:bg-muted/50">
                    <input
                      type="checkbox"
                      checked={selected.has(s.id)}
                      onChange={() => toggleSeller(s.id)}
                      className="size-4"
                    />
                    <span className="font-medium text-foreground">{s.name}</span>
                    <span className="text-muted-foreground">{s.email || 'no email on file'}</span>
                    <span className="text-muted-foreground">· {s.status}</span>
                  </label>
                ))
              )}
            </div>
          ) : null}
        </div>

        {sendError ? (
          <div className="flex items-start gap-2 text-[13px] text-foreground">
            <AlertCircle className="size-4 mt-0.5 shrink-0" />
            <span>{sendError}</span>
          </div>
        ) : null}
        {sentNote ? (
          <div className="flex items-start gap-2 text-[13px] text-foreground">
            <CheckCircle2 className="size-4 mt-0.5 shrink-0" />
            <span>{sentNote}</span>
          </div>
        ) : null}

        <div className="flex items-center gap-3">
          <button
            onClick={send}
            disabled={sending || loading || !title.trim() || recipientCount === 0}
            className="flex items-center gap-2 bg-primary text-primary-foreground rounded-lg px-4 py-2 text-sm font-medium cursor-pointer disabled:opacity-50"
          >
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {confirming
              ? `Confirm — send to ${recipientCount} seller${recipientCount === 1 ? '' : 's'}`
              : 'Send broadcast'}
          </button>
          {confirming && !sending ? (
            <button
              onClick={() => setConfirming(false)}
              className="text-[13px] text-muted-foreground cursor-pointer hover:underline"
            >
              Cancel
            </button>
          ) : null}
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg p-5 space-y-3">
        <h2 className="font-semibold text-foreground text-sm uppercase tracking-wide">Recent broadcasts</h2>
        {loading ? (
          <p className="text-[13px] text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        ) : broadcasts.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            No broadcasts have been sent yet. Seller notification lists stay empty until the first
            broadcast is sent from here.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {broadcasts.map((b, i) => (
              <div key={`${b.createdAt}-${i}`} className="py-3 space-y-1">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-sm font-medium text-foreground">{b.title || '(untitled)'}</span>
                  <span className="text-[13px] text-muted-foreground">{when(b.createdAt)}</span>
                </div>
                {b.body ? <p className="text-[13px] text-muted-foreground">{b.body}</p> : null}
                <p className="text-[13px] text-muted-foreground">
                  Sent to {b.recipients} seller{b.recipients === 1 ? '' : 's'} · read by {b.readCount}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
