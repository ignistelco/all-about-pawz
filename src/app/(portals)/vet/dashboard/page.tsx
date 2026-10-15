'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, ShieldAlert, KeyRound } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { TELEMED_SECTIONS, type TelemedRole, type TelemedSurfaceDef } from '@/lib/telemed/surfaces';
import { TelemedSurface } from '@/components/pawz/telemed/TelemedSurface';

// ============================================================================
// Telemedicine dashboard — the portal's home.
// Shows only what the database holds for this user: their partner
// profile record (vet_profiles / pharmacy_profiles), their assigned
// action permissions (portal_action_permissions), and the section
// shelf their role opens. Nothing here is invented — an unprovisioned
// or unreviewed account sees that state stated plainly.
// ============================================================================

const VET_PROFILE_SURFACE: TelemedSurfaceDef = {
  table: 'vet_profiles',
  title: 'Veterinarian profile',
  description:
    'Your portal profile record: license on file, specialty, and the clinic you practice under.',
  columns: [
    { label: 'License', key: 'license_number' },
    { label: 'State', key: 'license_state' },
    { label: 'Expires', key: 'license_expires_at' },
    { label: 'Specialty', key: 'specialty' },
    { label: 'Clinic', key: 'clinic_name' },
    { label: 'Status', key: 'status' },
  ],
};

const PHARMACY_PROFILE_SURFACE: TelemedSurfaceDef = {
  table: 'pharmacy_profiles',
  title: 'Pharmacy profile',
  description:
    'Your portal profile record stands in the Pharmacy section; this card mirrors the same live table for the dashboard.',
  columns: [
    { label: 'Pharmacy', key: 'pharmacy_name' },
    { label: 'License', key: 'license_number' },
    { label: 'State', key: 'license_state' },
    { label: 'Expires', key: 'license_expires_at' },
    { label: 'Status', key: 'status' },
  ],
};

interface ModulesPayload {
  role: string;
  profile: Record<string, unknown> | null;
  modules: { key: string; level: string }[];
  actions: { key: string; allowed: boolean }[];
}

export default function VetDashboardPage() {
  const { currentUser } = useAppStore();
  const [data, setData] = useState<ModulesPayload | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/vet/modules', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive) {
          setData(j);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const role: TelemedRole | 'admin' =
    data?.role === 'pharmacy' ? 'pharmacy' : data?.role === 'admin' ? 'admin' : 'vet';
  const sections = TELEMED_SECTIONS.filter((s) => role === 'admin' || s.roles.includes(role as TelemedRole));
  const profile = data?.profile || null;

  return (
    <div className="p-4 sm:p-6 space-y-8 max-w-6xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Telemedicine Dashboard</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Welcome{currentUser?.name ? `, ${currentUser.name}` : ''}. Everything on this page is read from your
          real platform records — no placeholder numbers.
        </p>
      </div>

      {/* Profile state — the onboarding model: a provisioned account gets
          a shell; visibility and action rights follow admin review. */}
      <div className="border border-border rounded-lg bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2">
          {profile ? (
            <ShieldCheck className="size-4 text-[#007C7D]" />
          ) : (
            <ShieldAlert className="size-4 text-muted-foreground" />
          )}
          <h2 className="text-[15px] font-semibold text-foreground">Partner profile</h2>
        </div>
        {!loaded ? (
          <p className="text-[13px] text-muted-foreground mt-2">Loading your profile record…</p>
        ) : profile ? (
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
            {Object.entries(profile).map(([k, v]) => (
              <div key={k}>
                <dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {k.replace(/_/g, ' ')}
                </dt>
                <dd className="text-[13px] font-medium text-foreground">
                  {v === null || v === undefined ? '—' : typeof v === 'boolean' ? (v ? 'On file' : 'Not on file') : String(v)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-[13px] text-muted-foreground mt-2">
            No {role === 'pharmacy' ? 'pharmacy' : 'veterinarian'} profile record is attached to this account yet.
            Profiles are created when admin reviews and approves your partner application — until then this
            shell has no visibility into patient data, by design.
          </p>
        )}
      </div>

      {/* Action permissions — the gates as actually assigned. */}
      <div className="border border-border rounded-lg bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <KeyRound className="size-4 text-[#007C7D]" />
          <h2 className="text-[15px] font-semibold text-foreground">Your action permissions</h2>
        </div>
        {data && data.actions.length > 0 ? (
          <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {data.actions.map((a) => (
              <li
                key={a.key}
                className="flex items-center justify-between rounded-md border border-border px-3 py-2"
              >
                <span className="font-mono text-[12px] text-foreground">{a.key}</span>
                <span
                  className={
                    a.allowed
                      ? 'text-[10px] font-bold uppercase tracking-wider text-[#007C7D]'
                      : 'text-[10px] font-bold uppercase tracking-wider text-muted-foreground'
                  }
                >
                  {a.allowed ? 'Granted' : 'Not granted'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted-foreground mt-2">
            No action permissions are assigned to this account yet. Actions such as starting a telemedicine
            session or forwarding a prescription are granted by an admin in Settings → Users — ungranted
            means denied.
          </p>
        )}
      </div>

      {/* Section shelf */}
      <div>
        <h2 className="text-[15px] font-semibold text-foreground mb-3">Sections</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sections.map((s) => (
            <Link
              key={s.slug}
              href={`/vet/${s.slug}`}
              className="border border-border rounded-lg bg-card p-4 hover:border-[#007C7D]/40 transition-colors"
            >
              <p className="text-[14px] font-semibold text-foreground">{s.label}</p>
              <p className="text-[12px] text-muted-foreground mt-1 leading-relaxed">{s.blurb}</p>
              <p className="text-[11px] font-medium text-[#007C7D] mt-2">
                {s.surfaces.length} surface{s.surfaces.length === 1 ? '' : 's'} →
              </p>
            </Link>
          ))}
        </div>
      </div>

      {role !== 'admin' && (
        <TelemedSurface
          section={role === 'pharmacy' ? 'pharmacy' : 'dashboard'}
          surface={role === 'pharmacy' ? PHARMACY_PROFILE_SURFACE : VET_PROFILE_SURFACE}
        />
      )}
    </div>
  );
}
