'use client';

import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Reports — §7.12 as a scoped surface INSIDE the employee portal (Sunny,
// 2026-10-14). The granted employee's windowed view of their own work
// (appointments on the book by status, completed, hours clocked and
// scheduled, their commission ledger by status — over today / this
// week / this month / a date range) and their shop's day in aggregate
// (today's appointments by status, in service now, completed today,
// unassigned-open count, the on-shift roster). Same data the native
// shell already reads for the person (My Performance, Pay, the book),
// here by status and by window; the platform's money reporting
// (admin M7) stays behind the admin door. From GET
// /api/employee/modules/reports. The API enforces the assignment; a
// person without it gets the plain not-part-of-your-role state.
// ============================================================================

interface StatusCount {
  status: string;
  count: number;
}

interface MineReport {
  appointmentsByStatus: StatusCount[];
  appointmentsTotal: number;
  completedInWindow: number;
  clockedHours: number;
  clockEntries: number;
  openClockEntries: number;
  scheduledShifts: number;
  scheduledHours: number;
  commissions: {
    pending: number;
    approved: number;
    paid: number;
    total: number;
    lines: number;
  };
}

interface RosterRow {
  staffId: string;
  name: string;
  role: string | null;
  status: string;
  startsAt: string;
  endsAt: string;
}

interface TodayReport {
  date: string;
  appointmentsByStatus: StatusCount[];
  appointmentsTotal: number;
  inServiceNow: number;
  completedToday: number;
  unassignedOpen: number;
  roster: RosterRow[];
}

interface ReportData {
  accessLevel: string;
  timezone: string;
  window: { kind: string; from: string; to: string };
  mine: MineReport;
  today: TodayReport;
}

const WINDOWS = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'range', label: 'Range' },
];

const STATUS_LABEL: Record<string, string> = {
  precheck: 'Pre-check',
  scheduled: 'Scheduled',
  confirmed: 'Confirmed',
  assigned: 'Assigned',
  rescheduled: 'Rescheduled',
  deposit_paid: 'Deposit paid',
  waiting_checkin: 'Awaiting check-in',
  checked_in: 'Checked in',
  in_service: 'In service',
  hold: 'On hold',
  completed: 'Completed',
  no_show: 'No-show',
  cancelled: 'Cancelled',
};

const money = (n: number) =>
  `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtTime = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold text-foreground">{value}</div>
      {sub ? <div className="mt-0.5 text-[12px] text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function StatusRows({ rows }: { rows: StatusCount[] }) {
  if (rows.length === 0) {
    return <p className="text-[13px] text-muted-foreground">Nothing in this window.</p>;
  }
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.status} className="flex items-center gap-3">
          <span className="w-32 shrink-0 text-[13px] text-foreground">
            {STATUS_LABEL[r.status] ?? r.status}
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: max > 0 ? `${Math.round((r.count / max) * 100)}%` : '0%' }}
            />
          </div>
          <span className="w-8 shrink-0 text-right text-[13px] font-semibold text-foreground">
            {r.count}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function EmployeeReportsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [win, setWin] = useState('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notAssigned, setNotAssigned] = useState(false);

  const load = useCallback(
    async (windowKey: string, fromDate: string, toDate: string) => {
      if (!userId) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ user_id: userId, window: windowKey });
        if (windowKey === 'range') {
          qs.set('from', fromDate);
          qs.set('to', toDate);
        }
        const res = await fetch(`/api/employee/modules/reports?${qs.toString()}`, {
          cache: 'no-store',
        });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setNotAssigned(true);
          setData(null);
          return;
        }
        if (!res.ok) throw new Error(j.error || 'Failed to load reports');
        setData(j as ReportData);
      } catch (e: any) {
        setError(e.message || 'Failed to load reports');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    if (!userId) return;
    if (win === 'range' && (!from || !to)) {
      setLoading(false);
      return;
    }
    load(win, from, to);
  }, [userId, win, from, to, load]);

  if (notAssigned) {
    return (
      <div className="mx-auto w-full max-w-[1600px] bg-background p-6 md:p-8">
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <BarChart3 className="mx-auto size-8 text-muted-foreground" />
          <h1 className="font-bar mt-3 text-xl font-semibold text-foreground">Reports</h1>
          <p className="mx-auto mt-2 max-w-md text-[13px] text-muted-foreground">
            Reports isn&rsquo;t part of your role right now. Management sets the areas in each
            person&rsquo;s role.
          </p>
        </div>
      </div>
    );
  }

  const windowLabel = data
    ? `${data.window.from}${data.window.to !== data.window.from ? ` → ${data.window.to}` : ''}`
    : '';

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-bar flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
            <BarChart3 className="size-6" /> Reports
          </h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Your work by window, and your shop&rsquo;s day at a glance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {WINDOWS.map((w) => (
            <button
              key={w.key}
              type="button"
              onClick={() => setWin(w.key)}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-[13px]',
                win === w.key
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-foreground hover:bg-muted',
              )}
            >
              {w.label}
            </button>
          ))}
          {win === 'range' && (
            <>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="rounded-lg border border-border bg-card px-2 py-1.5 text-[13px] text-foreground"
              />
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="rounded-lg border border-border bg-card px-2 py-1.5 text-[13px] text-foreground"
              />
            </>
          )}
        </div>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading reports…
        </p>
      ) : error ? (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-[13px] text-destructive">
          {error}
        </p>
      ) : data ? (
        <>
          <section className="rounded-xl border border-border bg-card shadow-card">
            <div className="border-b border-border px-5 py-4">
              <h2 className="font-bar text-lg font-semibold text-foreground">My work</h2>
              <p className="text-[12px] text-muted-foreground">
                {windowLabel} · appointments where you are the assigned groomer
              </p>
            </div>
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat
                  label="On the book"
                  value={String(data.mine.appointmentsTotal)}
                  sub={`${data.mine.completedInWindow} completed in window`}
                />
                <Stat
                  label="Hours clocked"
                  value={String(data.mine.clockedHours)}
                  sub={
                    data.mine.openClockEntries > 0
                      ? `${data.mine.clockEntries} entries · clocked in now`
                      : `${data.mine.clockEntries} time entries`
                  }
                />
                <Stat
                  label="Shifts scheduled"
                  value={String(data.mine.scheduledShifts)}
                  sub={`${data.mine.scheduledHours} scheduled hours`}
                />
                <Stat
                  label="Commissions earned"
                  value={money(data.mine.commissions.total)}
                  sub={`${data.mine.commissions.lines} entries · ${money(data.mine.commissions.pending)} pending / ${money(data.mine.commissions.approved)} approved / ${money(data.mine.commissions.paid)} paid`}
                />
              </div>
              <div>
                <h3 className="mb-2 text-[13px] font-semibold text-foreground">
                  Appointments by status
                </h3>
                <StatusRows rows={data.mine.appointmentsByStatus} />
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-card shadow-card">
            <div className="border-b border-border px-5 py-4">
              <h2 className="font-bar text-lg font-semibold text-foreground">Today at the shop</h2>
              <p className="text-[12px] text-muted-foreground">
                {data.today.date} · counts for the whole shop, no customer details
              </p>
            </div>
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Appointments today" value={String(data.today.appointmentsTotal)} />
                <Stat label="In service now" value={String(data.today.inServiceNow)} />
                <Stat label="Completed today" value={String(data.today.completedToday)} />
                <Stat
                  label="Open & unassigned"
                  value={String(data.today.unassignedOpen)}
                />
              </div>
              <div>
                <h3 className="mb-2 text-[13px] font-semibold text-foreground">
                  Appointments by status
                </h3>
                <StatusRows rows={data.today.appointmentsByStatus} />
              </div>
              <div>
                <h3 className="mb-2 text-[13px] font-semibold text-foreground">On shift today</h3>
                {data.today.roster.length === 0 ? (
                  <p className="text-[13px] text-muted-foreground">No shifts published today.</p>
                ) : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {data.today.roster.map((r) => (
                      <li
                        key={r.staffId + (r.startsAt || '')}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                      >
                        <div>
                          <span className="text-[13px] font-medium text-foreground">{r.name}</span>
                          {r.role ? (
                            <span className="ml-2 text-[12px] text-muted-foreground">{r.role}</span>
                          ) : null}
                        </div>
                        <span className="text-[12px] text-muted-foreground">
                          {fmtTime(r.startsAt)} – {fmtTime(r.endsAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
