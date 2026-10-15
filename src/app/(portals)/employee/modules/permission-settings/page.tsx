'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, KeyRound, Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Permission Settings — §7.13 as a scoped surface INSIDE the employee
// portal (Sunny, 2026-10-14). The person's own picture of their
// access: the station tools that are always part of their portal, and
// each assignable area with the level they hold in it — read, write,
// or full — plus who assigned it and when, where the grant store
// carries that. READ-ONLY: assignments are set by management in each
// person's role; this page shows them and cannot change them, and
// there is no request button because no request store exists behind
// one. From GET /api/employee/modules/permission-settings, which
// selects only the caller's own staff row and grant rows.
// ============================================================================

interface NativeItem {
  code: string;
  label: string;
}

interface ModuleState {
  code: string;
  label: string;
  href: string | null;
  assigned: boolean;
  storedLevel: string | null;
  effectiveLevel: string;
  grantedAt: string | null;
  grantedByName: string | null;
}

interface PictureData {
  staff: { id: string; name: string | null; role: string | null };
  ownerRole: boolean;
  nativeShell: NativeItem[];
  modules: ModuleState[];
}

const LEVEL_LABEL: Record<string, string> = {
  read: 'Read',
  write: 'Write',
  full: 'Full access',
  none: 'Not assigned',
};

const fmtDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

function LevelChip({ level }: { level: string }) {
  const assigned = level !== 'none';
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[12px] font-medium',
        assigned
          ? 'border-primary/20 bg-primary/10 text-primary'
          : 'border-border bg-muted/50 text-muted-foreground',
      )}
    >
      {LEVEL_LABEL[level] ?? level}
    </span>
  );
}

export default function EmployeePermissionSettingsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [data, setData] = useState<PictureData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noStaff, setNoStaff] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch(`/api/employee/modules/permission-settings?user_id=${encodeURIComponent(userId)}`, {
      cache: 'no-store',
    })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (!alive) return;
        if (res.status === 403) {
          setNoStaff(true);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load your permissions');
        setData(j as PictureData);
      })
      .catch((e: any) => {
        if (alive) setError(e.message || 'Failed to load your permissions');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  if (noStaff) {
    return (
      <div className="mx-auto w-full max-w-[1600px] bg-background p-6 md:p-8">
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <KeyRound className="mx-auto size-8 text-muted-foreground" />
          <h1 className="font-bar mt-3 text-xl font-semibold text-foreground">
            Permission Settings
          </h1>
          <p className="mx-auto mt-2 max-w-md text-[13px] text-muted-foreground">
            There&rsquo;s no staff record for you at this shop, so there are no permissions to
            show. Management can add your staff record from the admin side.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
          <KeyRound className="size-6" /> Permission Settings
        </h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
          What you can open in this portal, and the level you hold in each area. Management sets
          the areas in each person&rsquo;s role — this page shows yours and doesn&rsquo;t change
          them. Levels: <strong className="text-foreground">Read</strong> — you can look, not
          change. <strong className="text-foreground">Write</strong> — you can look and update.{' '}
          <strong className="text-foreground">Full access</strong> — everything in that area.
        </p>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading your permissions…
        </p>
      ) : error ? (
        <div className="rounded-xl border border-border bg-card p-6 text-[13px] text-muted-foreground">
          {error}
        </div>
      ) : data ? (
        <>
          {data.ownerRole ? (
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-[13px] text-foreground">
              Your role is <strong>owner</strong> — every area below is at full access for you,
              whether or not a separate assignment row exists.
            </div>
          ) : null}

          <section className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-[14px] font-semibold text-foreground">Your station tools</h2>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                Always part of your portal — these aren&rsquo;t assignments.
              </p>
            </div>
            <div className="divide-y divide-border">
              {data.nativeShell.map((n) => (
                <div key={n.code} className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-[13px] text-foreground">{n.label}</span>
                  <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[12px] font-medium text-muted-foreground">
                    Always
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-[14px] font-semibold text-foreground">Assigned areas</h2>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                The areas management can assign to a person&rsquo;s role, with the level you
                hold in each.
              </p>
            </div>
            <div className="divide-y divide-border">
              {data.modules.map((m) => {
                const meta =
                  m.grantedAt || m.grantedByName
                    ? `Assigned${m.grantedByName ? ` by ${m.grantedByName}` : ''}${
                        m.grantedAt ? ` · ${fmtDate(m.grantedAt)}` : ''
                      }`
                    : data.ownerRole && m.effectiveLevel === 'full'
                      ? 'Full access through your owner role'
                      : null;
                const row = (
                  <>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-foreground">{m.label}</div>
                      {meta ? (
                        <div className="mt-0.5 text-[12px] text-muted-foreground">{meta}</div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <LevelChip level={m.effectiveLevel} />
                      {m.assigned && m.href ? (
                        <ArrowRight className="size-4 text-muted-foreground" />
                      ) : null}
                    </div>
                  </>
                );
                return m.assigned && m.href ? (
                  <Link
                    key={m.code}
                    href={m.href}
                    className="flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-muted/40"
                  >
                    {row}
                  </Link>
                ) : (
                  <div
                    key={m.code}
                    className="flex items-center justify-between gap-4 px-4 py-3"
                  >
                    {row}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
