'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Stethoscope,
  CalendarPlus,
  ClipboardList,
  ShieldAlert,
  CheckCircle2,
  Building2,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// Book a doctor / Request a doc — §19 booking flow. One form, two doors:
//   book    → a vet picked from the telemedicine roster (veterinarians)
//   request → no vet; the record lands unassigned and the platform matches
// Both write ONE consultation_sessions row via POST /consults. The patient's
// state drives the VCPR rule panel (state_vcpr_rules) — where a virtual
// VCPR can't be established, the server refuses a new consult and says why
// (a follow-up under an existing VCPR still goes through). The consult fee
// is never shown as a guess: it comes back ON the saved record.
// ============================================================================

const US_STATES = [
  'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN',
  'IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH',
  'NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT',
  'VT','VA','WA','WV','WI','WY',
];

interface TelemedPet { crmPetId: string; name: string; breed: string | null }
interface ShopOnlyPet { dogId: string; name: string; breed: string | null }
interface Vet { id: string; displayName: string; specialties: string[]; credentialStatus: string }
interface VcprRule {
  stateName: string;
  virtualVcprAllowed: boolean;
  requiresSynchronousVideo: boolean;
  notes: string | null;
}
interface Consult {
  id: string;
  vetName: string | null;
  petName: string | null;
  grossConsultFeeCents: number;
  currency: string;
  video?: { state: string; joinUrl: string | null } | null;
}

const feeLabel = (cents: number, currency: string) =>
  `${currency === 'USD' ? '$' : ''}${(cents / 100).toFixed(2)}${currency === 'USD' ? '' : ` ${currency}`}`;

function BookForm() {
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<'book' | 'request'>(
    searchParams.get('mode') === 'book' ? 'book' : 'request',
  );
  // §2.1 handoff: arriving from Pawzsly tele-triage ("Book a Dr") carries
  // the triage session id — it files with the consult so the session
  // links to the record and the vet gets the intake (see the note in the
  // form). Uuid-shaped only; anything else is ignored.
  const triageParam = searchParams.get('triage');
  const triageSessionId =
    triageParam && /^[0-9a-f-]{36}$/i.test(triageParam) ? triageParam : null;
  // Journey L20 handoff: arriving from the public /book/vet/book
  // stepper carries the filed vet-lead id and the VCPR gate's state
  // code — the public intake attaches to this consult the same way a
  // triage session does above. Uuid-shaped / two-letter only.
  const leadParam = searchParams.get('lead');
  const leadId =
    leadParam && /^[0-9a-f-]{36}$/i.test(leadParam) ? leadParam : null;
  const leadStateParam = (searchParams.get('state') || '').toUpperCase();
  const leadState = /^[A-Z]{2}$/.test(leadStateParam) ? leadStateParam : null;
  const [pets, setPets] = useState<TelemedPet[]>([]);
  const [shopOnlyPets, setShopOnlyPets] = useState<ShopOnlyPet[]>([]);
  const [hasCustomerRecord, setHasCustomerRecord] = useState(true);
  const [vets, setVets] = useState<Vet[]>([]);
  const [consultFeeCents, setConsultFeeCents] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [petValue, setPetValue] = useState('');
  const [vetId, setVetId] = useState('');
  const [patientState, setPatientState] = useState(leadState ?? '');
  const [leadIntake, setLeadIntake] = useState<{ petName: string | null; symptomsSummary: string | null } | null>(null);
  const [rule, setRule] = useState<VcprRule | null>(null);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [urgency, setUrgency] = useState('ROUTINE');
  const [scheduledAt, setScheduledAt] = useState('');
  const [consent, setConsent] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Consult | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/customer/telemedicine/pets', { cache: 'no-store' }).then((r) =>
        r.ok ? r.json() : {},
      ) as Promise<any>,
      fetch('/api/customer/telemedicine/vets', { cache: 'no-store' }).then((r) =>
        r.ok ? r.json() : { vets: [] },
      ) as Promise<any>,
    ])
      .then(([p, v]) => {
        setPets(Array.isArray(p.pets) ? p.pets : []);
        setShopOnlyPets(Array.isArray(p.shopOnlyPets) ? p.shopOnlyPets : []);
        setHasCustomerRecord(p.hasCustomerRecord !== false);
        if (typeof p.customerState === 'string' && p.customerState) {
          // The state the traveler arrived with (L20 lead handoff)
          // wins over the account's home state — it is the state for
          // THIS consult; the account state only fills an empty pick.
          setPatientState((prev) => prev || p.customerState.toUpperCase().slice(0, 2));
        }
        setVets(Array.isArray(v.vets) ? v.vets : []);
        if (typeof v.consultFeeCents === 'number') setConsultFeeCents(v.consultFeeCents);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!/^[A-Z]{2}$/.test(patientState)) {
      setRule(null);
      return;
    }
    fetch(`/api/customer/telemedicine/vcpr?state=${patientState}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { rule: null }))
      .then((d) => setRule(d.rule ?? null))
      .catch(() => setRule(null));
  }, [patientState]);

  // L20: load the filed public intake (owner-matched server-side) and
  // ride its workup into the complaint box — the traveler told this
  // story on the public door; it stays editable here, and the consult
  // POST below links the lead to the record it becomes.
  useEffect(() => {
    if (!leadId) return;
    fetch(`/api/book/vet-intake/${leadId}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const intake = d?.intake;
        if (!intake) return;
        setLeadIntake({
          petName: intake.petName ?? null,
          symptomsSummary: intake.symptomsSummary ?? null,
        });
        if (intake.symptomsSummary) {
          setChiefComplaint((prev) => prev || String(intake.symptomsSummary));
        }
      })
      .catch(() => {});
  }, [leadId]);

  const noPets = useMemo(
    () => !loading && pets.length === 0 && shopOnlyPets.length === 0,
    [loading, pets, shopOnlyPets],
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!petValue) return setError('Pick the pet this consult is for.');
    if (mode === 'book' && !vetId) return setError('Pick a vet — or switch to “Request a doc”.');
    if (!consent) return setError('Please confirm telemedicine consent.');
    const [kind, pid] = petValue.split(':');
    setSubmitting(true);
    try {
      const res = await fetch('/api/customer/telemedicine/consults', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          vetId: mode === 'book' ? vetId : undefined,
          crmPetId: kind === 'crm' ? pid : undefined,
          dogId: kind === 'dog' ? pid : undefined,
          patientState,
          chiefComplaint,
          urgencyLevel: urgency,
          scheduledAt: scheduledAt || undefined,
          triageSessionId: triageSessionId || undefined,
          leadId: leadId || undefined,
          consent: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'The consult couldn’t be filed. Please try again.');
        return;
      }
      setDone(data.consult);
    } catch {
      setError('The consult couldn’t be filed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="p-6 space-y-5">
        <div className="bg-card border border-border rounded-xl shadow-card p-6 text-center">
          <CheckCircle2 className="size-10 mx-auto text-success" />
          <h1 className="font-bar text-xl font-semibold mt-3">
            {done.vetName ? 'Your consult is booked' : 'Your request is in'}
          </h1>
          <p className="text-[13px] text-muted-foreground mt-2 max-w-md mx-auto">
            {done.vetName
              ? `${done.petName || 'Your pet'} is booked with Dr. ${done.vetName}.`
              : `We’ve taken your request for ${done.petName || 'your pet'} — a vet will be matched and your consult confirmed.`}{' '}
            Consult fee on the record: {feeLabel(done.grossConsultFeeCents, done.currency)}.
            No payment is taken now.
          </p>
          <p className="text-[11px] text-muted-foreground mt-2">
            Reference: consult #{done.id.slice(0, 8).toUpperCase()}
          </p>
          <p className="text-[12px] text-muted-foreground mt-2">
            {done.video?.state === 'recorded' && done.video.joinUrl ? (
              <a href={done.video.joinUrl} target="_blank" rel="noopener noreferrer" className="text-primary font-medium hover:underline">
                Join the video call
              </a>
            ) : done.video?.state === 'not_configured' ? (
              'Video is not configured for this practice yet — the vet will confirm how the visit happens.'
            ) : (
              'Your video link appears on Vet Appointments when the vet starts the call.'
            )}
          </p>
          <div className="flex justify-center gap-3 mt-5">
            <Link
              href="/customer/appointments/vet"
              className="inline-flex h-10 items-center rounded-md bg-primary px-5 text-[13px] font-semibold text-primary-foreground"
            >
              View vet appointments
            </Link>
            <Link
              href="/customer/health/telemedicine"
              className="inline-flex h-10 items-center rounded-md border border-border px-5 text-[13px] font-medium"
            >
              Back to Telemedicine
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Stethoscope className="size-5" /> Book a consult
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Book a doctor, or request a doc and we&apos;ll match one to your pet.
        </p>
      </div>

      {/* Mode switch — the two doors */}
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            { m: 'book', label: 'Book a doctor', icon: CalendarPlus },
            { m: 'request', label: 'Request a doc', icon: ClipboardList },
          ] as const
        ).map(({ m, label, icon: Icon }) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn(
              'flex items-center justify-center gap-2 h-11 rounded-lg border text-[13px] font-semibold transition-colors',
              mode === m
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card border-border text-foreground hover:border-primary/40',
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>

      {triageSessionId && (
        <div className="border border-primary/30 bg-primary/5 rounded-xl p-4 text-[13px]">
          From Pawzsly tele-triage: the symptoms you shared there will be attached to this
          consult, so the vet sees them at intake. Pawzsly collected them — the vet makes
          the clinical call.
        </div>
      )}

      {leadIntake && (
        <div className="border border-primary/30 bg-primary/5 rounded-xl p-4 text-[13px]">
          From your Book Veterinary Care request: the intake you filed there
          {leadIntake.petName ? <> for {leadIntake.petName}</> : ''} rides with this
          consult — its workup is in the “What’s going on?” box below, ready to
          review rather than retype.
        </div>
      )}

      {!hasCustomerRecord && (
        <div className="border border-warning/30 bg-warning/10 rounded-xl p-4 text-[13px]">
          We couldn&apos;t find a customer record for your account yet — a consult can only be
          filed against your record. Please contact the salon and we&apos;ll get it set up.
        </div>
      )}

      <form onSubmit={submit} className="bg-card border border-border rounded-xl shadow-card p-5 space-y-4">
        {/* Pet */}
        <div>
          <label className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
            Pet
          </label>
          {loading ? (
            <p className="text-[13px] text-muted-foreground mt-2">Loading your pets…</p>
          ) : noPets ? (
            <p className="text-[13px] text-muted-foreground mt-2">
              No pets on your account yet.{' '}
              <Link href="/customer/pets" className="text-primary hover:underline">
                Add your pet first
              </Link>{' '}
              — a consult is always for a specific pet.
            </p>
          ) : (
            <select
              value={petValue}
              onChange={(e) => setPetValue(e.target.value)}
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-background px-3 text-[13px]"
            >
              <option value="">Choose a pet…</option>
              {pets.map((p) => (
                <option key={p.crmPetId} value={`crm:${p.crmPetId}`}>
                  {p.name}
                  {p.breed ? ` — ${p.breed}` : ''}
                </option>
              ))}
              {shopOnlyPets.map((p) => (
                <option key={p.dogId} value={`dog:${p.dogId}`}>
                  {p.name}
                  {p.breed ? ` — ${p.breed}` : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Vet (book mode only) */}
        {mode === 'book' && (
          <div>
            <label className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
              Vet
            </label>
            {loading ? (
              <p className="text-[13px] text-muted-foreground mt-2">Loading vets…</p>
            ) : vets.length === 0 ? (
              <div className="mt-2 border border-border rounded-lg p-3.5 text-[13px] text-muted-foreground">
                No telemedicine vets are available to book yet.{' '}
                <button
                  type="button"
                  className="text-primary font-medium hover:underline"
                  onClick={() => setMode('request')}
                >
                  Request a doc instead
                </button>{' '}
                — your request lands with the platform and a vet is matched to your pet.
              </div>
            ) : (
              <select
                value={vetId}
                onChange={(e) => setVetId(e.target.value)}
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-background px-3 text-[13px]"
              >
                <option value="">Choose a vet…</option>
                {vets.map((v) => (
                  <option key={v.id} value={v.id}>
                    Dr. {v.displayName}
                    {v.specialties.length ? ` — ${v.specialties.join(', ')}` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* State + VCPR rule */}
        <div>
          <label className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
            State your pet will be in
          </label>
          <select
            value={patientState}
            onChange={(e) => setPatientState(e.target.value)}
            className="mt-1.5 w-full h-10 rounded-md border border-border bg-background px-3 text-[13px]"
          >
            <option value="">Choose a state…</option>
            {US_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {rule && !rule.virtualVcprAllowed && (
            <div className="mt-3 border border-warning/30 bg-warning/10 rounded-lg p-3.5 text-[13px] flex gap-2.5">
              <ShieldAlert className="size-4 shrink-0 mt-0.5 text-warning" />
              <div>
                <p className="font-medium">
                  {rule.stateName} doesn&apos;t allow a new vet relationship (VCPR) to start by
                  video or phone{rule.notes ? ` — ${rule.notes}` : ''}.
                </p>
                <p className="text-muted-foreground mt-1">
                  A first consult can&apos;t be booked for a pet in {patientState} until a VCPR
                  is established in person (follow-ups under an existing VCPR are fine).{' '}
                  <Link
                    href="/customer/health/telemedicine/directory"
                    className="text-primary hover:underline inline-flex items-center gap-1"
                  >
                    <Building2 className="size-3.5" /> Find a local practice
                  </Link>
                </p>
              </div>
            </div>
          )}
          {rule && rule.virtualVcprAllowed && rule.requiresSynchronousVideo && (
            <p className="mt-2 text-[12px] text-muted-foreground">
              {rule.stateName} requires a live video visit for telemedicine — your consult will
              be a video call.
            </p>
          )}
        </div>

        {/* Reason + urgency + time */}
        <div>
          <label className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
            What&apos;s going on?
          </label>
          <textarea
            value={chiefComplaint}
            onChange={(e) => setChiefComplaint(e.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Describe the symptoms or the reason for the consult…"
            className="mt-1.5 w-full rounded-md border border-border bg-background px-3 py-2 text-[13px]"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
              Urgency
            </label>
            <select
              value={urgency}
              onChange={(e) => setUrgency(e.target.value)}
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-background px-3 text-[13px]"
            >
              <option value="ROUTINE">Routine</option>
              <option value="URGENT">Urgent</option>
              <option value="EMERGENCY">Emergency</option>
              <option value="INFO">Just need information</option>
            </select>
          </div>
          <div>
            <label className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
              Preferred date &amp; time <span className="normal-case font-normal">(optional)</span>
            </label>
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-background px-3 text-[13px]"
            />
          </div>
        </div>
        <p className="text-[12px] text-muted-foreground">
          {consultFeeCents != null ? (
            <>
              Consult fee: {feeLabel(consultFeeCents, 'USD')} — set on your booking record; no
              payment is taken today.{' '}
            </>
          ) : (
            <>The consult fee is set on your booking record — no payment is taken today. </>
          )}
          If you pick a time with a chosen vet, it must fall inside that vet&apos;s declared
          availability for your pet&apos;s state — a time outside their windows is refused at
          booking, and the window is held for your consult. Leave it blank to file without a
          time and let the vet confirm one.
        </p>

        {/* Consent */}
        <label className="flex items-start gap-2.5 text-[13px]">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 size-4"
          />
          <span>
            I consent to a telemedicine consult for my pet, and I understand the vet may require
            an in-person visit depending on my pet&apos;s condition and my state&apos;s rules.
          </span>
        </label>

        {error && (
          <div className="border border-destructive/30 bg-destructive/10 rounded-lg p-3.5 text-[13px]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || noPets || !hasCustomerRecord}
          className="h-11 w-full rounded-md bg-primary text-primary-foreground text-[13px] font-semibold disabled:opacity-50"
        >
          {submitting
            ? 'Filing your consult…'
            : mode === 'book'
              ? 'Book this consult'
              : 'Send my request'}
        </button>
      </form>
    </div>
  );
}

export default function BookConsultPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[13px] text-muted-foreground">Loading…</div>}>
      <BookForm />
    </Suspense>
  );
}
