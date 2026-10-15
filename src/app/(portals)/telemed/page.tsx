'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LayoutGrid, Scale, ShieldCheck, Stethoscope, UserPlus } from 'lucide-react';
import {
  TRACK_STAGE_LABELS,
  type TelemedRole,
  type TelemedSection,
  type PharmacyApplicationRow,
  type PharmacyProfileRow,
  type TrackStage,
  type VetApplicationRow,
  type VetProfileRow,
  type VeterinarianRow,
} from '@/lib/telemed/shared';

// ============================================================================
// Telemedicine portal — overview (§1.1) + your clinical console (§1.6).
//
// §1.1 is orientation copy for the network's user types. §1.6 is the
// console: who you are to this portal, resolved from your records by
// GET /api/telemed/modules, with the facts of those records — never a
// claim the client makes. Pet owners meet telemedicine in the customer
// portal (§19); this face is the partner + network side.
// ============================================================================

const ROLE_LABELS: Record<TelemedRole, string> = {
  admin: 'Platform Admin',
  vet: 'Veterinarian',
  pharmacy: 'Pharmacy Partner',
  vet_applicant: 'Vet Applicant',
  pharmacy_applicant: 'Pharmacy Applicant',
  none: 'Network Visitor',
};

const SECTION_DESCRIPTIONS: Record<string, string> = {
  overview: 'What this network is and where you stand in it.',
  join: 'Your application, your credentialing, your next step.',
  scope: 'What each state allows — the VCPR and practice rules by state.',
  desk: 'Review applicants, verify licenses, administer the pharmacy partner.',
};

const SECTION_ICONS: Record<string, React.ElementType> = {
  overview: LayoutGrid,
  join: UserPlus,
  scope: Scale,
  desk: ShieldCheck,
};

interface ModulesState {
  role: TelemedRole;
  veterinarian: VeterinarianRow | null;
  vetProfile: VetProfileRow | null;
  pharmacyProfile: PharmacyProfileRow | null;
  vetApplication: VetApplicationRow | null;
  pharmacyApplication: PharmacyApplicationRow | null;
  vetStage: TrackStage;
  pharmacyStage: TrackStage;
  sections: TelemedSection[];
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm text-foreground">{value || '—'}</p>
    </div>
  );
}

export default function TelemedOverviewPage() {
  const [state, setState] = useState<ModulesState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/telemed/modules', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('load'))))
      .then((d) => setState(d as ModulesState))
      .catch(() => setError('Your telemedicine portal state could not be loaded.'));
  }, []);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Stethoscope className="size-6" /> Telemedicine
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          One portal for veterinarians, pharmacies, pet owners, and the platform team.
        </p>
      </div>

      {/* §1.1 — overview for veterinarians and pharmacies */}
      <section className="rounded-lg border bg-card p-5 space-y-3">
        <h2 className="text-base font-semibold text-foreground">How the network works</h2>
        <div className="grid gap-4 md:grid-cols-3 text-sm text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">Veterinarians join and are credentialed. </span>
            A vet applies, the platform verifies licensure state by state, and an activated vet takes
            consults from pet owners near them — the system routes by the owner&apos;s area and the
            vet&apos;s licensed states.
          </p>
          <p>
            <span className="font-medium text-foreground">Triage hands off; it doesn&apos;t diagnose. </span>
            Pawzsly tele-triage collects symptoms and passes them to the veterinarian at intake. The
            veterinarian makes the clinical call — in a crisis, the urgency score routes the owner to
            an emergency vet in person, not to a video visit.
          </p>
          <p>
            <span className="font-medium text-foreground">One pharmacy fulfillment partner. </span>
            Prescriptions go to the network&apos;s single national fulfillment partner — the vet sends
            the prescription and the partner ships it to the owner overnight. There is no pharmacy
            marketplace to join; the partner operates under one agreement.
          </p>
        </div>
      </section>

      {/* §1.6 — your clinical console overview */}
      <section className="rounded-lg border bg-card p-5 space-y-4">
        <h2 className="text-base font-semibold text-foreground">Your console</h2>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!state && !error && <p className="text-sm text-muted-foreground">Loading your records…</p>}
        {state && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Fact label="You are signed in as" value={ROLE_LABELS[state.role]} />
              {state.veterinarian && (
                <>
                  <Fact
                    label="Roster record"
                    value={state.veterinarian.display_name || `${state.veterinarian.first_name} ${state.veterinarian.last_name}`}
                  />
                  <Fact label="Credential" value={state.veterinarian.credential_status} />
                  <Fact label="Roster status" value={state.veterinarian.status} />
                </>
              )}
              {state.vetApplication && !state.veterinarian && (
                <>
                  <Fact label="Vet application" value={state.vetApplication.practice_name} />
                  <Fact label="Track stage" value={TRACK_STAGE_LABELS[state.vetStage]} />
                  <Fact label="Application status" value={state.vetApplication.status} />
                </>
              )}
              {state.pharmacyProfile && (
                <>
                  <Fact label="Partner profile" value={state.pharmacyProfile.pharmacy_name || 'Fulfillment partner'} />
                  <Fact label="Profile status" value={state.pharmacyProfile.status} />
                  <Fact label="State license" value={state.pharmacyProfile.license_number || 'Not recorded'} />
                </>
              )}
              {state.pharmacyApplication && !state.pharmacyProfile && (
                <>
                  <Fact label="Pharmacy application" value={state.pharmacyApplication.pharmacy_name} />
                  <Fact label="Track stage" value={TRACK_STAGE_LABELS[state.pharmacyStage]} />
                  <Fact label="Application status" value={state.pharmacyApplication.status} />
                </>
              )}
              {state.role === 'none' && (
                <Fact label="Network status" value="You have not joined the network yet" />
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {state.role === 'admin' &&
                'You administer this portal: the credentialing desk holds every applicant, license verification, and the fulfillment partner record.'}
              {state.role === 'vet' &&
                'Your roster record is the network\u2019s source of truth for your credential. Keep your licenses current — consult routing follows them.'}
              {state.role === 'vet_applicant' &&
                'Your join track shows exactly where your application stands and what happens next.'}
              {state.role === 'pharmacy' &&
                'Your partner profile carries the §1.7 packet — license, DEA, Vet-VIPPS, insurance, W-9 — that the platform holds under the partner agreement.'}
              {state.role === 'pharmacy_applicant' &&
                'Your application is on file. Fulfillment runs through the single partner agreement, so onboarding completes when the platform provisions your partner profile.'}
              {state.role === 'none' &&
                'Start on the Join the Network page — veterinarians apply there; pharmacy fulfillment is by partner agreement.'}
            </p>
          </div>
        )}
      </section>

      {/* Sections */}
      {state && (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {state.sections
            .filter((s) => s.key !== 'overview')
            .map((s) => {
              const Icon = SECTION_ICONS[s.key] || LayoutGrid;
              return (
                <Link
                  key={s.key}
                  href={s.href}
                  className="rounded-lg border bg-card p-5 hover:bg-accent/50 transition-colors group"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Icon className="size-4" /> {s.label}
                    <ArrowRight className="size-4 ml-auto text-muted-foreground group-hover:translate-x-0.5 transition-transform" />
                  </span>
                  <span className="block mt-1.5 text-sm text-muted-foreground">
                    {SECTION_DESCRIPTIONS[s.key] || ''}
                  </span>
                </Link>
              );
            })}
        </section>
      )}
    </div>
  );
}
