'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar, Camera, CheckCircle2, ChevronLeft, ChevronRight, Clock, Loader2, LogIn, Pause, PawPrint, Play,
  Send, ShoppingBag, StickyNote, X,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Employee schedule — SA-128 (View Schedule) + the A.11.2 appointment
// actions, all against real APIs:
//   views      Calendar (Month / Week grid, tree §2.1) / Today / Tomorrow /
//              This Week / This Month / By Hour over
//              GET /api/employee/appointments (own assignments only)
//   shifts     My Shifts roster — GET /api/employee/shifts (crm_staff_shifts)
//   SA-26      check-in → start → complete, hold / resume — PATCH
//              /api/employee/appointments (status history written server-side)
//   sub-steps  Wash / Trimming / Nails / Notes checklist — PATCH action
//              'sub_step' (recorded as status-history steps, B.7.3)
//   SA-131     Release to Front Desk — PATCH action 'release' (stamps
//              pickup_notification_sent_at once the groom is complete)
//   tree 4.2.7  Images Sent — PATCH action 'send_images' (publishes the
//              appointment's grooming photos to the customer's gallery)
//   tree 4.2.10 Thank You Note & Images Sent — PATCH action
//              'send_thank_you' (standalone Resend thank-you email;
//              records only when the send lands)
//   SA-09      Add Groomer Notes — POST /api/employee/notes (crm_notes)
//   SA-129     Upload Images — POST /api/employee/photos (grooming-photos
//              bucket + crm_grooming_photos)
//   SA-130     Recommend Products — POST /api/employee/recommendations
//              (crm_product_recommendations, catalog search via
//              /api/employee/products)
// No mock data anywhere on this page.
// ============================================================================

interface GroomerAppointment {
  id: string;
  appointment_number: string | null;
  starts_at: string;
  ends_at: string | null;
  status: string;
  pickup_notification_sent_at: string | null;
  total: string | number | null;
  customer_notes: string | null;
  pet_names: string | null;
  service_names: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  sub_steps_done: string[];
}

interface MyShift {
  id: string;
  shift_date: string;
  starts_at: string;
  ends_at: string;
  status: string;
  role: string | null;
  location_name: string | null;
}

// The grooming sub-step checklist (B.7.3) — recorded server-side as
// status-history steps while the groom is in service.
const SUB_STEP_BUTTONS: { step: string; label: string }[] = [
  { step: 'wash_complete', label: 'Wash Complete' },
  { step: 'trimming_in_progress', label: 'Trimming In Progress' },
  { step: 'nails_complete', label: 'Nails Manicure Completed' },
  { step: 'notes_complete', label: 'Groomer Notes Completed' },
];

// Message steps (tree 4.2.7 / 4.2.10) — their done state reads back from
// the same status-history labels (sub_steps_done), keyed by these labels.
const IMAGES_SENT_LABEL = 'Images Sent';
const THANK_YOU_LABEL = 'Thank You Note & Images Sent';

const TZ = 'America/Chicago';

function dayKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function addDays(key: string, n: number): string {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}

function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
}

function hourLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric' });
}

// Calendar-grid helpers (§2.1) — all arithmetic on dayKeys, the same
// Chicago-day bucketing the window views use.
function keyWeekday(key: string): number {
  return new Date(`${key}T12:00:00`).getDay();
}

function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-01`;
}

function monthLabel(key: string): string {
  return new Date(`${key.slice(0, 7)}-15T17:00:00Z`).toLocaleDateString('en-US', {
    timeZone: TZ, month: 'long', year: 'numeric',
  });
}

function fmtKeyDay(key: string): string {
  return new Date(`${key}T17:00:00Z`).toLocaleDateString('en-US', {
    timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric',
  });
}

const WEEKDAY_HEADS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const STATUS_PRESENTATION: Record<string, { label: string; tone: string }> = {
  scheduled: { label: 'Scheduled', tone: 'bg-muted text-muted-foreground border-border' },
  confirmed: { label: 'Scheduled', tone: 'bg-muted text-muted-foreground border-border' },
  precheck: { label: 'Pre-Check', tone: 'bg-muted text-muted-foreground border-border' },
  rescheduled: { label: 'Rescheduled', tone: 'bg-muted text-muted-foreground border-border' },
  assigned: { label: 'Assigned', tone: 'bg-muted text-muted-foreground border-border' },
  waiting_checkin: { label: 'Waiting', tone: 'bg-muted text-muted-foreground border-border' },
  deposit_paid: { label: 'Deposit Paid', tone: 'bg-muted text-muted-foreground border-border' },
  checked_in: { label: 'Checked In', tone: 'bg-warning/10 text-warning border-warning/20' },
  in_service: { label: 'In Service', tone: 'bg-primary/10 text-primary border-primary/20' },
  hold: { label: 'On Hold', tone: 'bg-warning/10 text-warning border-warning/20' },
  completed: { label: 'Completed', tone: 'bg-success/10 text-success border-success/20' },
};

const NEXT_ACTION: Record<string, { action: string; label: string; icon: 'checkin' | 'start' | 'complete' | 'resume' }> = {
  scheduled: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  confirmed: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  precheck: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  rescheduled: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  assigned: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  waiting_checkin: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  deposit_paid: { action: 'check_in', label: 'Check In', icon: 'checkin' },
  checked_in: { action: 'in_service', label: 'Start Service', icon: 'start' },
  in_service: { action: 'complete', label: 'Complete', icon: 'complete' },
  hold: { action: 'resume', label: 'Resume', icon: 'resume' },
};

type View = 'calendar' | 'today' | 'tomorrow' | 'week' | 'month' | 'hour';
const VIEWS: { id: View; label: string }[] = [
  { id: 'calendar', label: 'Calendar' },
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'hour', label: 'By Hour' },
];

export default function GroomerSchedulePage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;

  const [appointments, setAppointments] = useState<GroomerAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [view, setView] = useState<View>('today');
  const [calMode, setCalMode] = useState<'month' | 'week'>('month');
  const [calCursor, setCalCursor] = useState<string>(() => dayKey(new Date()));
  const [selectedDay, setSelectedDay] = useState<string>(() => dayKey(new Date()));
  const [openTool, setOpenTool] = useState<{ id: string; tool: 'note' | 'photos' | 'recommend' } | null>(null);
  const [shifts, setShifts] = useState<MyShift[]>([]);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch(`/api/employee/shifts?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { shifts: [] }))
      .then((j) => { if (alive) setShifts(Array.isArray(j.shifts) ? j.shifts : []); })
      .catch(() => { if (alive) setShifts([]); });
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
      setAppointments([]);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const patch = async (appt: GroomerAppointment, action: string, step?: string) => {
    if (!userId) return;
    setBusyId(appt.id);
    setActionError(null);
    try {
      const res = await fetch('/api/employee/appointments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointment_id: appt.id, action, step, user_id: userId }),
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
  const tomorrowK = addDays(todayK, 1);
  const weekStartK = addDays(todayK, -new Date(`${todayK}T12:00:00`).getDay());
  const weekEndK = addDays(weekStartK, 7);
  const monthK = todayK.slice(0, 7);

  const visible = useMemo(() => {
    return appointments.filter((a) => {
      const k = dayKey(new Date(a.starts_at));
      switch (view) {
        case 'today': return k === todayK;
        case 'tomorrow': return k === tomorrowK;
        case 'week': return k >= weekStartK && k < weekEndK;
        case 'month': return k.slice(0, 7) === monthK;
        case 'hour': return k === todayK;
      }
    });
  }, [appointments, view, todayK, tomorrowK, weekStartK, weekEndK, monthK]);

  const hourGroups = useMemo(() => {
    if (view !== 'hour') return [];
    const groups = new Map<string, GroomerAppointment[]>();
    for (const a of visible) {
      const h = hourLabel(a.starts_at);
      const list = groups.get(h) || [];
      list.push(a);
      groups.set(h, list);
    }
    return [...groups.entries()];
  }, [visible, view]);

  // §2.1 Appointment Calendar — the same own-assignment set the windows
  // filter, bucketed by Chicago day for the grid. No second data path:
  // month and week grids, period navigation, and the selected day's list
  // all read this one map.
  const byDay = useMemo(() => {
    const map = new Map<string, GroomerAppointment[]>();
    for (const a of appointments) {
      const k = dayKey(new Date(a.starts_at));
      const list = map.get(k) || [];
      list.push(a);
      map.set(k, list);
    }
    return map;
  }, [appointments]);

  const calWeekStartK = addDays(calCursor, -keyWeekday(calCursor));
  const calMonthFirstK = `${calCursor.slice(0, 7)}-01`;
  const calGridStartK = addDays(calMonthFirstK, -keyWeekday(calMonthFirstK));
  const calDays = useMemo(() => {
    if (calMode === 'week') return Array.from({ length: 7 }, (_, i) => addDays(calWeekStartK, i));
    const firstWeekday = keyWeekday(calMonthFirstK);
    const daysInMonth = new Date(`${addMonths(calMonthFirstK, 1)}T12:00:00`);
    daysInMonth.setDate(0);
    const cellCount = Math.ceil((firstWeekday + daysInMonth.getDate()) / 7) * 7;
    return Array.from({ length: cellCount }, (_, i) => addDays(calGridStartK, i));
  }, [calMode, calWeekStartK, calMonthFirstK, calGridStartK]);

  const calStep = (dir: 1 | -1) => {
    setCalCursor((c) => (calMode === 'month' ? addMonths(c, dir) : addDays(c, dir * 7)));
  };

  const pickDay = (k: string) => {
    setSelectedDay(k);
    if (calMode === 'month' && k.slice(0, 7) !== calCursor.slice(0, 7)) setCalCursor(k);
    if (calMode === 'week' && (k < calWeekStartK || k >= addDays(calWeekStartK, 7))) setCalCursor(k);
  };

  const selectedList = byDay.get(selectedDay) || [];

  const todayAll = useMemo(() => appointments.filter((a) => dayKey(new Date(a.starts_at)) === todayK), [appointments, todayK]);
  const inProgress = todayAll.filter((a) => a.status === 'in_service').length;
  const completedToday = todayAll.filter((a) => a.status === 'completed').length;
  const upcomingCount = appointments.filter((a) => dayKey(new Date(a.starts_at)) > todayK).length;

  const renderRow = (appt: GroomerAppointment, showDay: boolean) => {
    const pres = STATUS_PRESENTATION[appt.status] || { label: appt.status, tone: 'bg-muted text-muted-foreground border-border' };
    const next = NEXT_ACTION[appt.status];
    const customer = [appt.first_name, appt.last_name].filter(Boolean).join(' ').trim();
    const ActionIcon = next?.icon === 'start' || next?.icon === 'resume' ? Play : next?.icon === 'complete' ? CheckCircle2 : LogIn;
    const canHold = appt.status === 'checked_in' || appt.status === 'in_service';
    const canComplete = appt.status === 'in_service' || appt.status === 'checked_in' || appt.status === 'hold';
    const canSubStep = appt.status === 'in_service' || appt.status === 'checked_in';
    const released = !!appt.pickup_notification_sent_at;
    const toolBtn = (tool: 'note' | 'photos' | 'recommend', label: string, Icon: any) => (
      <button
        onClick={() => setOpenTool(openTool?.id === appt.id && openTool.tool === tool ? null : { id: appt.id, tool })}
        className={cn(
          'inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer',
          openTool?.id === appt.id && openTool.tool === tool
            ? 'bg-primary/10 border-primary/30 text-primary'
            : 'border-border text-muted-foreground hover:text-foreground hover:bg-accent',
        )}
      >
        <Icon className="size-3" /> {label}
      </button>
    );
    return (
      <div key={appt.id}>
        <div className="flex items-center gap-4 p-4 hover:bg-accent/50 transition-colors">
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
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              {toolBtn('note', 'Note', StickyNote)}
              {toolBtn('photos', 'Photos', Camera)}
              {toolBtn('recommend', 'Recommend', ShoppingBag)}
              {canHold && (
                <button
                  onClick={() => patch(appt, 'hold')}
                  disabled={busyId === appt.id}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-60 cursor-pointer"
                >
                  <Pause className="size-3" /> Hold
                </button>
              )}
              {canSubStep && SUB_STEP_BUTTONS.map((s) => {
                const done = (appt.sub_steps_done || []).includes(s.label);
                return done ? (
                  <span
                    key={s.step}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-success/20 text-[11px] font-medium text-success"
                  >
                    <CheckCircle2 className="size-3" /> {s.label}
                  </span>
                ) : (
                  <button
                    key={s.step}
                    onClick={() => patch(appt, 'sub_step', s.step)}
                    disabled={busyId === appt.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-primary/30 bg-primary/5 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-60 cursor-pointer"
                  >
                    {s.label}
                  </button>
                );
              })}
              {(canSubStep || appt.status === 'completed') && (() => {
                const imagesDone = (appt.sub_steps_done || []).includes(IMAGES_SENT_LABEL);
                return imagesDone ? (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-success/20 text-[11px] font-medium text-success">
                    <CheckCircle2 className="size-3" /> {IMAGES_SENT_LABEL}
                  </span>
                ) : (
                  <button
                    onClick={() => patch(appt, 'send_images')}
                    disabled={busyId === appt.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-primary/30 bg-primary/5 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-60 cursor-pointer"
                  >
                    <Camera className="size-3" /> {IMAGES_SENT_LABEL}
                  </button>
                );
              })()}
              {appt.status === 'completed' && (appt.sub_steps_done || []).includes(IMAGES_SENT_LABEL) && (() => {
                const thankYouDone = (appt.sub_steps_done || []).includes(THANK_YOU_LABEL);
                return thankYouDone ? (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-success/20 text-[11px] font-medium text-success">
                    <CheckCircle2 className="size-3" /> {THANK_YOU_LABEL}
                  </span>
                ) : (
                  <button
                    onClick={() => patch(appt, 'send_thank_you')}
                    disabled={busyId === appt.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-primary/30 bg-primary/5 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-60 cursor-pointer"
                  >
                    <Send className="size-3" /> Send Thank You Note
                  </button>
                );
              })()}
              {appt.status === 'completed' && !released && (
                <button
                  onClick={() => patch(appt, 'release')}
                  disabled={busyId === appt.id}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-success/30 bg-success/10 text-[11px] font-semibold text-success hover:bg-success/15 disabled:opacity-60 cursor-pointer"
                >
                  <Send className="size-3" /> Release to Front Desk
                </button>
              )}
              {appt.status === 'completed' && released && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-success/20 text-[11px] font-medium text-success">
                  <CheckCircle2 className="size-3" /> Released {fmtTime(appt.pickup_notification_sent_at!)}
                </span>
              )}
            </div>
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
              onClick={() => patch(appt, next.action)}
              disabled={busyId === appt.id}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer shrink-0"
            >
              {busyId === appt.id ? <Loader2 className="size-3.5 animate-spin" /> : <ActionIcon className="size-3.5" />}
              {next.label}
            </button>
          )}
          {canComplete && next?.action !== 'complete' && (
            <button
              onClick={() => patch(appt, 'complete')}
              disabled={busyId === appt.id}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card text-[12px] font-semibold hover:bg-accent disabled:opacity-60 cursor-pointer shrink-0"
            >
              <CheckCircle2 className="size-3.5" /> Complete
            </button>
          )}
        </div>
        {openTool?.id === appt.id && (
          <AppointmentToolPanel
            appt={appt}
            tool={openTool.tool}
            userId={userId}
            onClose={() => setOpenTool(null)}
          />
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

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Today', value: todayAll.length, icon: Calendar, tone: 'text-primary' },
          { label: 'In Service', value: inProgress, icon: Clock, tone: 'text-warning' },
          { label: 'Completed Today', value: completedToday, icon: CheckCircle2, tone: 'text-success' },
          { label: 'Upcoming', value: upcomingCount, icon: Calendar, tone: 'text-primary' },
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

      <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
        <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between">
          <span className="text-[13px] font-medium text-foreground">My Shifts</span>
          <span className="text-[11px] text-muted-foreground">
            {shifts.filter((s) => s.shift_date >= todayK).length} upcoming
          </span>
        </div>
        {shifts.length === 0 ? (
          <p className="p-6 text-[13px] text-muted-foreground">
            No shifts on your roster. Shifts your manager assigns appear here — your appointments are below.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {shifts.map((s) => (
              <div key={s.id} className="flex items-center gap-4 px-4 py-2.5">
                <span className="text-[12px] font-medium text-foreground w-36 shrink-0">{fmtDay(s.starts_at)}</span>
                <span className="text-[12px] tabular-nums text-muted-foreground">
                  {fmtTime(s.starts_at)} – {fmtTime(s.ends_at)}
                </span>
                <span className="text-[12px] text-muted-foreground truncate">{s.location_name || 'Location to be assigned'}</span>
                <span className="ml-auto inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase bg-muted text-muted-foreground border-border shrink-0">
                  {s.status.replace(/_/g, ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex gap-1.5 flex-wrap">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            onClick={() => setView(v.id)}
            className={cn(
              'px-3 py-1.5 rounded-lg border text-[12px] font-semibold cursor-pointer',
              view === v.id
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {v.label}
          </button>
        ))}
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
      ) : view === 'calendar' ? (
        <div className="space-y-4">
          <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => calStep(-1)}
                  className="inline-flex items-center justify-center size-7 rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground cursor-pointer"
                  aria-label={calMode === 'month' ? 'Previous month' : 'Previous week'}
                >
                  <ChevronLeft className="size-4" />
                </button>
                <span className="text-[13px] font-medium text-foreground min-w-44 text-center">
                  {calMode === 'month' ? monthLabel(calCursor) : `${fmtKeyDay(calDays[0])} – ${fmtKeyDay(calDays[6])}`}
                </span>
                <button
                  onClick={() => calStep(1)}
                  className="inline-flex items-center justify-center size-7 rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground cursor-pointer"
                  aria-label={calMode === 'month' ? 'Next month' : 'Next week'}
                >
                  <ChevronRight className="size-4" />
                </button>
                <button
                  onClick={() => { setCalCursor(todayK); setSelectedDay(todayK); }}
                  className="px-2.5 py-1 rounded-lg border border-border bg-card text-[12px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Today
                </button>
              </div>
              <div className="flex gap-1.5">
                {(['month', 'week'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setCalMode(m)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg border text-[12px] font-semibold cursor-pointer capitalize',
                      calMode === m
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-card border-border text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <div className={cn('grid grid-cols-7', calMode === 'month' ? 'min-w-[720px]' : 'min-w-[840px]')}>
                {WEEKDAY_HEADS.map((h) => (
                  <div key={h} className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground border-b border-border">
                    {h}
                  </div>
                ))}
                {calDays.map((k) => {
                  const list = byDay.get(k) || [];
                  const inMonth = k.slice(0, 7) === calCursor.slice(0, 7);
                  const isToday = k === todayK;
                  const isSelected = k === selectedDay;
                  return (
                    <button
                      key={k}
                      onClick={() => pickDay(k)}
                      className={cn(
                        'text-left align-top border-b border-r border-border/60 p-1.5 cursor-pointer transition-colors last:border-r-0',
                        calMode === 'month' ? 'min-h-24' : 'min-h-40',
                        calMode === 'month' && !inMonth ? 'bg-muted/30' : 'bg-card',
                        isSelected ? 'ring-2 ring-inset ring-primary/50' : 'hover:bg-accent/40',
                      )}
                    >
                      <span
                        className={cn(
                          'inline-flex items-center justify-center text-[12px] font-semibold tabular-nums size-6 rounded-full',
                          isToday ? 'bg-primary text-primary-foreground' : calMode === 'month' && !inMonth ? 'text-muted-foreground/60' : 'text-foreground',
                        )}
                      >
                        {Number(k.slice(8))}
                      </span>
                      <span className="mt-1 space-y-1 block">
                        {calMode === 'month' ? (
                          <>
                            {list.slice(0, 3).map((a) => {
                              const pres = STATUS_PRESENTATION[a.status] || { label: a.status, tone: 'bg-muted text-muted-foreground border-border' };
                              return (
                                <span key={a.id} className={cn('block truncate rounded border px-1.5 py-0.5 text-[11px] font-medium', pres.tone)}>
                                  {fmtTime(a.starts_at)} · {(a.pet_names || 'Pet').split(', ')[0]}
                                </span>
                              );
                            })}
                            {list.length > 3 && (
                              <span className="block px-1 text-[11px] font-medium text-muted-foreground">+{list.length - 3} more</span>
                            )}
                          </>
                        ) : list.length === 0 ? (
                          <span className="block px-1 text-[11px] text-muted-foreground/70">No appointments</span>
                        ) : (
                          list.map((a) => {
                            const pres = STATUS_PRESENTATION[a.status] || { label: a.status, tone: 'bg-muted text-muted-foreground border-border' };
                            return (
                              <span key={a.id} className="block rounded-lg border border-border bg-background px-2 py-1.5">
                                <span className="block text-[11px] font-semibold tabular-nums text-foreground">
                                  {fmtTime(a.starts_at)}{a.ends_at ? ` – ${fmtTime(a.ends_at)}` : ''}
                                </span>
                                <span className="block truncate text-[12px] font-medium text-foreground">{a.pet_names || 'Pet'}</span>
                                <span className="block truncate text-[11px] text-muted-foreground">{a.service_names || 'Grooming service'}</span>
                                <span className={cn('mt-1 inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-full border uppercase', pres.tone)}>
                                  {pres.label}
                                </span>
                              </span>
                            );
                          })
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-foreground">{fmtKeyDay(selectedDay)}{selectedDay === todayK ? ' · Today' : ''}</span>
              <span className="text-[11px] text-muted-foreground">{selectedList.length} appointment{selectedList.length === 1 ? '' : 's'}</span>
            </div>
            {selectedList.length === 0 ? (
              <p className="p-6 text-[13px] text-muted-foreground">No appointments assigned to you on this day.</p>
            ) : (
              <div className="divide-y divide-border">{selectedList.map((a) => renderRow(a, false))}</div>
            )}
          </div>
        </div>
      ) : view === 'hour' ? (
        <div className="space-y-4">
          {hourGroups.length === 0 ? (
            <div className="bg-card border border-border rounded-xl shadow-card p-6 text-[13px] text-muted-foreground">
              No appointments assigned to you today.
            </div>
          ) : (
            hourGroups.map(([hour, list]) => (
              <div key={hour} className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
                <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between">
                  <span className="text-[13px] font-medium text-foreground">{hour}</span>
                  <span className="text-[11px] text-muted-foreground">{list.length} appointment{list.length === 1 ? '' : 's'}</span>
                </div>
                <div className="divide-y divide-border">{list.map((a) => renderRow(a, false))}</div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
          <div className="bg-muted/40 border-b border-border px-4 py-2.5 flex items-center justify-between">
            <span className="text-[13px] font-medium text-foreground">{VIEWS.find((v) => v.id === view)?.label}</span>
            <span className="text-[11px] text-muted-foreground">{visible.length} appointment{visible.length === 1 ? '' : 's'}</span>
          </div>
          {visible.length === 0 ? (
            <p className="p-6 text-[13px] text-muted-foreground">No appointments assigned to you in this view.</p>
          ) : (
            <div className="divide-y divide-border">{visible.map((a) => renderRow(a, view === 'week' || view === 'month'))}</div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Per-appointment tools: groomer note (SA-09), photos (SA-129), product
// recommendations (SA-130). Each panel talks to its own real endpoint and
// shows the server's answer — errors included.
// ============================================================================
function AppointmentToolPanel({
  appt, tool, userId, onClose,
}: {
  appt: GroomerAppointment;
  tool: 'note' | 'photos' | 'recommend';
  userId?: string;
  onClose: () => void;
}) {
  return (
    <div className="border-t border-border bg-muted/20 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground pt-0.5">
          {tool === 'note' ? 'Add groomer note' : tool === 'photos' ? 'Grooming photos' : 'Recommend a product'}
          {' — '}{appt.pet_names || 'Pet'}
        </p>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground cursor-pointer" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      {tool === 'note' && <NoteTool appt={appt} userId={userId} />}
      {tool === 'photos' && <PhotosTool appt={appt} userId={userId} />}
      {tool === 'recommend' && <RecommendTool appt={appt} userId={userId} />}
    </div>
  );
}

function NoteTool({ appt, userId }: { appt: GroomerAppointment; userId?: string }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!body.trim() || !userId) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch('/api/employee/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointment_id: appt.id, body: body.trim(), user_id: userId }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save note');
      setBody('');
      setMsg('Note saved to the appointment record.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save note');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 space-y-2">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        maxLength={4000}
        placeholder="Coat condition, behavior, anything the next groomer or the front desk should know…"
        className="w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={busy || !body.trim()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <StickyNote className="size-3.5" />} Save note
        </button>
        {msg && <span className="text-[12px] text-success">{msg}</span>}
        {err && <span className="text-[12px] text-destructive">{err}</span>}
      </div>
    </div>
  );
}

interface PhotoRow { id: string; url: string | null; photoType: string | null; customerVisible: boolean; createdAt: string }

function PhotosTool({ appt, userId }: { appt: GroomerAppointment; userId?: string }) {
  const [photos, setPhotos] = useState<PhotoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/employee/photos?appointment_id=${encodeURIComponent(appt.id)}&user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not load photos');
      setPhotos(Array.isArray(j.photos) ? j.photos : []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load photos');
    } finally {
      setLoading(false);
    }
  }, [appt.id, userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const upload = async (file: File) => {
    if (!userId) return;
    setBusy(true);
    setErr(null);
    try {
      const form = new FormData();
      form.set('appointment_id', appt.id);
      form.set('file', file);
      form.set('photo_type', 'after');
      form.set('user_id', userId);
      const res = await fetch('/api/employee/photos', { method: 'POST', body: form });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Upload failed');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="mt-2 space-y-3">
      {loading ? (
        <p className="text-[12px] text-muted-foreground flex items-center gap-2"><Loader2 className="size-3.5 animate-spin" /> Loading photos…</p>
      ) : photos.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">No photos on this appointment yet.</p>
      ) : (
        <div className="flex gap-2 flex-wrap">
          {photos.map((p) => (
            <div key={p.id} className="relative">
              {p.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.url} alt={p.photoType || 'Grooming photo'} className="size-20 rounded-lg object-cover border border-border" />
              ) : (
                <div className="size-20 rounded-lg border border-border bg-muted flex items-center justify-center text-[10px] text-muted-foreground">no preview</div>
              )}
              <span className="absolute bottom-1 left-1 text-[9px] font-semibold px-1 py-0.5 rounded bg-black/60 text-white">
                {p.customerVisible ? 'Customer sees this' : 'Internal'}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-3 flex-wrap">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
          }}
        />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />} Upload photo
        </button>
        <span className="text-[11px] text-muted-foreground">
          Photos stay internal until you tap “Images Sent” on the appointment — that step sends them to the customer’s pet gallery.
        </span>
        {err && <span className="text-[12px] text-destructive">{err}</span>}
      </div>
    </div>
  );
}

interface RecRow { id: string; product_name: string; reason: string | null; status: string; created_at: string }
interface CatalogHit { id: string; name: string; sku: string | null }

function RecommendTool({ appt, userId }: { appt: GroomerAppointment; userId?: string }) {
  const [recs, setRecs] = useState<RecRow[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<CatalogHit[]>([]);
  const [picked, setPicked] = useState<CatalogHit | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadRecs = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/employee/recommendations?appointment_id=${encodeURIComponent(appt.id)}&user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (res.ok) setRecs(Array.isArray(j.recommendations) ? j.recommendations : []);
    } catch { /* list is best-effort; the save path reports its own errors */ }
  }, [appt.id, userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadRecs();
  }, [loadRecs]);

  useEffect(() => {
    if (query.trim().length < 2 || picked) {
      setHits([]);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      fetch(`/api/employee/products?q=${encodeURIComponent(query.trim())}`)
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((j) => { if (alive) setHits(Array.isArray(j.items) ? j.items : []); })
        .catch(() => { if (alive) setHits([]); });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query, picked]);

  const save = async () => {
    if (!userId || (!picked && !query.trim())) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch('/api/employee/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointment_id: appt.id,
          user_id: userId,
          catalog_item_id: picked?.id || undefined,
          product_name: picked?.name || query.trim(),
          reason: reason.trim() || undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save recommendation');
      setQuery('');
      setPicked(null);
      setReason('');
      setMsg('Recommendation saved to the customer’s record.');
      await loadRecs();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save recommendation');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 space-y-2">
      {recs.length > 0 && (
        <div className="space-y-1">
          {recs.map((r) => (
            <p key={r.id} className="text-[12px] text-muted-foreground">
              <span className="font-medium text-foreground">{r.product_name}</span>
              {r.reason ? ` — ${r.reason}` : ''} <span className="text-muted-foreground/70">({r.status})</span>
            </p>
          ))}
        </div>
      )}
      <div className="relative">
        <input
          value={picked ? picked.name : query}
          onChange={(e) => {
            setPicked(null);
            setQuery(e.target.value);
          }}
          placeholder="Search the catalog or type a product name…"
          className="w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary"
        />
        {hits.length > 0 && (
          <div className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-card shadow-card overflow-hidden">
            {hits.map((h) => (
              <button
                key={h.id}
                onClick={() => {
                  setPicked(h);
                  setHits([]);
                }}
                className="w-full text-left px-3 py-2 text-[13px] hover:bg-accent cursor-pointer"
              >
                {h.name}
                {h.sku ? <span className="text-muted-foreground text-[11px]"> · {h.sku}</span> : null}
              </button>
            ))}
          </div>
        )}
      </div>
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why this product? (optional — e.g. dry skin on the belly)"
        maxLength={1000}
        className="w-full rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={busy || (!picked && !query.trim())}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ShoppingBag className="size-3.5" />} Save recommendation
        </button>
        {msg && <span className="text-[12px] text-success">{msg}</span>}
        {err && <span className="text-[12px] text-destructive">{err}</span>}
      </div>
    </div>
  );
}
