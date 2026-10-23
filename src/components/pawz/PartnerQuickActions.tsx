'use client';

import { useState } from 'react';
import { X, ShieldAlert, CheckCircle2, Ban, Eye, Flag, UserRound } from 'lucide-react';
import { SUPPRESSION_CATEGORIES } from '@/lib/sellers/listings-review';
import { INVESTIGATION_TYPES, INVESTIGATION_TYPE_LABELS } from '@/lib/trust-safety';

// ---------------------------------------------------------------------------
// PartnerQuickActions — the §2.4 directive's quick-action modal.
//
// One modal, four partner types (seller / 3rd-party groomer / pharmacy /
// vet). It owns NO stores and writes NOTHING itself: every action calls
// the admin API that already owns that write —
//   seller listing decisions → POST /api/admin/listings (the B1/B2 writer)
//   trust-center case        → POST /api/admin/trust-safety/investigations
//   groomer application      → POST /api/admin/partners/grooming/[id]
//   vet application          → POST /api/admin/telemed/credentialing/vet/[id]
//   pharmacy partner record  → administered at the telemed partner desk
//                              (/admin/telemed); the modal links there.
// ---------------------------------------------------------------------------

export type PartnerType = 'seller' | 'groomer' | 'pharmacy' | 'vet';

export type ListingSubject = {
  id: string;
  title: string;
  status: string;
  suppressionReason: string | null;
};

export type PartnerSubject = {
  partnerType: PartnerType;
  partnerId: string;
  partnerName: string;
  partnerStatus: string | null;
  listing?: ListingSubject | null;
};

const TYPE_LABEL: Record<PartnerType, string> = {
  seller: 'Seller',
  groomer: 'Grooming partner',
  pharmacy: 'Pharmacy partner',
  vet: 'Veterinary partner',
};

async function postJson(url: string, body: object): Promise<any> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  return j;
}

const btn =
  'inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40';
const dangerBtn =
  'inline-flex items-center gap-1.5 rounded-md border border-destructive/40 px-3 py-2 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:cursor-not-allowed disabled:opacity-40';
const input =
  'w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function PartnerQuickActions({
  subject,
  onClose,
  onChanged,
  onViewListings,
}: {
  subject: PartnerSubject;
  onClose: () => void;
  onChanged?: () => void;
  onViewListings?: (sellerId: string) => void;
}) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [reason, setReason] = useState('');
  const [category, setCategory] = useState<string>(SUPPRESSION_CATEGORIES[0]);
  const [invType, setInvType] = useState<string>(INVESTIGATION_TYPES[0]);
  const [priority, setPriority] = useState('medium');
  const [notes, setNotes] = useState('');

  const listing = subject.listing ?? null;
  const suppressed = Boolean(listing?.suppressionReason);
  const decidable = listing ? ['pending_review', 'draft'].includes(listing.status) : false;

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setErr('');
    setMsg('');
    try {
      const done = await fn();
      setMsg(done);
      onChanged?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Action failed.');
    } finally {
      setBusy('');
    }
  }

  const listingAction = (action: string) =>
    run(action, async () => {
      await postJson('/api/admin/listings', {
        action,
        listingId: listing!.id,
        ...(action === 'reject' ? { reason } : {}),
        ...(action === 'suppress' ? { category, reason } : {}),
      });
      return `Listing ${action === 'unsuppress' ? 'unsuppressed' : `${action}ed`}.`;
    });

  const openTrustCase = () =>
    run('trust', async () => {
      const j = await postJson('/api/admin/trust-safety/investigations', {
        seller_id: subject.partnerId,
        investigation_type: invType,
        priority,
        notes: notes || (listing ? `Opened from the commerce monitor on listing "${listing.title}".` : 'Opened from the commerce monitor.'),
      });
      return `Trust-center case opened (${j?.investigation?.investigation_type || invType}, status open).`;
    });

  const partnerAction = (url: string, action: string, extra: object = {}) =>
    run(action, async () => {
      const j = await postJson(url, { action, ...extra });
      return `Done — status is now ${j?.status || 'updated'}.`;
    });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Partner quick actions">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-start justify-between border-b border-border p-5">
          <div>
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-foreground">
              <UserRound className="size-5 text-muted-foreground" /> {subject.partnerName}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {TYPE_LABEL[subject.partnerType]}
              {subject.partnerStatus ? ` · status: ${subject.partnerStatus}` : ''}
              {listing ? ` · listing: ${listing.title} (${listing.status}${suppressed ? ', suppressed' : ''})` : ''}
            </p>
          </div>
          <button onClick={onClose} className="cursor-pointer rounded-md p-1 hover:bg-accent" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {msg && <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm">{msg}</p>}
          {err && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{err}</p>}

          {subject.partnerType === 'seller' && listing && (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Listing decisions</h3>
              <div className="flex flex-wrap gap-2">
                <button className={btn} disabled={!decidable || !!busy} onClick={() => listingAction('approve')}>
                  <CheckCircle2 className="size-3.5" /> Approve
                </button>
                <button className={dangerBtn} disabled={!!busy} onClick={() => listingAction('reject')}>
                  <Ban className="size-3.5" /> Reject
                </button>
                {!suppressed ? (
                  <button className={dangerBtn} disabled={!!busy} onClick={() => listingAction('suppress')}>
                    <Eye className="size-3.5" /> Suppress (suspend listing)
                  </button>
                ) : (
                  <button className={btn} disabled={!!busy} onClick={() => listingAction('unsuppress')}>
                    <Eye className="size-3.5" /> Lift suppression
                  </button>
                )}
              </div>
              <div className="mt-3 grid gap-2">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required to reject; the seller sees it)" className={input} />
                <label className="text-xs text-muted-foreground">
                  Suppression cause
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className={input}>
                    {SUPPRESSION_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </div>
            </section>
          )}

          {subject.partnerType === 'seller' && (
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <ShieldAlert className="size-3.5" /> Trust center
              </h3>
              <div className="grid gap-2">
                <label className="text-xs text-muted-foreground">
                  Investigation type
                  <select value={invType} onChange={(e) => setInvType(e.target.value)} className={input}>
                    {INVESTIGATION_TYPES.map((t) => (
                      <option key={t} value={t}>{INVESTIGATION_TYPE_LABELS[t]}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-muted-foreground">
                  Priority
                  <select value={priority} onChange={(e) => setPriority(e.target.value)} className={input}>
                    {['critical', 'high', 'medium', 'low'].map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </label>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Case notes (optional)" className={input} />
                <div>
                  <button className={btn} disabled={!!busy} onClick={openTrustCase}>
                    <Flag className="size-3.5" /> Flag to trust center (open case)
                  </button>
                </div>
              </div>
              {onViewListings && (
                <button
                  className="mt-3 text-xs font-semibold underline"
                  onClick={() => { onViewListings(subject.partnerId); onClose(); }}
                >
                  View all listings from this seller
                </button>
              )}
            </section>
          )}

          {subject.partnerType === 'groomer' && (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Application actions</h3>
              <div className="flex flex-wrap gap-2">
                <button className={btn} disabled={!!busy} onClick={() => partnerAction(`/api/admin/partners/grooming/${subject.partnerId}`, 'begin_review')}>
                  Begin review
                </button>
                <button className={btn} disabled={!!busy} onClick={() => partnerAction(`/api/admin/partners/grooming/${subject.partnerId}`, 'activate')}>
                  <CheckCircle2 className="size-3.5" /> Activate partner
                </button>
                <button className={dangerBtn} disabled={!!busy} onClick={() => partnerAction(`/api/admin/partners/grooming/${subject.partnerId}`, 'reject', { reason })}>
                  <Ban className="size-3.5" /> Reject
                </button>
              </div>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Rejection reason (optional)" className={`${input} mt-3`} />
            </section>
          )}

          {subject.partnerType === 'vet' && (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Credentialing actions</h3>
              <div className="flex flex-wrap gap-2">
                <button className={btn} disabled={!!busy} onClick={() => partnerAction(`/api/admin/telemed/credentialing/vet/${subject.partnerId}`, 'begin_review')}>
                  Begin review
                </button>
                <button className={btn} disabled={!!busy} onClick={() => partnerAction(`/api/admin/telemed/credentialing/vet/${subject.partnerId}`, 'begin_credentialing')}>
                  Begin credentialing
                </button>
                <button className={btn} disabled={!!busy} onClick={() => partnerAction(`/api/admin/telemed/credentialing/vet/${subject.partnerId}`, 'create_veterinarian')}>
                  <CheckCircle2 className="size-3.5" /> Create veterinarian record
                </button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Credentialing and roster creation run through the telemedicine credentialing writer; state errors (wrong stage, lead-only partner) are reported back here verbatim.
              </p>
            </section>
          )}

          {subject.partnerType === 'pharmacy' && (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Partner record</h3>
              <p className="text-sm text-muted-foreground">
                The pharmacy partner record (license, DEA, Vet-VIPPS, insurance, W-9 packet) is administered at the
                telemedicine partner desk — the single national pharmacy partner under the §1.7 ruling.
              </p>
              <a href="/admin/telemed" className={`${btn} mt-3`}>
                Open the pharmacy partner desk
              </a>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
