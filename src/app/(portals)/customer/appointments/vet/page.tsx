'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Stethoscope,
  CalendarPlus,
  ClipboardList,
  CreditCard,
  Download,
  Mail,
  Pill,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// Vet Appointments — §19.4 telemedicine history + §19.6 records.
// Each consult is ONE unit: the consultation_sessions row with its
// prescriptions nested under it (the consult + its Rx together — §19.3's
// single submitted unit, read back). Reorder for an Rx = the refill
// request on My Prescriptions (real refills_allowed, read from the row);
// shop orders keep their own Order History — linked, not duplicated.
// Records (§19.6): download the consult packet (an HTML file built from
// the real record) or share it by email through the platform's mail path.
// ============================================================================

interface Consult {
  id: string;
  vetId: string | null;
  vetName: string | null;
  petName: string | null;
  patientState: string;
  scheduledAt: string | null;
  status: string;
  chiefComplaint: string | null;
  grossConsultFeeCents: number;
  currency: string;
  chargeStatus: string | null;
  soapFinalizedAt: string | null;
  confirmedByVetAt: string | null;
  createdAt: string;
  video?: { state: string; joinUrl: string | null } | null;
}

interface Rx {
  id: string;
  sessionId: string;
  medicationName: string;
  strength: string | null;
  status: string;
  refillsAllowed: number;
  pharmacyPartner: string | null;
  pharmacyStatus: string | null;
}

const fmtDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const feeLabel = (cents: number, currency: string) =>
  `${currency === 'USD' ? '$' : ''}${(cents / 100).toFixed(2)}${currency === 'USD' ? '' : ` ${currency}`}`;

const statusTone = (s: string) =>
  s === 'completed'
    ? 'bg-success/10 text-success border-success/20'
    : s === 'cancelled' || s === 'failed' || s === 'no_show'
      ? 'bg-destructive/10 text-destructive border-destructive/20'
      : 'bg-muted text-muted-foreground border-border';

export default function VetAppointmentsPage() {
  const [consults, setConsults] = useState<Consult[]>([]);
  const [prescriptions, setPrescriptions] = useState<Rx[]>([]);
  const [loading, setLoading] = useState(true);
  const [shareFor, setShareFor] = useState<string | null>(null);
  const [shareEmail, setShareEmail] = useState('');
  const [shareState, setShareState] = useState<Record<string, string>>({});
  const [sharing, setSharing] = useState(false);
  const [rescheduleFor, setRescheduleFor] = useState<string | null>(null);
  const [newTime, setNewTime] = useState('');
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [actState, setActState] = useState<Record<string, string>>({});
  const [paying, setPaying] = useState<string | null>(null);
  const [payState, setPayState] = useState<Record<string, string>>({});

  // §19.3 — pay this consult through the one (shop) checkout as a
  // unified line; the webhook records + succeeds the charge.
  async function payConsult(c: Consult) {
    setPaying(c.id);
    setPayState((s) => ({ ...s, [c.id]: '' }));
    try {
      const res = await fetch('/api/shop/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [],
          deliveryMethod: 'pickup',
          unifiedLines: [{ kind: 'consult', id: c.id }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || 'Checkout could not start.');
      window.location.href = data.url;
    } catch (e: any) {
      setPayState((s) => ({ ...s, [c.id]: e?.message || 'Checkout could not start.' }));
      setPaying(null);
    }
  }

  const TERMINAL = ['completed', 'in_progress', 'cancelled', 'no_show', 'failed'];
  const changeable = (c: Consult) => !TERMINAL.includes(c.status) && !c.soapFinalizedAt;

  async function consultAction(id: string, body: Record<string, unknown>) {
    setActing(id);
    setActState((s) => ({ ...s, [id]: '' }));
    try {
      const res = await fetch(`/api/customer/telemedicine/consults/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'That change could not be made.');
      if (data.consult) {
        setConsults((cs) => cs.map((c) => (c.id === id ? { ...c, ...data.consult } : c)));
      }
      setActState((s) => ({
        ...s,
        [id]: body.action === 'cancel' ? 'Consult cancelled.' : 'New time saved.',
      }));
      setRescheduleFor(null);
      setConfirmCancel(null);
    } catch (e: any) {
      setActState((s) => ({ ...s, [id]: e?.message || 'That change could not be made.' }));
    } finally {
      setActing(null);
    }
  }

  useEffect(() => {
    Promise.all([
      fetch('/api/customer/telemedicine/consults', { cache: 'no-store' }).then((r) =>
        r.ok ? r.json() : { consults: [] },
      ),
      fetch('/api/customer/telemedicine/prescriptions', { cache: 'no-store' }).then((r) =>
        r.ok ? r.json() : { prescriptions: [] },
      ),
    ])
      .then(([c, p]) => {
        setConsults(Array.isArray(c.consults) ? c.consults : []);
        setPrescriptions(Array.isArray(p.prescriptions) ? p.prescriptions : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const rxBySession = useMemo(() => {
    const m = new Map<string, Rx[]>();
    for (const rx of prescriptions) {
      const arr = m.get(rx.sessionId) || [];
      arr.push(rx);
      m.set(rx.sessionId, arr);
    }
    return m;
  }, [prescriptions]);

  async function share(sessionId: string) {
    setSharing(true);
    setShareState((s) => ({ ...s, [sessionId]: '' }));
    try {
      const res = await fetch('/api/customer/telemedicine/records/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, email: shareEmail }),
      });
      const data = await res.json().catch(() => ({}));
      setShareState((s) => ({
        ...s,
        [sessionId]: res.ok
          ? `Sent to ${shareEmail}.`
          : data.error || 'The email couldn’t be sent.',
      }));
      if (res.ok) setShareFor(null);
    } catch {
      setShareState((s) => ({ ...s, [sessionId]: 'The email couldn’t be sent.' }));
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold flex items-center gap-2">
            <Stethoscope className="size-5" /> Vet Appointments
          </h1>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Your telemedicine consults and the prescriptions written under them — one record
            each, with downloads.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/customer/calendar"
            className="inline-flex h-10 items-center rounded-md border border-border px-4 text-[13px] font-medium"
          >
            Calendar view
          </Link>
          <Link
            href="/customer/health/telemedicine/book?mode=book"
            className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-[13px] font-semibold text-primary-foreground"
          >
            <CalendarPlus className="size-4" /> Book a doctor
          </Link>
          <Link
            href="/customer/health/telemedicine/book?mode=request"
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border px-4 text-[13px] font-medium"
          >
            <ClipboardList className="size-4" /> Request a doc
          </Link>
        </div>
      </div>

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading your vet appointments…</p>
      ) : consults.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
          <Stethoscope className="size-8 mx-auto text-muted-foreground/50" />
          <p className="text-[14px] font-medium mt-3">No telemedicine consults yet</p>
          <p className="text-[13px] text-muted-foreground mt-1 max-w-md mx-auto">
            Book a doctor or request a doc — your consults, their prescriptions, and your
            downloadable records will live here.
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
          {consults.map((c) => {
            const rxs = rxBySession.get(c.id) || [];
            return (
              <div key={c.id} className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
                <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold">
                      {c.petName || 'Your pet'}
                      {' · '}
                      {c.vetName ? `Dr. ${c.vetName}` : 'Awaiting a vet match'}
                    </p>
                    <p className="text-[12px] text-muted-foreground mt-0.5">
                      {c.scheduledAt ? `For ${fmtDate(c.scheduledAt)}` : `Filed ${fmtDate(c.createdAt)}`}
                      {' · Pet in '}
                      {c.patientState}
                      {' · Consult fee '}
                      {feeLabel(c.grossConsultFeeCents, c.currency)}
                    </p>
                    {c.chiefComplaint && (
                      <p className="text-[12px] text-muted-foreground">Reason: {c.chiefComplaint}</p>
                    )}
                    {c.confirmedByVetAt && (
                      <p className="text-[12px] text-muted-foreground">Confirmed by your vet.</p>
                    )}
                    {c.video?.state === 'recorded' && c.video.joinUrl ? (
                      <p className="text-[12px] mt-1">
                        <a href={c.video.joinUrl} target="_blank" rel="noopener noreferrer" className="text-primary font-medium hover:underline">
                          Join video call
                        </a>
                      </p>
                    ) : (c.status === 'booked' || c.status === 'in_progress') && c.video ? (
                      <p className="text-[12px] text-muted-foreground mt-1">
                        {c.video.state === 'not_configured'
                          ? 'Video is not configured for this practice yet.'
                          : 'Video link appears here when the vet starts the call.'}
                      </p>
                    ) : null}
                  </div>
                  <span
                    className={cn(
                      'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase shrink-0',
                      statusTone(c.status),
                    )}
                  >
                    {c.status.replace('_', ' ')}
                  </span>
                </div>

                {/* The consult's prescriptions — the same unit */}
                <div className="px-5 py-3 bg-muted/20 border-t border-border">
                  {rxs.length === 0 ? (
                    <p className="text-[12px] text-muted-foreground">
                      No prescriptions were written under this consult.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {rxs.map((rx) => (
                        <p key={rx.id} className="text-[12px] flex flex-wrap items-center gap-x-2">
                          <Pill className="size-3.5 text-primary" />
                          <span className="font-medium text-foreground">
                            {rx.medicationName}
                            {rx.strength ? ` ${rx.strength}` : ''}
                          </span>
                          <span className="text-muted-foreground">
                            {rx.status}
                            {rx.pharmacyStatus === 'refill_requested'
                              ? ' · refill requested'
                              : rx.pharmacyStatus === 'transfer_requested'
                                ? ` · transfer requested${rx.pharmacyPartner ? ` to ${rx.pharmacyPartner}` : ''}`
                                : rx.pharmacyPartner
                                  ? ` · ${rx.pharmacyPartner}`
                                  : ''}
                          </span>
                          {rx.refillsAllowed > 0 && (
                            <Link href="/customer/health/prescriptions" className="text-primary hover:underline">
                              Request refill ({rx.refillsAllowed} allowed)
                            </Link>
                          )}
                        </p>
                      ))}
                    </div>
                  )}
                </div>

                {/* §3.2 actions — reschedule / cancel your own consult */}
                {changeable(c) && (
                  <div className="px-5 py-3.5 border-t border-border space-y-2.5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setRescheduleFor(rescheduleFor === c.id ? null : c.id)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3.5 text-[12px] font-medium hover:border-primary/40"
                      >
                        <CalendarPlus className="size-3.5" /> Reschedule
                      </button>
                      {confirmCancel === c.id ? (
                        <>
                          <button
                            type="button"
                            disabled={acting === c.id}
                            onClick={() => void consultAction(c.id, { action: 'cancel' })}
                            className="inline-flex h-9 items-center rounded-md bg-destructive px-4 text-[12px] font-semibold text-white disabled:opacity-50"
                          >
                            {acting === c.id ? 'Cancelling…' : 'Confirm cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancel(null)}
                            className="inline-flex h-9 items-center rounded-md border border-border px-3.5 text-[12px] font-medium"
                          >
                            Keep it
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancel(c.id)}
                          className="inline-flex h-9 items-center rounded-md border border-border px-3.5 text-[12px] font-medium text-destructive hover:border-destructive/50"
                        >
                          Cancel consult
                        </button>
                      )}
                    </div>
                    {rescheduleFor === c.id && (
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="datetime-local"
                          value={newTime}
                          onChange={(e) => setNewTime(e.target.value)}
                          className="h-9 rounded-md border border-border bg-background px-3 text-[13px]"
                        />
                        <button
                          type="button"
                          disabled={acting === c.id || !newTime}
                          onClick={() =>
                            void consultAction(c.id, {
                              action: 'reschedule',
                              scheduledAt: new Date(newTime).toISOString(),
                            })
                          }
                          className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-[12px] font-semibold text-primary-foreground disabled:opacity-50"
                        >
                          {acting === c.id ? 'Saving…' : 'Save new time'}
                        </button>
                      </div>
                    )}
                    {actState[c.id] && (
                      <p className="text-[12px] text-muted-foreground">{actState[c.id]}</p>
                    )}
                  </div>
                )}

                {/* §19.3 — pay this consult through the one checkout
                    (unified line; the charge settles on payment). */}
                {c.chargeStatus !== 'succeeded' && c.status !== 'cancelled' && c.grossConsultFeeCents > 0 && (
                  <div className="px-5 py-3.5 border-t border-border space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={paying === c.id}
                        onClick={() => void payConsult(c)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-[12px] font-semibold text-primary-foreground disabled:opacity-50"
                      >
                        <CreditCard className="size-3.5" />
                        {paying === c.id ? 'Opening checkout…' : `Pay consult fee ${feeLabel(c.grossConsultFeeCents, c.currency)}`}
                      </button>
                      <span className="text-[11px] text-muted-foreground">
                        {c.chargeStatus === 'pending'
                          ? 'Charge recorded — payment not completed yet.'
                          : 'Pay online through the secure checkout; you can add shop items to the same order from the bag.'}
                      </span>
                    </div>
                    {payState[c.id] && <p className="text-[12px] text-destructive">{payState[c.id]}</p>}
                  </div>
                )}

                {/* §19.6 records */}
                <div className="px-5 py-3.5 border-t border-border space-y-2.5">
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`/api/customer/telemedicine/records/${c.id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3.5 text-[12px] font-medium hover:border-primary/40"
                    >
                      <Download className="size-3.5" /> Download record
                    </a>
                    <button
                      type="button"
                      onClick={() => setShareFor(shareFor === c.id ? null : c.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3.5 text-[12px] font-medium hover:border-primary/40"
                    >
                      <Mail className="size-3.5" /> Share by email
                    </button>
                    {c.soapFinalizedAt && (
                      <span className="inline-flex items-center text-[11px] text-muted-foreground">
                        Vet&apos;s notes finalized {fmtDate(c.soapFinalizedAt)} — included in the record.
                      </span>
                    )}
                  </div>
                  {shareFor === c.id && (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="email"
                        value={shareEmail}
                        onChange={(e) => setShareEmail(e.target.value)}
                        placeholder="Email address — your regular vet, a family member…"
                        className="h-9 flex-1 min-w-[240px] rounded-md border border-border bg-background px-3 text-[13px]"
                      />
                      <button
                        type="button"
                        disabled={sharing || !shareEmail}
                        onClick={() => share(c.id)}
                        className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-[12px] font-semibold text-primary-foreground disabled:opacity-50"
                      >
                        {sharing ? 'Sending…' : 'Send record'}
                      </button>
                    </div>
                  )}
                  {shareState[c.id] && (
                    <p className="text-[12px] text-muted-foreground">{shareState[c.id]}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[12px] text-muted-foreground">
        Looking for shop orders instead? They&apos;re in{' '}
        <Link href="/customer/orders" className="text-primary hover:underline">
          Order History
        </Link>
        .
      </p>
    </div>
  );
}
