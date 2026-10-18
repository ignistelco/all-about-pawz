'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, ExternalLink, Save, XCircle } from 'lucide-react';
import {
  TRACK_STAGE_LABELS,
  TRACK_STAGE_ORDER,
  type LicenseRow,
  type PacketItem,
  type PharmacyApplicationRow,
  type PharmacyProfileRow,
  type TrackStage,
  type VetApplicationRow,
  type VetProfileRow,
  type VeterinarianRow,
} from '@/lib/telemed/shared';

// ============================================================================
// Join the Network — the in-portal join tracks (§1.2.1 veterinarian,
// §1.2.2 pharmacy) and the §1.7 packet on the partner profile.
//
// Everything on this page is read from the records the platform team
// works from (GET /api/telemed/track): a veterinarian's application is
// their onboarding-engine case (the legacy intake rows remain the
// fallback for pre-door applicants), and the pharmacy track reads the
// intake rows and the partner profile. The stage is derived from those
// records — submitted → in review → credentialing → credentialed →
// active — never stored as a claim. A visitor with no application gets
// the two doors: veterinarians apply on the public site; pharmacy
// fulfillment is the single national partner under one agreement, so
// its public page is information + intake, not an open pipeline.
// ============================================================================

interface VetStateStanding {
  state: string;
  licenseNumber: string | null;
  standing: string;
}

interface VetTrack {
  stage: TrackStage;
  application: VetApplicationRow;
  veterinarian: VeterinarianRow | null;
  licenses: LicenseRow[];
  profile: VetProfileRow | null;
  /** Where the track was read from: the onboarding engine (door-born
   *  applications) or the legacy intake rows. Engine tracks carry the
   *  per-state standing list instead of a VCPR attestation — the engine
   *  path never collected the legacy attestation. */
  source?: 'legacy' | 'engine';
  states?: VetStateStanding[];
  /** Engine tracks only: the state-aware next-step line for states
   *  where the applicant must act (their case needs more information
   *  or attention). Null/absent when the stage's stock line is true. */
  nextStep?: string | null;
}

interface PharmacyTrack {
  stage: TrackStage;
  application: PharmacyApplicationRow | null;
  profile: PharmacyProfileRow | null;
  packet: PacketItem[] | null;
}

interface TrackState {
  role: string;
  vet: VetTrack | null;
  pharmacy: PharmacyTrack | null;
}

function fmtDate(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm text-foreground">{value || '—'}</p>
    </div>
  );
}

function StageStepper({ stage }: { stage: TrackStage }) {
  if (stage === 'not_started') return null;
  if (stage === 'rejected') {
    return (
      <p className="flex items-center gap-2 text-sm text-destructive">
        <XCircle className="size-4" /> This application was not approved. The record stays on file;
        contact the platform team if you believe this is an error.
      </p>
    );
  }
  const current = TRACK_STAGE_ORDER.indexOf(stage);
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {TRACK_STAGE_ORDER.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span
            className={
              i < current
                ? 'flex items-center gap-1.5 text-sm text-foreground'
                : i === current
                  ? 'flex items-center gap-1.5 text-sm font-medium text-foreground'
                  : 'flex items-center gap-1.5 text-sm text-muted-foreground'
            }
          >
            {i < current ? (
              <CheckCircle2 className="size-4 text-emerald-600" />
            ) : (
              <Circle className={`size-4 ${i === current ? 'text-foreground' : 'text-muted-foreground'}`} />
            )}
            {TRACK_STAGE_LABELS[s]}
          </span>
          {i < TRACK_STAGE_ORDER.length - 1 && <span className="text-muted-foreground">→</span>}
        </li>
      ))}
    </ol>
  );
}

const STAGE_NEXT_STEP: Partial<Record<TrackStage, string>> = {
  submitted: 'Your application is in the queue. The platform team reviews applications in the order they arrive.',
  in_review: 'Your application is being reviewed. Nothing is needed from you right now.',
  credentialing: 'Your licensure is being verified. Your licenses on file are listed below — the desk verifies each one against the issuing state.',
  credentialed: 'Your credential is verified. Activation is the last step and happens on the platform side.',
  active: 'You are active in the network.',
};

function PacketChecklist({ packet }: { packet: PacketItem[] }) {
  return (
    <ul className="space-y-2">
      {packet.map((item) => (
        <li key={item.key} className="flex items-start gap-2 text-sm">
          {item.present ? (
            <CheckCircle2 className="size-4 mt-0.5 text-emerald-600 shrink-0" />
          ) : (
            <Circle className="size-4 mt-0.5 text-muted-foreground shrink-0" />
          )}
          <span>
            <span className="text-foreground">{item.label}</span>
            {item.detail && <span className="text-muted-foreground"> — {item.detail}</span>}
            {!item.present && <span className="text-muted-foreground"> — not on file</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

const inputCls =
  'w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

function PacketForm({
  profile,
  onSaved,
}: {
  profile: PharmacyProfileRow;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    dea_number: profile.dea_number || '',
    dea_expires_at: profile.dea_expires_at || '',
    vet_vipps_accredited: profile.vet_vipps_accredited,
    vet_vipps_expires_at: profile.vet_vipps_expires_at || '',
    insurance_provider: profile.insurance_provider || '',
    insurance_policy_number: profile.insurance_policy_number || '',
    insurance_expires_at: profile.insurance_expires_at || '',
    w9_on_file: profile.w9_on_file,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const r = await fetch('/api/telemed/track', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || 'Save failed.');
      setSaved(true);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">DEA registration number</span>
          <input className={inputCls} value={form.dea_number} onChange={set('dea_number')} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">DEA expires</span>
          <input type="date" className={inputCls} value={form.dea_expires_at} onChange={set('dea_expires_at')} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">Insurance provider</span>
          <input className={inputCls} value={form.insurance_provider} onChange={set('insurance_provider')} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">Insurance policy number</span>
          <input className={inputCls} value={form.insurance_policy_number} onChange={set('insurance_policy_number')} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">Insurance expires</span>
          <input type="date" className={inputCls} value={form.insurance_expires_at} onChange={set('insurance_expires_at')} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">Vet-VIPPS accreditation expires</span>
          <input type="date" className={inputCls} value={form.vet_vipps_expires_at} onChange={set('vet_vipps_expires_at')} />
        </label>
      </div>
      <div className="flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={form.vet_vipps_accredited} onChange={set('vet_vipps_accredited')} />
          Vet-VIPPS accredited
        </label>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={form.w9_on_file} onChange={set('w9_on_file')} />
          W-9 on file with the platform
        </label>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-3">
        <button
          onClick={submit}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
        >
          <Save className="size-4" /> {saving ? 'Saving…' : 'Save packet'}
        </button>
        {saved && <span className="text-sm text-emerald-600">Saved.</span>}
      </div>
    </div>
  );
}

export default function TelemedJoinPage() {
  const [state, setState] = useState<TrackState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch('/api/telemed/track', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('load'))))
      .then((d) => setState(d as TrackState))
      .catch(() => setError('Your application track could not be loaded.'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Join the Network</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Your application and credentialing, tracked from the same records the platform team works from.
        </p>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!state && !error && <p className="text-sm text-muted-foreground">Loading your track…</p>}

      {state && !state.vet && !state.pharmacy && (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-lg border bg-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-foreground">Veterinarian track</h2>
            <p className="text-sm text-muted-foreground">
              Join as a telemedicine veterinarian — credentialed per state, routed consults near you — or
              as a referral partner. Sign in and the application opens at step 1; credentialing follows on this page.
            </p>
            <Link
              href="/onboarding?type=veterinarian"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-4"
            >
              Start your application <ExternalLink className="size-3.5" />
            </Link>
          </section>
          <section className="rounded-lg border bg-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-foreground">Pharmacy track</h2>
            <p className="text-sm text-muted-foreground">
              Fulfillment is handled by one national pharmacy partner under a single partner agreement —
              there is no open pharmacy marketplace to apply into. The partner page explains the model and
              takes an intake from pharmacies that want to be considered.
            </p>
            <Link
              href="/partners/pharmacy"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-4"
            >
              Pharmacy partner information <ExternalLink className="size-3.5" />
            </Link>
          </section>
        </div>
      )}

      {state?.vet && (
        <section className="rounded-lg border bg-card p-5 space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-base font-semibold text-foreground">Veterinarian track</h2>
            <span className="text-xs text-muted-foreground">
              Applied {fmtDate(state.vet.application.created_at)}
            </span>
          </div>
          <StageStepper stage={state.vet.stage} />
          {state.vet.nextStep ? (
            <div className="space-y-1.5">
              <p className="text-sm text-muted-foreground">{state.vet.nextStep}</p>
              <Link
                href={`/onboarding/${state.vet.application.id}`}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-4"
              >
                Open your application <ExternalLink className="size-3.5" />
              </Link>
            </div>
          ) : (
            STAGE_NEXT_STEP[state.vet.stage] && (
              <p className="text-sm text-muted-foreground">{STAGE_NEXT_STEP[state.vet.stage]}</p>
            )
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label="Practice" value={state.vet.application.practice_name} />
            <Fact label="Contact" value={state.vet.application.contact_name} />
            <Fact
              label="Track"
              value={state.vet.application.partner_type === 'telemedicine' ? 'Telemedicine' : 'Referral (lead only)'}
            />
            <Fact label="Application status" value={state.vet.application.status} />
            <Fact label="License on application" value={state.vet.application.license_number || 'Not provided'} />
            <Fact label="License state" value={state.vet.application.license_state || '—'} />
            <Fact label="Service area (ZIPs)" value={state.vet.application.zip_codes_served || '—'} />
          </div>

          {state.vet.application.vcpr_attestations?.length ? (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">Your virtual-care attestation</h3>
              <ul className="space-y-1 text-sm">
                {state.vet.application.vcpr_attestations.map((a) => (
                  <li key={a.state} className="flex items-start gap-2">
                    {a.virtual_care_permitted ? (
                      <CheckCircle2 className="size-4 mt-0.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Circle className="size-4 mt-0.5 text-muted-foreground shrink-0" />
                    )}
                    <span className="text-foreground">
                      {a.state} —{' '}
                      {a.virtual_care_permitted
                        ? 'you attested a VCPR may be established through virtual care'
                        : 'you attested an in-person examination is required first'}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Attested{' '}
                {state.vet.application.vcpr_attested_by_name
                  ? `by ${state.vet.application.vcpr_attested_by_name} `
                  : ''}
                on {fmtDate(state.vet.application.vcpr_attested_at)}
                {state.vet.application.vcpr_attestation_version
                  ? ` (statement version ${state.vet.application.vcpr_attestation_version})`
                  : ''}
                . Consults are routed to you only for states you attested permit virtual
                care. If a state's rules or your licensure change, contact the platform
                team to update your attestation.
              </p>
            </div>
          ) : state.vet.source === 'engine' ? (
            state.vet.states?.length ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">Your states</h3>
                <ul className="space-y-1 text-sm">
                  {state.vet.states.map((s) => (
                    <li key={s.state} className="flex items-start gap-2">
                      {s.standing === 'Telemedicine active' ||
                      s.standing === 'License verified' ||
                      s.standing === 'Referral partner' ? (
                        <CheckCircle2 className="size-4 mt-0.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Circle className="size-4 mt-0.5 text-muted-foreground shrink-0" />
                      )}
                      <span className="text-foreground">
                        {s.state} — {s.standing}
                        {s.licenseNumber ? ` · License ${s.licenseNumber}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Your standing in each state follows your license and that state's
                  telemedicine rules, and updates here as your credentialing completes.
                  Consults are routed to you only for states where you are active for
                  telemedicine.
                </p>
              </div>
            ) : null
          ) : (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">Your virtual-care attestation</h3>
              <p className="text-sm text-muted-foreground">
                No attestation is on file for this application — it was filed before the
                attestation was collected at onboarding. The platform team will collect it
                during credentialing; telemedicine routing uses only states with an
                attestation on file.
              </p>
            </div>
          )}

          {state.vet.veterinarian && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Your roster record</h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Fact
                  label="Name"
                  value={state.vet.veterinarian.display_name || `${state.vet.veterinarian.first_name} ${state.vet.veterinarian.last_name}`}
                />
                <Fact label="Credential" value={state.vet.veterinarian.credential_status} />
                <Fact label="Credential verified" value={fmtDate(state.vet.veterinarian.credential_verified_at)} />
                <Fact label="Roster status" value={state.vet.veterinarian.status} />
                <Fact label="Malpractice policy" value={state.vet.veterinarian.malpractice_policy_number || 'Not recorded'} />
                <Fact label="Malpractice expires" value={fmtDate(state.vet.veterinarian.malpractice_expires_at)} />
              </div>
            </div>
          )}

          {state.vet.licenses.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">Licenses on file</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground border-b">
                      <th className="py-2 pr-4 font-medium">State</th>
                      <th className="py-2 pr-4 font-medium">License</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 font-medium">Verified</th>
                      <th className="py-2 font-medium">Expires</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.vet.licenses.map((l) => (
                      <tr key={l.id} className="border-b last:border-0">
                        <td className="py-2 pr-4">{l.state_code}</td>
                        <td className="py-2 pr-4">{l.license_number}</td>
                        <td className="py-2 pr-4">{l.license_status}</td>
                        <td className="py-2 pr-4">{l.verified_at ? fmtDate(l.verified_at) : 'Not yet'}</td>
                        <td className="py-2">{fmtDate(l.expires_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {state?.pharmacy && (
        <section className="rounded-lg border bg-card p-5 space-y-5">
          <h2 className="text-base font-semibold text-foreground">Pharmacy partner</h2>
          <StageStepper stage={state.pharmacy.stage} />
          {state.pharmacy.application && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Fact label="Pharmacy" value={state.pharmacy.application.pharmacy_name} />
              <Fact label="Pharmacist" value={state.pharmacy.application.pharmacist_name} />
              <Fact label="Model" value={state.pharmacy.application.partner_type} />
              <Fact label="Application status" value={state.pharmacy.application.status} />
              <Fact label="License on application" value={state.pharmacy.application.license_number || 'Not provided'} />
              <Fact label="License state" value={state.pharmacy.application.license_state || '—'} />
            </div>
          )}
          {state.pharmacy.profile ? (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Fact label="Partner profile" value={state.pharmacy.profile.pharmacy_name || 'Fulfillment partner'} />
                <Fact label="Profile status" value={state.pharmacy.profile.status} />
                <Fact label="State license" value={state.pharmacy.profile.license_number || 'Not recorded'} />
                <Fact label="License expires" value={fmtDate(state.pharmacy.profile.license_expires_at)} />
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">Onboarding packet (§1.7)</h3>
                {state.pharmacy.packet && <PacketChecklist packet={state.pharmacy.packet} />}
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">Update the packet</h3>
                <PacketForm profile={state.pharmacy.profile} onSaved={load} />
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Your application is on file. Under the single-partner model, the onboarding packet is recorded
              on your partner profile when the platform provisions it under the partner agreement — it will
              appear here.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
