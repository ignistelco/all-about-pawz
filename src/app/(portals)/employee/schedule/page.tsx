'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Loader2, LogIn, PawPrint, Play } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Groomer schedule — the signed-in groomer's real assigned appointments from
// crm_appointments (GET /api/employee/appointments), grouped into Today and
// Upcoming, with the groomer lifecycle actions (check-in → start → complete)
// wired to PATCH /api/employee/appointments. No mock data.
// ============================================================================

interface GroomerAppointment {
  id: string;
  appointment_number: string | null;
  starts_at: string;
  ends_at: string | null;
  status: string;
  total: string | number | null;
  customer_notes: string | null;
  pet_names: string | null;
  service_names: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
}

const TZ = 'America/Chicago';

function dayKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}

function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
}

const STATUS_PRESENTATION: Record<string, { label: string; tone: string }> = {
  scheduled: { label: 'Scheduled', tone: 'bg-muted text-muted-foreground border-border' },
  confirmed: { label: 'Scheduled', tone: 'bg-muted text-muted-foreground border-border' },
  precheck: { label: 'Pre-Check', tone: 'bg-muted text-muted-foreground border-border' },
  rescheduled: { label: 'Rescheduled', tone: 'bg-muted text-muted-foreground border-border' },
  checked_in: { label: 'Checked In', tone: 'bg-warning/10 text-warning border-warning/20' },
  in_service: { label: 'In Service', tone: 'bg-primary/10 text-primary border-primary/20' },
  completed: { label: 'Completed', tone: 'bg-success/10 text-success border-success/20' },
};

// The next lifecycle action for a status, if the groomer can take one.
const NEXT_ACTION: Record<string, { action: string; label: string; icon: 'checkin' | 'start' | 'complete' }> = {
  scheduled: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  confirmed: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  precheck: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  rescheduled: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  checked_in: { action: 'in_service', label: 'Start Service', icon: 'start' },
  in_service: { action: 'complete', label: 'Complete', icon: 'complete' },
};

export default function GroomerSchedulePage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;

  const [appointments, setAppointments] = useState<GroomerAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
      setAppointments([]);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const advance = async (appt: GroomerAppointment) => {
    const next = NEXT_ACTION[appt.status];
    if (!next || !userId) return;
    setBusyId(appt.id);
    setActionError(null);
    try {
      const res = await fetch('/api/employee/appointments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointment_id: appt.id, action: next.action, user_id: userId }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Status update failed');
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Status update failed');
    } finally {
      setBusyId(null);
    }
  };

  const todayK = dayKey(new Date());
  const { today, upcoming } = useMemo(() => {
    const t: GroomerAppointment[] = [];
    const u: GroomerAppointment[] = [];
    for (const a of appointments) {
      const k = dayKey(new Date(a.starts_at));
      if (k === todayK) t.push(a);
      else if (k > todayK) u.push(a);
    }
    return { today: t, upcoming: u };
  }, [appointments, todayK]);

  const inProgress = today.filter((a) => a.status === 'in_service').length;
  const completedToday = today.filter((a) => a.status === 'completed').length;

  const renderRow = (appt: GroomerAppointment, showDay: boolean) => {
    const pres = STATUS_PRESENTATION[appt.status] || { label: appt.status, tone: 'bg-muted text-muted-foreground border-border' };
    const next = NEXT_ACTION[appt.status];
    const customer = [appt.first_name, appt.last_name].filter(Boolean).join(' ').trim();
    const ActionIcon = next?.icon === 'start' ? Play : next?.icon === 'complete' ? CheckCircle2 : LogIn;
    return (
      <div key={appt.id} className="flex items-center gap-4 p-4 hover:bg-accent/50 transition-colors">
        <div className="size-10 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
          <PawPrint className="size-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-medium text-foreground truncate">
            {appt.pet_names || 'Pet'} — {appt.service_names || 'Grooming service'}
          </p>
          <p className="text-[11px] text-muted-foreground truncate">
            {customer || 'Customer'}{appt.phone ? ` · ${appt.phone}` : ''}
            {appt.appointment_number ? ` · ${appt.appointment_number}` : ''}
          </p>
          {appt.customer_notes ? (
            <p className="text-[11px] text-muted-foreground/80 truncate">Note: {appt.customer_notes}</p>
          ) : null}
        </div>
        <div className="text-right shrink-0">
          {showDay && <p className="text-[11px] text-muted-foreground">{fmtDay(appt.starts_at)}</p>}
          <p className="text-[12px] font-medium tabular-nums text-foreground">
            {fmtTime(appt.starts_at)}{appt.ends_at ? ` – ${fmtTime(appt.ends_at)}` : ''}
          </p>
        </div>
        <span className={cn('inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase shrink-0', pres.tone)}>
          {pres.label}
        </span>
        {next && (
          <button
            onClick={() => advance(appt)}
            disabled={busyId === appt.id}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer shrink-0"
          >
            {busyId === appt.id ? <Loader2 className="size-3.5 animate-spin" /> : <ActionIcon className="size-3.5" />}
            {next.label}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">My Schedule</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Your assigned appointments — check pets in, start services, and mark grooms complete.
        </p>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Today', value: today.length, icon: Calendar, tone: 'text-primary' },
          { label: 'In Service', value: inProgress, icon: Clock, tone: 'text-warning' },
          { label: 'Completed Today', value: completedToday, icon: CheckCircle2, tone: 'text-success' },
          { label: 'Upcoming', value: upcoming.length, icon: Calendar, tone: 'text-primary' },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="bg-card border border-border rounded-xl p-4 shadow-card">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{kpi.label}</span>
                <Icon className={cn('size-4', kpi.tone)} />
              </div>
              <div className="text-2xl font-bar font-semibold tabular-nums text-foreground mt-2">{kpi.value}</div>
            </div>
          );
        })}
      </div>

      {actionError && (
        <div className="bg-destructive/10 border border-destructive/20 text-destructive rounded-xl px-4 py-3 text-[13px]">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading your schedule…
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button onClick={load} className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer">
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* Today */}
          <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-foreground">Today</span>
              <span className="text-[11px] text-muted-foreground">{today.length} appointment{today.length === 1 ? '' : 's'}</span>
            </div>
            {today.length === 0 ? (
              <p className="p-6 text-[13px] text-muted-foreground">No appointments assigned to you today.</p>
            ) : (
              <div className="divide-y divide-border">{today.map((a) => renderRow(a, false))}</div>
            )}
          </div>

          {/* Upcoming */}
          <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-foreground">Upcoming</span>
              <span className="text-[11px] text-muted-foreground">{upcoming.length} appointment{upcoming.length === 1 ? '' : 's'}</span>
            </div>
            {upcoming.length === 0 ? (
              <p className="p-6 text-[13px] text-muted-foreground">No upcoming appointments assigned to you.</p>
            ) : (
              <div className="divide-y divide-border">{upcoming.map((a) => renderRow(a, true))}</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
