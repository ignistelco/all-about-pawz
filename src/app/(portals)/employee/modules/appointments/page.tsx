'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  PawPrint,
  Search,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Appointments — §7.2 as a scoped surface INSIDE the employee portal
// (Sunny, 2026-10-14). The front-desk day book for this location: every
// appointment in the window — not just the viewer's own grooms — with
// the detail and the front-desk actions the person's level allows, from
// /api/employee/modules/appointments. The API enforces the assignment
// and level; action controls render at write level and above, and a
// person without the assignment gets the plain not-part-of-your-role
// state (the API 403s). The groomer's own pipeline (§4) is a different
// surface and is not merged into this one.
// ============================================================================

interface ApptRow {
  id: string;
  appointment_number: string | null;
  starts_at: string;
  ends_at: string | null;
  status: string;
  deposit_amount: number;
  subtotal: number;
  tax_total: number;
  total: number;
  amount_paid: number;
  outstanding_amount: number;
  customer_notes: string | null;
  groomer_name: string | null;
  location_name: string | null;
  customer_id: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  pet_names: string | null;
  pet_breeds: string | null;
  service_names: string | null;
}

interface ApptDetail {
  appointment: ApptRow & {
    internal_notes: string | null;
    cancellation_reason: string | null;
    no_show_reason: string | null;
    service_type_confirmed: boolean;
    payment_method_confirmed: boolean;
    checked_in_at: string | null;
    started_at: string | null;
    completed_at: string | null;
    pickup_notification_sent_at: string | null;
    thank_you_sent_at: string | null;
  };
  services: { name: string; quantity: number; unit_price: number; total: number; status: string }[];
  pets: { name: string; breed: string | null }[];
  history: { from_status: string | null; to_status: string; reason: string | null; changed_at: string; changed_by_name: string | null }[];
  notes: { id: string; body: string; note_type: string; created_at: string; author_name: string | null }[];
}

const TZ = 'America/Chicago';
const STATUS_LABEL: Record<string, string> = {
  precheck: 'Pre-check',
  deposit_paid: 'Deposit paid',
  scheduled: 'Scheduled',
  assigned: 'Assigned',
  waiting_checkin: 'Waiting check-in',
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  in_service: 'In service',
  hold: 'On hold',
  completed: 'Completed',
  no_show: 'No-show',
  cancelled: 'Cancelled',
  rescheduled: 'Rescheduled',
};
const STATUS_CLS: Record<string, string> = {
  completed: 'bg-success/10 text-success border-success/20',
  checked_in: 'bg-primary/10 text-primary border-primary/20',
  in_service: 'bg-primary/10 text-primary border-primary/20',
  confirmed: 'bg-success/10 text-success border-success/20',
  cancelled: 'bg-destructive/10 text-destructive border-destructive/20',
  no_show: 'bg-destructive/10 text-destructive border-destructive/20',
  hold: 'bg-warning/10 text-warning border-warning/20',
  rescheduled: 'bg-warning/10 text-warning border-warning/20',
};
const statusCls = (s: string) => STATUS_CLS[s] || 'bg-muted text-muted-foreground border-border';

const dayKey = (d: Date) =>
  d.toLocaleDateString('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const todayKey = () => dayKey(new Date());
const shiftDay = (key: string, delta: number) => {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return dayKey(d);
};
const fmtDay = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString('en-US', {
    timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  });
const fmtDayShort = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
const fmtTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
    : null;
const money = (n: number) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const inputCls =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

// Which actions the front desk can take from each status (mirrors the
// API's transition guards; the API is the enforcement, this only renders).
const ACTIONS_BY_STATUS: Record<string, { action: string; label: string }[]> = {
  precheck: [
    { action: 'confirm', label: 'Confirm' },
    { action: 'check_in', label: 'Check in' },
  ],
  deposit_paid: [
    { action: 'confirm', label: 'Confirm' },
    { action: 'check_in', label: 'Check in' },
  ],
  scheduled: [
    { action: 'confirm', label: 'Confirm' },
    { action: 'check_in', label: 'Check in' },
  ],
  assigned: [
    { action: 'confirm', label: 'Confirm' },
    { action: 'check_in', label: 'Check in' },
  ],
  rescheduled: [
    { action: 'confirm', label: 'Confirm' },
    { action: 'check_in', label: 'Check in' },
  ],
  waiting_checkin: [{ action: 'check_in', label: 'Check in' }],
  confirmed: [{ action: 'check_in', label: 'Check in' }],
  checked_in: [
    { action: 'in_service', label: 'Start service' },
    { action: 'hold', label: 'Hold' },
    { action: 'complete', label: 'Complete' },
  ],
  in_service: [
    { action: 'hold', label: 'Hold' },
    { action: 'complete', label: 'Complete' },
  ],
  hold: [
    { action: 'resume', label: 'Resume' },
    { action: 'complete', label: 'Complete' },
  ],
};
const TERMINAL = ['completed', 'cancelled', 'no_show'];
const NO_SHOW_FROM = ['precheck', 'deposit_paid', 'scheduled', 'assigned', 'waiting_checkin', 'confirmed', 'rescheduled'];
const CANCEL_FROM = [...NO_SHOW_FROM, 'checked_in', 'hold'];

export default function EmployeeModuleAppointmentsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [date, setDate] = useState(todayKey());
  const [days, setDays] = useState<1 | 7>(1);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [accessLevel, setAccessLevel] = useState<string>('read');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canWrite = accessLevel === 'write' || accessLevel === 'full';

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ user_id: userId, date, days: String(days) });
      if (statusFilter) qs.set('status', statusFilter);
      if (q.trim()) qs.set('q', q.trim());
      const res = await fetch(`/api/employee/modules/appointments?${qs.toString()}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (res.status === 403) {
        setNotAssigned(true);
        setRows([]);
        return;
      }
      if (!res.ok) throw new Error(j.error || 'Failed to load appointments');
      setRows(Array.isArray(j.appointments) ? j.appointments : []);
      setCounts(j.counts && typeof j.counts === 'object' ? j.counts : {});
      if (typeof j.accessLevel === 'string') setAccessLevel(j.accessLevel);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load appointments');
    } finally {
      setLoading(false);
    }
  }, [userId, date, days, statusFilter, q]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const groups = useMemo(() => {
    const byDay = new Map<string, ApptRow[]>();
    for (const r of rows) {
      const k = dayKey(new Date(r.starts_at));
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k)!.push(r);
    }
    return [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  }, [rows]);

  const statusChips = useMemo(
    () => Object.entries(counts).filter(([, n]) => n > 0),
    [counts],
  );
  const windowTotal = statusChips.reduce((sum, [, n]) => sum + n, 0);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Appointments</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          This location’s day book — every appointment in the window, its customer and pet, and the front-desk actions.
        </p>
      </div>

      {notice && (
        <p className="text-[13px] text-success bg-success/10 border border-success/20 rounded-lg px-3 py-2">{notice}</p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => setDate((d) => shiftDay(d, -days))}
          className="p-2 rounded-lg border border-border bg-card text-foreground cursor-pointer"
          aria-label="Previous"
        >
          <ChevronLeft className="size-4" />
        </button>
        <input
          type="date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className={cn(inputCls, 'w-auto')}
        />
        <button
          onClick={() => setDate((d) => shiftDay(d, days))}
          className="p-2 rounded-lg border border-border bg-card text-foreground cursor-pointer"
          aria-label="Next"
        >
          <ChevronRight className="size-4" />
        </button>
        <button
          onClick={() => setDate(todayKey())}
          className="px-3 py-2 rounded-lg border border-border bg-card text-[12px] font-semibold text-foreground cursor-pointer"
        >
          Today
        </button>
        <div className="inline-flex rounded-lg border border-border overflow-hidden">
          {([1, 7] as const).map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={cn(
                'px-3 py-2 text-[12px] font-semibold cursor-pointer',
                days === d ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground',
              )}
            >
              {d === 1 ? 'Day' : 'Week'}
            </button>
          ))}
        </div>
        <p className="text-[13px] font-medium text-foreground ml-1">
          {days === 1 ? fmtDay(date) : `Week of ${fmtDay(date)}`}
        </p>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative w-full max-w-sm">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search customer or pet…"
            className={cn(inputCls, 'pl-9')}
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={() => setStatusFilter('')}
            className={cn(
              'px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer',
              statusFilter === '' ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-foreground border-border',
            )}
          >
            All ({windowTotal})
          </button>
          {statusChips.map(([s, n]) => (
            <button
              key={s}
              onClick={() => setStatusFilter(statusFilter === s ? '' : s)}
              className={cn(
                'px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer',
                statusFilter === s ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-foreground border-border',
              )}
            >
              {STATUS_LABEL[s] || s} ({n})
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading the day book…
        </div>
      ) : notAssigned ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <CalendarDays className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            Appointments isn’t part of your role. Management sets the areas in each person’s role —
            when Appointments is one of yours, it appears here as a regular page.
          </p>
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button
            onClick={load}
            className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <CalendarDays className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            No appointments in this window{statusFilter ? ` with status “${STATUS_LABEL[statusFilter] || statusFilter}”` : ''}
            {q.trim() ? ` matching “${q.trim()}”` : ''}.
          </p>
        </div>
      ) : (
        groups.map(([day, dayRows]) => (
          <div key={day} className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            {days === 7 && (
              <p className="px-4 py-2.5 border-b border-border text-[12px] font-semibold text-foreground bg-muted/40">
                {fmtDay(day)} · {dayRows.length} appointment{dayRows.length === 1 ? '' : 's'}
              </p>
            )}
            <div className="divide-y divide-border">
              {dayRows.map((r) => (
                <ApptRowView
                  key={r.id}
                  r={r}
                  userId={userId}
                  canWrite={canWrite}
                  open={openId === r.id}
                  onToggle={() => setOpenId(openId === r.id ? null : r.id)}
                  onChanged={(msg) => {
                    setNotice(msg);
                    load();
                  }}
                  onError={(msg) => setError(msg)}
                />
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function ApptRowView({
  r,
  userId,
  canWrite,
  open,
  onToggle,
  onChanged,
  onError,
}: {
  r: ApptRow;
  userId: string | undefined;
  canWrite: boolean;
  open: boolean;
  onToggle: () => void;
  onChanged: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [detail, setDetail] = useState<ApptDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!userId) return;
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/employee/modules/appointments/${r.id}?user_id=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load appointment');
      setDetail(j as ApptDetail);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to load appointment');
    } finally {
      setDetailLoading(false);
    }
  }, [r.id, userId, onError]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open && !detail) loadDetail();
  }, [open, detail, loadDetail]);

  const a = detail?.appointment ?? r;
  const contact = [a.customer_email, a.customer_phone].filter(Boolean).join(' · ');

  return (
    <div className="px-4 py-3.5">
      <button onClick={onToggle} className="w-full flex items-start gap-4 text-left cursor-pointer">
        <div className="shrink-0 w-[86px]">
          <p className="text-[13px] font-semibold text-foreground tabular-nums">{fmtTime(r.starts_at)}</p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {fmtDayShort(r.starts_at)}
            {r.ends_at ? ` · to ${fmtTime(r.ends_at)}` : ''}
          </p>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-semibold text-foreground truncate">
            {a.customer_name || 'Unnamed customer'}
            {a.appointment_number && (
              <span className="ml-2 text-[11px] font-medium text-muted-foreground">{a.appointment_number}</span>
            )}
          </p>
          <p className="text-[12px] text-muted-foreground truncate">
            {[a.service_names, a.groomer_name ? `Groomer: ${a.groomer_name}` : null, a.location_name]
              .filter(Boolean)
              .join(' · ') || 'No service on file'}
          </p>
          {a.pet_names && (
            <p className="text-[12px] text-foreground/80 mt-0.5 flex items-center gap-1.5">
              <PawPrint className="size-3.5 text-primary shrink-0" />
              {a.pet_names}
              {a.pet_breeds ? ` (${a.pet_breeds})` : ''}
            </p>
          )}
        </div>
        <div className="text-right shrink-0 space-y-1.5">
          <span
            className={cn(
              'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase',
              statusCls(a.status),
            )}
          >
            {STATUS_LABEL[a.status] || a.status}
          </span>
          <p className="text-[12px] text-muted-foreground tabular-nums">
            {money(a.total)}
            {a.amount_paid > 0 ? ` · paid ${money(a.amount_paid)}` : ''}
          </p>
        </div>
        <ChevronDown className={cn('size-4 text-muted-foreground shrink-0 mt-1 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="mt-3 border-t border-border pt-3">
          {detailLoading || !detail ? (
            <p className="text-[13px] text-muted-foreground flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" /> Loading appointment…
            </p>
          ) : (
            <DetailPanel
              d={detail}
              userId={userId}
              canWrite={canWrite}
              onChanged={(msg) => {
                setDetail(null);
                onChanged(msg);
              }}
              onError={onError}
              reloadDetail={loadDetail}
            />
          )}
        </div>
      )}
    </div>
  );
}

function DetailPanel({
  d,
  userId,
  canWrite,
  onChanged,
  onError,
  reloadDetail,
}: {
  d: ApptDetail;
  userId: string | undefined;
  canWrite: boolean;
  onChanged: (msg: string) => void;
  onError: (msg: string) => void;
  reloadDetail: () => void;
}) {
  const a = d.appointment;
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [newTime, setNewTime] = useState('');
  const terminal = TERMINAL.includes(a.status);
  const flowActions = ACTIONS_BY_STATUS[a.status] || [];

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!userId) return;
    setBusy(action);
    try {
      const res = await fetch(`/api/employee/modules/appointments/${a.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, action, ...extra }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'The action did not save');
      if (action === 'add_note') {
        setNoteBody('');
        reloadDetail();
        return;
      }
      const feeNote =
        j.bookingFee && j.bookingFee.applied
          ? ` A ${j.bookingFee.kind === 'no_show' ? 'no-show' : 'late cancellation'} fee of ${money(j.bookingFee.fee)} was charged${j.bookingFee.invoiceNumber ? ` on invoice ${j.bookingFee.invoiceNumber}` : ''}.`
          : '';
      onChanged(`${a.customer_name || 'The appointment'} — ${STATUS_LABEL[j.status] || j.status || 'updated'}.${feeNote}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'The action did not save');
    } finally {
      setBusy(null);
    }
  };

  const btn =
    'px-2.5 py-1.5 rounded-lg border border-border bg-card text-[12px] font-semibold text-foreground cursor-pointer disabled:opacity-60';
  const btnPrimary =
    'px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer disabled:opacity-60';
  const btnDanger =
    'px-2.5 py-1.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-[12px] font-semibold cursor-pointer disabled:opacity-60';

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[12px]">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Customer</p>
          <p className="text-foreground mt-0.5">{a.customer_name || '—'}</p>
          <p className="text-muted-foreground">{[a.customer_email, a.customer_phone].filter(Boolean).join(' · ') || 'No contact on file'}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">When</p>
          <p className="text-foreground mt-0.5 flex items-center gap-1">
            <Clock className="size-3.5 text-muted-foreground" />
            {fmtDayShort(a.starts_at)} · {fmtTime(a.starts_at)}
            {a.ends_at ? ` – ${fmtTime(a.ends_at)}` : ''}
          </p>
          <p className="text-muted-foreground">
            {a.groomer_name ? `Groomer: ${a.groomer_name}` : 'Unassigned'}
            {a.location_name ? ` · ${a.location_name}` : ''}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Appointment total</p>
          <p className="text-foreground mt-0.5 tabular-nums">
            {money(a.total)} · paid {money(a.amount_paid)}
            {a.outstanding_amount > 0 ? ` · ${money(a.outstanding_amount)} open` : ''}
          </p>
          <p className="text-muted-foreground tabular-nums">
            Deposit {money(a.deposit_amount)} · Subtotal {money(a.subtotal)} · Tax {money(a.tax_total)}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Confirmations</p>
          <p className="text-foreground mt-0.5">
            Service type {a.service_type_confirmed ? 'confirmed' : 'not confirmed'} · Payment method{' '}
            {a.payment_method_confirmed ? 'confirmed' : 'not confirmed'}
          </p>
          <p className="text-muted-foreground">
            {a.pickup_notification_sent_at ? 'Pickup notice sent · ' : ''}
            {a.thank_you_sent_at ? 'Thank-you sent' : ''}
          </p>
        </div>
      </div>

      {d.services.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">Services</p>
          <div className="divide-y divide-border border border-border rounded-lg">
            {d.services.map((s, i) => (
              <p key={i} className="px-3 py-1.5 text-[12px] text-foreground flex justify-between gap-3">
                <span>
                  {s.name}
                  {s.quantity > 1 ? ` × ${s.quantity}` : ''}
                </span>
                <span className="tabular-nums text-muted-foreground">{money(s.total)}</span>
              </p>
            ))}
          </div>
        </div>
      )}

      {(a.customer_notes || a.internal_notes || a.cancellation_reason || a.no_show_reason) && (
        <div className="space-y-1 text-[12px]">
          {a.customer_notes && (
            <p className="text-foreground">
              <span className="font-semibold">Customer note:</span> {a.customer_notes}
            </p>
          )}
          {a.internal_notes && (
            <p className="text-foreground">
              <span className="font-semibold">Internal note:</span> {a.internal_notes}
            </p>
          )}
          {a.cancellation_reason && (
            <p className="text-foreground">
              <span className="font-semibold">Cancellation reason:</span> {a.cancellation_reason}
            </p>
          )}
          {a.no_show_reason && (
            <p className="text-foreground">
              <span className="font-semibold">No-show reason:</span> {a.no_show_reason}
            </p>
          )}
        </div>
      )}

      {canWrite && !terminal && (
        <div className="space-y-2.5 border-t border-border pt-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {flowActions.map((fa) => (
              <button
                key={fa.action}
                onClick={() => act(fa.action)}
                disabled={busy !== null}
                className={fa.action === 'complete' || fa.action === 'check_in' ? btnPrimary : btn}
              >
                {busy === fa.action ? 'Saving…' : fa.label}
              </button>
            ))}
          </div>
          <div className="flex items-end gap-2 flex-wrap">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Reschedule to</span>
              <input
                type="datetime-local"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className={cn(inputCls, 'mt-1 w-auto')}
              />
            </label>
            <button
              onClick={() => newTime && act('reschedule', { starts_at: new Date(newTime).toISOString() })}
              disabled={busy !== null || !newTime}
              className={btn}
            >
              {busy === 'reschedule' ? 'Saving…' : 'Reschedule'}
            </button>
          </div>
          {(NO_SHOW_FROM.includes(a.status) || CANCEL_FROM.includes(a.status)) && (
            <div className="flex items-end gap-2 flex-wrap">
              <label className="block flex-1 min-w-[220px]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Reason (for no-show / cancel)
                </span>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Optional — recorded with the change"
                  className={cn(inputCls, 'mt-1')}
                />
              </label>
              {NO_SHOW_FROM.includes(a.status) && (
                <button
                  onClick={() => act('no_show', reason ? { reason } : {})}
                  disabled={busy !== null}
                  className={btnDanger}
                >
                  {busy === 'no_show' ? 'Saving…' : 'Mark no-show'}
                </button>
              )}
              {CANCEL_FROM.includes(a.status) && (
                <button onClick={() => act('cancel', reason ? { reason } : {})} disabled={busy !== null} className={btnDanger}>
                  {busy === 'cancel' ? 'Saving…' : 'Cancel appointment'}
                </button>
              )}
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">
            No-show and late cancellation apply this location’s booking rules — a fee may be charged to the customer’s
            account, and a cancellation emails the customer.
          </p>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4 border-t border-border pt-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Notes</p>
          {d.notes.length === 0 ? (
            <p className="text-[12px] text-muted-foreground">No notes on this appointment yet.</p>
          ) : (
            <div className="space-y-2">
              {d.notes.map((n) => (
                <div key={n.id} className="text-[12px]">
                  <p className="text-foreground">{n.body}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {n.author_name || 'Staff'} · {fmtDayShort(n.created_at)} {fmtTime(n.created_at)}
                  </p>
                </div>
              ))}
            </div>
          )}
          {canWrite && (
            <div className="mt-2 flex gap-2">
              <input
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Add a note for the team…"
                className={inputCls}
              />
              <button
                onClick={() => noteBody.trim() && act('add_note', { body: noteBody.trim() })}
                disabled={busy !== null || !noteBody.trim()}
                className={btnPrimary}
              >
                {busy === 'add_note' ? 'Saving…' : 'Add'}
              </button>
            </div>
          )}
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Timeline</p>
          {d.history.length === 0 ? (
            <p className="text-[12px] text-muted-foreground">No recorded changes yet.</p>
          ) : (
            <div className="space-y-1.5">
              {d.history.map((h, i) => (
                <p key={i} className="text-[12px] text-foreground">
                  <span className="font-medium">
                    {h.from_status ? `${STATUS_LABEL[h.from_status] || h.from_status} → ` : ''}
                    {STATUS_LABEL[h.to_status] || h.to_status}
                  </span>
                  {h.reason ? <span className="text-muted-foreground"> — {h.reason}</span> : null}
                  <span className="block text-[11px] text-muted-foreground">
                    {h.changed_by_name || 'Staff'} · {fmtDayShort(h.changed_at)} {fmtTime(h.changed_at)}
                  </span>
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
