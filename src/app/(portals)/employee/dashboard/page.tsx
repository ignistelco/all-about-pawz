'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Calendar, CheckCircle2, Clock, Loader2, PawPrint, ArrowRight, Receipt } from 'lucide-react';
import Link from 'next/link';
import { useAppStore } from '@/lib/store';
import { ClockWidget } from '@/components/pawz/employee/ClockWidget';
import { ModuleDoorRows, moduleDoors } from '@/components/pawz/employee/ModuleDoors';
import { cn } from '@/lib/utils';

// ============================================================================
// Employee dashboard — real data only: GET /api/employee/appointments
// (own assignments, ownership enforced server-side) drives every number
// and row here, and the time clock writes crm_staff_time_clock_entries.
// (Replaces the previous store-backed mock dashboard.)
// ============================================================================

interface GroomerAppointment {
  id: string;
  starts_at: string;
  status: string;
  pet_names: string | null;
  service_names: string | null;
  first_name: string | null;
  last_name: string | null;
}

const TZ = 'America/Chicago';
const dayKey = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });

const STATUS_TONE: Record<string, string> = {
  in_service: 'bg-primary/10 text-primary border-primary/20',
  checked_in: 'bg-warning/10 text-warning border-warning/20',
  hold: 'bg-warning/10 text-warning border-warning/20',
  completed: 'bg-success/10 text-success border-success/20',
};
const STATUS_LABEL: Record<string, string> = {
  in_service: 'In Service',
  checked_in: 'Checked In',
  hold: 'On Hold',
  completed: 'Completed',
};

interface MyModule { code: string; label: string; accessLevel: string }

export default function GroomerDashboardPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [appointments, setAppointments] = useState<GroomerAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modules, setModules] = useState<MyModule[]>([]);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch(`/api/employee/modules?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { modules: [] }))
      .then((j) => { if (alive) setModules(Array.isArray(j.modules) ? j.modules : []); })
      .catch(() => { if (alive) setModules([]); });
    return () => { alive = false; };
  }, [userId]);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/employee/appointments?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load appointments');
      setAppointments(Array.isArray(j.appointments) ? j.appointments : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load appointments');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const todayK = dayKey(new Date());
  const today = useMemo(
    () => appointments.filter((a) => dayKey(new Date(a.starts_at)) === todayK),
    [appointments, todayK],
  );
  const inService = today.filter((a) => a.status === 'in_service').length;
  const completedToday = today.filter((a) => a.status === 'completed').length;
  const upcoming = appointments.filter((a) => dayKey(new Date(a.starts_at)) > todayK).length;
  // Same actionable set the schedule's NEXT_ACTION map offers Check In
  // for (plus mid-service states) — 'assigned' / 'waiting_checkin' /
  // 'deposit_paid' appointments are workable and must count as next up.
  const nextUp = today.find((a) => ['scheduled', 'confirmed', 'checked_in', 'in_service', 'hold', 'precheck', 'rescheduled', 'assigned', 'waiting_checkin', 'deposit_paid'].includes(a.status));

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">
          Welcome back{currentUser?.name ? `, ${String(currentUser.name).split(' ')[0]}` : ''}
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">Your day at the salon, from your real assignments.</p>
      </div>

      <div className="bg-card border border-border rounded-xl p-4 shadow-card">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-3">Time clock</h2>
        <ClockWidget userId={userId} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Today', value: today.length, icon: Calendar, tone: 'text-primary' },
          { label: 'In Service Now', value: inService, icon: Clock, tone: 'text-warning' },
          { label: 'Completed Today', value: completedToday, icon: CheckCircle2, tone: 'text-success' },
          { label: 'Upcoming Days', value: upcoming, icon: PawPrint, tone: 'text-primary' },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="bg-card border border-border rounded-xl p-4 shadow-card">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{kpi.label}</span>
                <Icon className={cn('size-4', kpi.tone)} />
              </div>
              <div className="text-2xl font-bar font-semibold tabular-nums text-foreground mt-2">
                {loading ? '—' : kpi.value}
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between">
          <span className="text-[13px] font-medium text-foreground">Today’s appointments</span>
          <Link
            href="/employee/schedule"
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:text-primary/80"
          >
            Open my schedule <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {loading ? (
          <p className="p-6 text-[13px] text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" /> Loading your appointments…
          </p>
        ) : error ? (
          <p className="p-6 text-[13px] text-destructive">{error}</p>
        ) : today.length === 0 ? (
          <p className="p-6 text-[13px] text-muted-foreground">No appointments assigned to you today.</p>
        ) : (
          <div className="divide-y divide-border">
            {today.map((a) => (
              <div key={a.id} className="flex items-center gap-4 px-4 py-3">
                <div className="size-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                  <PawPrint className="size-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-foreground truncate">
                    {a.pet_names || 'Pet'} — {a.service_names || 'Grooming service'}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {[a.first_name, a.last_name].filter(Boolean).join(' ') || 'Customer'}
                  </p>
                </div>
                <span className="text-[12px] font-medium tabular-nums text-foreground">{fmtTime(a.starts_at)}</span>
                <span
                  className={cn(
                    'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase',
                    STATUS_TONE[a.status] || 'bg-muted text-muted-foreground border-border',
                  )}
                >
                  {STATUS_LABEL[a.status] || a.status.replace(/_/g, ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between">
          <span className="text-[13px] font-medium text-foreground">My modules</span>
          {moduleDoors(modules).length > 0 && (
            <Link
              href="/employee/modules"
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:text-primary/80"
            >
              All my modules <ArrowRight className="size-3.5" />
            </Link>
          )}
        </div>
        {modules.length === 0 ? (
          <p className="p-6 text-[13px] text-muted-foreground">
            Your portal covers your station tools. Areas management assigns to you — customers,
            invoices, inventory, and more — appear here as regular pages in your portal.
          </p>
        ) : moduleDoors(modules).length === 0 ? (
          <p className="p-6 text-[13px] text-muted-foreground">
            The areas assigned to you don’t have pages in the portal yet — they’ll appear here as
            regular pages as they’re added.
          </p>
        ) : (
          <ModuleDoorRows modules={modules} />
        )}
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <div className="bg-muted/40 border-b border-border px-4 py-2.5">
          <span className="text-[13px] font-medium text-foreground">Shop floor</span>
        </div>
        <div className="p-4 flex flex-wrap gap-2">
          {/* Orders rides under the Inventory grant (Sunny, folded
              2026-10-14): like every granted surface in this portal it
              is hidden until granted — the grant view above
              (GET /api/employee/modules) is the source (the 'inventory'
              entry), and /api/employee/orders enforces it server-side. */}
          {modules.some((m) => m.code === 'inventory') && (
            <Link
              href="/employee/orders"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-background text-[12px] font-medium text-foreground hover:border-primary/40 hover:text-primary transition-colors"
            >
              <Receipt className="size-3.5" /> Orders — shop order queue
              <ArrowRight className="size-3.5" />
            </Link>
          )}
          <Link
            href="/employee/notifications"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-background text-[12px] font-medium text-foreground hover:border-primary/40 hover:text-primary transition-colors"
          >
            <Bell className="size-3.5" /> Notifications
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>

      {nextUp && (
        <p className="text-[12px] text-muted-foreground">
          Next up: {nextUp.pet_names || 'Pet'} at {fmtTime(nextUp.starts_at)} — work it from{' '}
          <Link href="/employee/schedule" className="font-semibold text-primary hover:text-primary/80">My Schedule</Link>.
        </p>
      )}
    </div>
  );
}
