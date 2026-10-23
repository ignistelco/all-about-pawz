'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Pill,
  ArrowLeftRight,
  RefreshCw,
  Scale,
  Truck,
  Stethoscope,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// My Prescriptions — §19.2 + §19.5 + refill (reorder).
// The customer's prescriptions, read from the designed prescriptions store
// through THEIR consult sessions only. Every Rx carries its real
// prescriber — the vet of the consult it was written under — shown as the
// "suggested by your vet" attribution (§19.2's label, grounded in the
// session → vet link; there is no recommendation engine behind it).
//
// Pharmacy comparison (§19.2) reads the partners' own published
// price/ETA quotes from clinical.pharmacy_price_quotes (the B7.5
// store + feed, /api/customer/health/pharmacy-quotes) — a pharmacy
// with no quote shows no price, and the panel says so plainly rather
// than estimating one.
//
// Transfer (§19.5) and refill requests are recorded on the prescription's
// own pharmacy routing fields by the API — visible here as its status.
// ============================================================================

interface Rx {
  id: string;
  sessionId: string;
  medicationName: string;
  strength: string | null;
  quantity: number;
  refillsAllowed: number;
  daysSupply: number;
  sigInstructions: string;
  isControlledSubstance: boolean;
  status: string;
  pharmacyPartner: string | null;
  pharmacyStatus: string | null;
  pharmacyOrderId: string | null;
  trackingNumber: string | null;
  prescribedUnderState: string;
  createdAt: string;
  vetName: string | null;
  petName: string | null;
}

interface Partner {
  id: string;
  pharmacyName: string | null;
  licenseState: string | null;
  status: string;
}

interface Quote {
  id: string;
  partnerId: string;
  partnerName: string | null;
  licenseState: string | null;
  price: number;
  etaDays: number | null;
  etaText: string | null;
  quantity: number | null;
  quotedAt: string;
}

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const statusTone = (s: string) =>
  s === 'fulfilled'
    ? 'bg-success/10 text-success border-success/20'
    : s === 'cancelled' || s === 'expired'
      ? 'bg-destructive/10 text-destructive border-destructive/20'
      : 'bg-muted text-muted-foreground border-border';

const routingLabel = (rx: Rx) => {
  if (rx.pharmacyStatus === 'transfer_requested') return 'Transfer requested';
  if (rx.pharmacyStatus === 'refill_requested') return 'Refill requested';
  return rx.pharmacyStatus;
};

export default function MyPrescriptionsPage() {
  const [prescriptions, setPrescriptions] = useState<Rx[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [compareOpen, setCompareOpen] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Record<string, string>>({});
  const [error, setError] = useState<Record<string, string>>({});
  const [quotes, setQuotes] = useState<Record<string, Quote[]>>({});
  const [quotesLoading, setQuotesLoading] = useState<string | null>(null);
  const [payingRx, setPayingRx] = useState<string | null>(null);

  // §19.3 — pay a prescription fill through the one (shop) checkout
  // as a unified line at the partner's published quote price.
  async function payRx(rx: Rx, q: Quote) {
    setPayingRx(rx.id);
    setError((e) => ({ ...e, [rx.id]: '' }));
    try {
      const res = await fetch('/api/shop/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [],
          deliveryMethod: 'ship',
          address: '',
          unifiedLines: [{ kind: 'prescription', id: rx.id, pharmacyProfileId: q.partnerId }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || 'Checkout could not start.');
      window.location.href = data.url;
    } catch (e: any) {
      setError((er) => ({ ...er, [rx.id]: e?.message || 'Checkout could not start.' }));
      setPayingRx(null);
    }
  }

  // §19.2 (B7.5): opening a comparison loads the live quotes partner
  // pharmacies have published for this medication from the quote
  // store — price and ETA are the partners' own published facts.
  useEffect(() => {
    if (!compareOpen) return;
    const rx = prescriptions.find((r) => r.id === compareOpen);
    if (!rx || quotes[rx.id]) return;
    setQuotesLoading(rx.id);
    const qs = new URLSearchParams({ medication: rx.medicationName });
    if (rx.strength) qs.set('strength', rx.strength);
    fetch(`/api/customer/health/pharmacy-quotes?${qs.toString()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { quotes: [] }))
      .then((d) => setQuotes((q) => ({ ...q, [rx.id]: Array.isArray(d.quotes) ? d.quotes : [] })))
      .catch(() => setQuotes((q) => ({ ...q, [rx.id]: [] })))
      .finally(() => setQuotesLoading(null));
  }, [compareOpen, prescriptions, quotes]);

  const load = useCallback(() => {
    fetch('/api/customer/telemedicine/prescriptions', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { prescriptions: [], pharmacyPartners: [] }))
      .then((d) => {
        setPrescriptions(Array.isArray(d.prescriptions) ? d.prescriptions : []);
        setPartners(Array.isArray(d.pharmacyPartners) ? d.pharmacyPartners : []);
      })
      .catch(() => setPrescriptions([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function post(id: string, path: string, body?: unknown, okMsg?: string) {
    setBusy(id);
    setError((e) => ({ ...e, [id]: '' }));
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError((e) => ({ ...e, [id]: data.error || 'That couldn’t be done.' }));
        return;
      }
      if (okMsg) setNotice((n) => ({ ...n, [id]: okMsg }));
      load();
    } catch {
      setError((e) => ({ ...e, [id]: 'That couldn’t be done.' }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Pill className="size-5" /> My Prescriptions
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Prescriptions written in your telemedicine consults — compare pharmacies, request a
          transfer, or request a refill.
        </p>
      </div>

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading your prescriptions…</p>
      ) : prescriptions.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
          <Pill className="size-8 mx-auto text-muted-foreground/50" />
          <p className="text-[14px] font-medium mt-3">No prescriptions yet</p>
          <p className="text-[13px] text-muted-foreground mt-1 max-w-md mx-auto">
            When a vet writes a prescription in one of your telemedicine consults, it appears
            here with its pharmacy options.
          </p>
          <Link
            href="/customer/health/telemedicine"
            className="inline-flex h-10 items-center rounded-md bg-primary px-5 text-[13px] font-semibold text-primary-foreground mt-4"
          >
            Go to Telemedicine
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {prescriptions.map((rx) => (
            <div key={rx.id} className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
              <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold">
                    {rx.medicationName}
                    {rx.strength ? ` ${rx.strength}` : ''}
                  </p>
                  <p className="text-[12px] text-muted-foreground mt-0.5">
                    For {rx.petName || 'your pet'} · Qty {rx.quantity} · {rx.daysSupply}-day
                    supply · Refills allowed: {rx.refillsAllowed} · Written {fmtDate(rx.createdAt)}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    Directions: {rx.sigInstructions}
                  </p>
                  {rx.vetName && (
                    <p className="mt-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-primary/10 text-primary border-primary/20 uppercase">
                        <Stethoscope className="size-3" /> Suggested by your vet — Dr. {rx.vetName}
                      </span>
                    </p>
                  )}
                  {rx.isControlledSubstance && (
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Controlled substance — pharmacy rules in {rx.prescribedUnderState} apply.
                    </p>
                  )}
                </div>
                <span
                  className={cn(
                    'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase shrink-0',
                    statusTone(rx.status),
                  )}
                >
                  {rx.status}
                </span>
              </div>

              {/* Pharmacy routing facts — real fields only */}
              {(rx.pharmacyPartner || rx.pharmacyStatus || rx.trackingNumber) && (
                <div className="px-5 py-3 bg-muted/20 border-t border-border text-[12px] text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
                  {rx.pharmacyPartner && (
                    <span>
                      Pharmacy: <span className="font-medium text-foreground">{rx.pharmacyPartner}</span>
                    </span>
                  )}
                  {routingLabel(rx) && (
                    <span>
                      Status: <span className="font-medium text-foreground">{routingLabel(rx)}</span>
                    </span>
                  )}
                  {rx.pharmacyOrderId && <span>Pharmacy order: {rx.pharmacyOrderId}</span>}
                  {rx.trackingNumber && (
                    <span className="inline-flex items-center gap-1">
                      <Truck className="size-3.5" /> Tracking: {rx.trackingNumber}
                    </span>
                  )}
                </div>
              )}

              {/* Actions */}
              <div className="px-5 py-3.5 border-t border-border space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCompareOpen(compareOpen === rx.id ? null : rx.id)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3.5 text-[12px] font-medium hover:border-primary/40"
                  >
                    <Scale className="size-3.5" /> Compare pharmacies
                  </button>
                  {rx.refillsAllowed > 0 && rx.status !== 'cancelled' && rx.status !== 'expired' && (
                    <button
                      type="button"
                      disabled={busy === rx.id}
                      onClick={() =>
                        post(
                          rx.id,
                          `/api/customer/telemedicine/prescriptions/${rx.id}/refill`,
                          undefined,
                          'Refill requested — the pharmacy has it from here.',
                        )
                      }
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3.5 text-[12px] font-medium hover:border-primary/40 disabled:opacity-50"
                    >
                      <RefreshCw className="size-3.5" /> Request refill
                    </button>
                  )}
                </div>

                {compareOpen === rx.id && (
                  <div className="border border-border rounded-lg p-4 space-y-3">
                    <p className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Pharmacies for this prescription
                    </p>
                    {/* §19.2 price/ETA: the partners' published quotes
                        from clinical.pharmacy_price_quotes. */}
                    {quotesLoading === rx.id ? (
                      <p className="text-[13px] text-muted-foreground">Loading published prices…</p>
                    ) : (quotes[rx.id] || []).length === 0 ? (
                      <p className="text-[13px] text-muted-foreground">
                        No pharmacy has published a price for {rx.medicationName}
                        {rx.strength ? ` ${rx.strength}` : ''} yet. Quotes appear here as
                        partner pharmacies publish them — nothing is estimated in the meantime.
                      </p>
                    ) : (
                      <div className="overflow-hidden rounded-lg border border-border">
                        <table className="w-full text-left text-[13px]">
                          <thead>
                            <tr className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                              <th className="px-3 py-2 font-semibold">Pharmacy</th>
                              <th className="px-3 py-2 font-semibold">Price</th>
                              <th className="px-3 py-2 font-semibold">Delivery</th>
                              <th className="px-3 py-2 font-semibold">Quoted</th>
                              <th className="px-3 py-2 font-semibold"><span className="sr-only">Pay</span></th>
                            </tr>
                          </thead>
                          <tbody>
                            {(quotes[rx.id] || []).map((q) => (
                              <tr key={q.id} className="border-b border-border last:border-0">
                                <td className="px-3 py-2 font-medium">
                                  {q.partnerName || 'Pharmacy partner'}
                                  {q.licenseState ? (
                                    <span className="block text-[11px] font-normal text-muted-foreground">
                                      Licensed in {q.licenseState}
                                    </span>
                                  ) : null}
                                </td>
                                <td className="px-3 py-2">
                                  ${q.price.toFixed(2)}
                                  {q.quantity ? (
                                    <span className="text-muted-foreground"> · qty {q.quantity}</span>
                                  ) : null}
                                </td>
                                <td className="px-3 py-2">
                                  {q.etaText || (q.etaDays != null ? `${q.etaDays} day${q.etaDays === 1 ? '' : 's'}` : '—')}
                                </td>
                                <td className="px-3 py-2 text-muted-foreground">
                                  {new Date(q.quotedAt).toLocaleDateString()}
                                </td>
                                <td className="px-3 py-2">
                                  {/* §19.3 — pay this quote through the
                                      one checkout as a unified Rx line;
                                      payment routes the Rx to this
                                      pharmacy (webhook settlement). */}
                                  <button
                                    type="button"
                                    disabled={payingRx === rx.id}
                                    onClick={() => void payRx(rx, q)}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground disabled:opacity-50"
                                  >
                                    <Truck className="size-3.5" />
                                    {payingRx === rx.id ? 'Opening…' : 'Pay & send Rx'}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {partners.length === 0 ? (
                      <p className="text-[13px] text-muted-foreground">
                        No pharmacy partner has joined the platform yet. You can still name any
                        pharmacy below and request the transfer — the request is recorded on
                        this prescription either way.
                      </p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {partners.map((p) => (
                          <div key={p.id} className="border border-border rounded-lg p-3">
                            <p className="text-[13px] font-medium">
                              {p.pharmacyName || 'Pharmacy partner'}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {p.licenseState ? `Licensed in ${p.licenseState} · ` : ''}
                              {p.status}
                            </p>
                            <button
                              type="button"
                              disabled={busy === rx.id || !p.pharmacyName}
                              onClick={() =>
                                post(
                                  rx.id,
                                  `/api/customer/telemedicine/prescriptions/${rx.id}/transfer`,
                                  { targetPharmacy: p.pharmacyName },
                                  `Transfer to ${p.pharmacyName} requested.`,
                                )
                              }
                              className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[12px] font-semibold text-primary-foreground disabled:opacity-50"
                            >
                              <ArrowLeftRight className="size-3.5" /> Send here
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-[12px] text-muted-foreground">
                      Prices above are published by the pharmacies themselves and shown newest
                      per pharmacy; a pharmacy with no row has not quoted this medication. The
                      transfer request is recorded on this prescription either way.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        value={transferTarget[rx.id] || ''}
                        onChange={(e) =>
                          setTransferTarget((t) => ({ ...t, [rx.id]: e.target.value }))
                        }
                        placeholder="Or name any pharmacy…"
                        className="h-9 flex-1 min-w-[220px] rounded-md border border-border bg-background px-3 text-[13px]"
                      />
                      <button
                        type="button"
                        disabled={busy === rx.id}
                        onClick={() =>
                          post(
                            rx.id,
                            `/api/customer/telemedicine/prescriptions/${rx.id}/transfer`,
                            { targetPharmacy: transferTarget[rx.id] || '' },
                            'Transfer requested — recorded on this prescription.',
                          )
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3.5 text-[12px] font-medium hover:border-primary/40 disabled:opacity-50"
                      >
                        <ArrowLeftRight className="size-3.5" /> Request transfer
                      </button>
                    </div>
                  </div>
                )}

                {notice[rx.id] && (
                  <p className="text-[12px] text-success">{notice[rx.id]}</p>
                )}
                {error[rx.id] && (
                  <p className="text-[12px] text-destructive">{error[rx.id]}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
