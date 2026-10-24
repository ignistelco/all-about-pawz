'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Building2,
  Search,
  Stethoscope,
  Phone,
  Globe,
  Siren,
  Clock,
  CalendarPlus,
  MapPin,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// Vet discovery & search — §19.1. Two real directories, never blurred:
//   Telemedicine vets (veterinarians) — bookable for a video consult.
//   Local practices (vet_referrals)    — the referral directory: in-person
//                                        care, emergency hospitals, 24hr.
// Filters run against the API (server-side predicates); the state/region
// options are derived from the rows actually returned — a filter with no
// data behind it is never offered. Specialty data exists on the roster
// rows; referral practices carry none today, so no specialty filter is
// shown for them (nothing real to filter by).
//
// §10.1 emergency intent: Pawzsly's crisis routing lands a high-urgency
// triage outcome here as ?intent=emergency. The surface honors it — the
// local-practices section leads the page, the API orders emergency /
// 24hr practices first and nearest first when the visitor shares their
// location (browser geolocation, the shop's existing pattern), and a
// banner says plainly which ordering is in effect. Distances come from
// the directory's own coordinates; listings without coordinates show
// none, and the banner says that too — nothing is estimated.
// ============================================================================

interface Practice {
  id: string;
  practiceName: string;
  city: string;
  state: string;
  zip: string | null;
  region: string;
  phone: string | null;
  website: string | null;
  isEmergency: boolean;
  is24hr: boolean;
  specialties: string[];
  hoursSummary: string | null;
  distanceMiles: number | null;
}

interface Vet {
  id: string;
  displayName: string;
  specialties: string[];
  credentialStatus: string;
}

const regionLabel = (r: string) =>
  r.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function VetDirectoryPageInner() {
  const searchParams = useSearchParams();
  const intentEmergency = searchParams.get('intent') === 'emergency';
  const [practices, setPractices] = useState<Practice[]>([]);
  const [vets, setVets] = useState<Vet[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [zipCode, setZipCode] = useState('');
  const [state, setState] = useState('');
  const [region, setRegion] = useState('');
  const [emergency, setEmergency] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locStatus, setLocStatus] = useState<'asking' | 'on' | 'off' | null>(null);

  useEffect(() => {
    fetch('/api/customer/telemedicine/vets', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { vets: [] }))
      .then((d) => setVets(Array.isArray(d.vets) ? d.vets : []))
      .catch(() => setVets([]));
  }, []);

  // Emergency arrivals: ask for the visitor's location once, the same
  // geolocation call the shop's delivery estimate uses. Distance sorting
  // is only ever claimed when it succeeds — denial leaves the honest
  // emergency-first ordering and the banner says so.
  useEffect(() => {
    if (!intentEmergency) return;
    if (!navigator.geolocation) {
      setLocStatus('off');
      return;
    }
    setLocStatus('asking');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocStatus('on');
      },
      () => setLocStatus('off'),
      { timeout: 8000, maximumAge: 600_000 },
    );
  }, [intentEmergency]);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (/^\d{5}$/.test(zipCode.trim())) params.set('zip', zipCode.trim());
    if (state) params.set('state', state);
    if (region) params.set('region', region);
    if (emergency) params.set('emergency', '1');
    if (intentEmergency) params.set('intent', 'emergency');
    if (intentEmergency && coords) {
      params.set('lat', String(coords.lat));
      params.set('lng', String(coords.lng));
    }
    fetch(`/api/customer/telemedicine/directory?${params.toString()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { practices: [] }))
      .then((d) => setPractices(Array.isArray(d.practices) ? d.practices : []))
      .catch(() => setPractices([]))
      .finally(() => setLoading(false));
  }, [q, zipCode, state, region, emergency, intentEmergency, coords]);

  const stateOptions = useMemo(
    () => Array.from(new Set(practices.map((p) => p.state))).sort(),
    [practices],
  );
  const regionOptions = useMemo(
    () => Array.from(new Set(practices.map((p) => p.region))).sort(),
    [practices],
  );

  const anyDistance = useMemo(
    () => practices.some((p) => p.distanceMiles != null),
    [practices],
  );

  const emergencyBanner = intentEmergency ? (
    <div className="border border-destructive/40 bg-destructive/10 rounded-xl p-4 flex gap-3">
      <Siren className="size-5 shrink-0 text-destructive mt-0.5" />
      <div className="text-[13px]">
        <p className="font-semibold text-destructive">Emergency care — in person</p>
        <p className="mt-1">
          You were sent here from Pawzsly tele-triage with a high urgency score. At that
          level the right route is an in-person emergency practice, not a video visit —
          the practices below take emergency cases. If your pet is in immediate danger,
          call the practice as you go.
        </p>
        <p className="text-muted-foreground mt-1.5 inline-flex items-center gap-1">
          <MapPin className="size-3.5" />
          {locStatus === 'on' && anyDistance
            ? 'Sorted by distance from your location, emergency practices first.'
            : locStatus === 'on'
              ? 'Emergency practices are listed first. Distances aren’t available for these listings yet, so within each group they’re ordered by name.'
              : locStatus === 'asking'
                ? 'Getting your location to sort by distance…'
                : 'Location is off — emergency practices are listed first. Turn on location to sort by distance.'}
        </p>
      </div>
    </div>
  ) : null;

  const vetsSection = (
    <div className="bg-card border border-border rounded-xl shadow-card">
      <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
        <h2 className="font-bar text-[15px] font-semibold flex items-center gap-2">
          <Stethoscope className="size-4" /> Telemedicine vets
        </h2>
        <Link
          href="/customer/health/telemedicine/book?mode=book"
          className="text-[12px] font-medium text-primary hover:underline inline-flex items-center gap-1"
        >
          <CalendarPlus className="size-3.5" /> Book a doctor
        </Link>
      </div>
      {vets.length === 0 ? (
        <div className="px-5 py-6 text-[13px] text-muted-foreground">
          No telemedicine vets are on the roster yet.{' '}
          <Link href="/customer/health/telemedicine/book?mode=request" className="text-primary hover:underline">
            Request a doc
          </Link>{' '}
          and the platform will match a vet to your pet when one is available.
        </div>
      ) : (
        <div className="divide-y divide-border">
          {vets.map((v) => (
            <div key={v.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[13px] font-medium">Dr. {v.displayName}</p>
                <p className="text-[11px] text-muted-foreground">
                  {v.specialties.length ? v.specialties.join(' · ') : 'General practice'}
                </p>
              </div>
              <span className="inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-muted text-muted-foreground border-border">
                {v.credentialStatus.replace(/_/g, ' ')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const practicesSection = (
    <div className="space-y-3">
      <h2 className="font-bar text-[15px] font-semibold">Local practices</h2>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by practice name or city…"
            className="w-full h-10 rounded-md border border-border bg-background pl-9 pr-3 text-[13px]"
          />
        </div>
        <input
          value={zipCode}
          onChange={(e) => setZipCode(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
          placeholder="ZIP code"
          inputMode="numeric"
          aria-label="ZIP code — show practices near you, nearest first"
          className="h-10 w-28 rounded-md border border-border bg-background px-3 text-[13px]"
        />
        <select
          value={state}
          onChange={(e) => setState(e.target.value)}
          className="h-10 rounded-md border border-border bg-background px-3 text-[13px]"
        >
          <option value="">All states</option>
          {stateOptions.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          className="h-10 rounded-md border border-border bg-background px-3 text-[13px]"
        >
          <option value="">All areas</option>
          {regionOptions.map((r) => (
            <option key={r} value={r}>{regionLabel(r)}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setEmergency(!emergency)}
          className={cn(
            'h-10 px-3 rounded-md border text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors',
            emergency
              ? 'bg-destructive text-destructive-foreground border-destructive'
              : 'bg-card border-border hover:border-destructive/40',
          )}
        >
          <Siren className="size-4" /> Emergency only
        </button>
      </div>

      {/^\d{5}$/.test(zipCode.trim()) && !loading && practices.length > 0 && (
        <p className="text-[13px] text-muted-foreground inline-flex items-center gap-1">
          <MapPin className="size-3.5" />
          Practices near ZIP {zipCode.trim()}, nearest first.
        </p>
      )}

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading practices…</p>
      ) : practices.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
          <Building2 className="size-8 mx-auto text-muted-foreground/50" />
          <p className="text-[14px] font-medium mt-3">No practices match</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            {/^\d{5}$/.test(zipCode.trim())
              ? `No listed practices near ZIP ${zipCode.trim()} yet — clear the ZIP to see every practice in the directory.`
              : 'Try a different search — or clear the filters to see every practice in the directory.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {practices.map((p) => (
            <div key={p.id} className="bg-card border border-border rounded-xl shadow-card p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[13px] font-semibold leading-snug">{p.practiceName}</p>
                <div className="flex gap-1 shrink-0">
                  {p.isEmergency && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-destructive/10 text-destructive border-destructive/20 uppercase">
                      <Siren className="size-3" /> Emergency
                    </span>
                  )}
                  {p.is24hr && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-primary/10 text-primary border-primary/20 uppercase">
                      <Clock className="size-3" /> 24 hrs
                    </span>
                  )}
                </div>
              </div>
              <p className="text-[12px] text-muted-foreground mt-1">
                {p.city}, {p.state}
                {p.zip ? ` ${p.zip}` : ''} · {regionLabel(p.region)}
                {p.distanceMiles != null ? ` · ≈ ${p.distanceMiles.toFixed(1)} mi away` : ''}
              </p>
              {p.specialties.length > 0 && (
                <p className="text-[12px] text-muted-foreground">{p.specialties.join(' · ')}</p>
              )}
              {p.hoursSummary && (
                <p className="text-[12px] text-muted-foreground">{p.hoursSummary}</p>
              )}
              <div className="flex gap-4 mt-2.5 text-[12px]">
                {p.phone && (
                  <a href={`tel:${p.phone.replace(/[^0-9+]/g, '')}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                    <Phone className="size-3.5" /> {p.phone}
                  </a>
                )}
                {p.website && (
                  <a
                    href={p.website.startsWith('http') ? p.website : `https://${p.website}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    <Globe className="size-3.5" /> Website
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        These are independent local practices in the referral directory — for in-person and
        emergency care. Telemedicine consults are booked with the telemedicine vets on this page.
      </p>
    </div>
  );

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Building2 className="size-5" /> Find a vet
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Telemedicine vets you can book, and local practices for in-person and emergency care.
        </p>
      </div>

      {emergencyBanner}

      {/* Emergency arrivals meet the in-person practices first (§10.1);
          everyone else meets the bookable roster first, as before. */}
      {intentEmergency ? (
        <>
          {practicesSection}
          {vetsSection}
        </>
      ) : (
        <>
          {vetsSection}
          {practicesSection}
        </>
      )}
    </div>
  );
}

export default function VetDirectoryPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[13px] text-muted-foreground">Loading…</div>}>
      <VetDirectoryPageInner />
    </Suspense>
  );
}
