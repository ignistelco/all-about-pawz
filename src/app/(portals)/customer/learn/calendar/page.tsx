'use client';

// ============================================================================
// Learn Calendar (Customer Portal Tree §6.16.8) — month grid over the
// real calendar payload: live sessions, cohort events, and assignment
// due dates merged by /api/customer/learn/sections?section=calendar,
// color-coded by kind, with month navigation, a kind filter, an
// event-detail panel (time, course, description, location, submission
// status, join/open actions), and the upcoming-assignments strip.
// Empty months render the honest empty state — nothing is invented.
// ============================================================================

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  MapPin,
  Video,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface CalEvent {
  id: string;
  kind: 'live_session' | 'cohort_event' | 'assignment_due';
  title: string;
  detail: string | null;
  courseTitle: string | null;
  description: string | null;
  location: string | null;
  meetingUrl: string | null;
  href: string | null;
  startsAt: string | null;
  endsAt: string | null;
  status: string | null;
}

interface UpcomingAssignment {
  id: string;
  title: string;
  courseTitle: string | null;
  assignmentType: string | null;
}

type KindFilter = 'all' | CalEvent['kind'];

const KIND_META: Record<CalEvent['kind'], { label: string; chip: string; dot: string }> = {
  live_session: {
    label: 'Live session',
    chip: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
    dot: 'bg-emerald-500',
  },
  cohort_event: {
    label: 'Cohort event',
    chip: 'bg-brand-teal/15 text-brand-teal dark:text-brand-teal',
    dot: 'bg-brand-teal',
  },
  assignment_due: {
    label: 'Assignment due',
    chip: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
    dot: 'bg-amber-500',
  },
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function monthLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export default function LearnCalendarPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{
    events: CalEvent[];
    upcomingAssignments?: UpcomingAssignment[];
    readingGoal?: {
      targetBooks: number | null;
      targetMinutes: number | null;
      booksFinished: number;
      minutesRead: number;
    } | null;
  }>('calendar');
  const events = useMemo(() => data?.events ?? [], [data]);
  const upcomingAssignments = data?.upcomingAssignments ?? [];
  const readingGoal = data?.readingGoal ?? null;
  const blocked = unauthorized || !!pageError || loading;

  const [cursor, setCursor] = useState(() => {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), 1);
  });
  const [filter, setFilter] = useState<KindFilter>('all');
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [focusDay, setFocusDay] = useState(() => new Date());
  const [selected, setSelected] = useState<CalEvent | null>(null);

  const visible = useMemo(
    () => (filter === 'all' ? events : events.filter((e) => e.kind === filter)),
    [events, filter],
  );

  const byDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of visible) {
      if (!e.startsAt) continue;
      const d = new Date(e.startsAt);
      if (Number.isNaN(d.getTime())) continue;
      const key = dayKey(d);
      const arr = map.get(key) ?? [];
      arr.push(e);
      map.set(key, arr);
    }
    return map;
  }, [visible]);

  const weekDays = useMemo(() => {
    const base = new Date(focusDay.getFullYear(), focusDay.getMonth(), focusDay.getDate());
    const offset = (base.getDay() + 6) % 7; // Monday-first
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);
    return Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }, [focusDay]);

  const gridDays = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    // Monday-first offset.
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return d;
    });
  }, [cursor]);

  const today = new Date();
  const shiftMonth = (delta: number) =>
    setCursor((c) => new Date(c.getFullYear(), c.getMonth() + delta, 1));

  return (
    <LearnSectionShell
      active="calendar"
      title="Calendar"
      intro="Live sessions, cohort events, and assignment due dates on your schedule."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && events.length === 0 && (
        <LearnEmptyState icon={CalendarDays} title="Nothing scheduled">
          No live sessions, cohort events, or assignment due dates are on
          your calendar. When your courses schedule them, they show up here.
        </LearnEmptyState>
      )}
      {!blocked && events.length > 0 && (
        <div className="space-y-5">
          {/* Month navigation + kind filter (§6.16.8.1 / 8.2 / 8.4) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
                className="flex size-8 items-center justify-center rounded-lg border bg-card text-muted-foreground shadow-sm transition-colors hover:text-foreground"
              >
                <ChevronLeft className="size-4" />
              </button>
              <h2 className="min-w-40 text-center text-[15px] font-semibold text-foreground">
                {monthLabel(cursor)}
              </h2>
              <button
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
                className="flex size-8 items-center justify-center rounded-lg border bg-card text-muted-foreground shadow-sm transition-colors hover:text-foreground"
              >
                <ChevronRight className="size-4" />
              </button>
              <button
                onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}
                className="rounded-lg border bg-card px-2.5 py-1.5 text-[12px] font-semibold text-muted-foreground shadow-sm transition-colors hover:text-foreground"
              >
                Today
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all', label: 'All' },
                  { key: 'live_session', label: 'Sessions' },
                  { key: 'cohort_event', label: 'Events' },
                  { key: 'assignment_due', label: 'Due dates' },
                ] as { key: KindFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  aria-pressed={filter === f.key}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors',
                    filter === f.key
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* View toggle (§6.16.8.1): Month / Week / Day */}
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Calendar view">
            {(['month', 'week', 'day'] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-[12px] font-semibold capitalize transition-colors',
                  view === v ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {v}
              </button>
            ))}
            {view !== 'month' && (
              <span className="ml-2 flex items-center gap-1.5">
                <button
                  onClick={() => setFocusDay((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - (view === 'week' ? 7 : 1)))}
                  aria-label="Previous period"
                  className="flex size-7 items-center justify-center rounded-lg border bg-card text-muted-foreground shadow-sm hover:text-foreground"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  onClick={() => setFocusDay((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + (view === 'week' ? 7 : 1)))}
                  aria-label="Next period"
                  className="flex size-7 items-center justify-center rounded-lg border bg-card text-muted-foreground shadow-sm hover:text-foreground"
                >
                  <ChevronRight className="size-4" />
                </button>
                <span className="text-[12.5px] font-medium text-muted-foreground">
                  {view === 'week'
                    ? `${prettyDate(weekDays[0].toISOString())} – ${prettyDate(weekDays[6].toISOString())}`
                    : prettyDate(focusDay.toISOString())}
                </span>
              </span>
            )}
          </div>

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-5">
          {/* Month grid (§6.16.8.1) */}
          {view === 'month' && (
          <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
            <div className="grid grid-cols-7 border-b bg-muted/40">
              {WEEKDAYS.map((d) => (
                <div key={d} className="px-2 py-2 text-center text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {gridDays.map((d) => {
                const inMonth = d.getMonth() === cursor.getMonth();
                const isToday = dayKey(d) === dayKey(today);
                const dayEvents = byDay.get(dayKey(d)) ?? [];
                return (
                  <div
                    key={d.toISOString()}
                    className={cn(
                      'min-h-24 border-b border-r p-1.5 [&:nth-child(7n)]:border-r-0',
                      !inMonth && 'bg-muted/25 text-muted-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex size-6 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums',
                        isToday && 'bg-primary text-primary-foreground',
                      )}
                    >
                      {d.getDate()}
                    </span>
                    <div className="mt-1 space-y-1">
                      {dayEvents.slice(0, 3).map((e) => (
                        <button
                          key={e.id}
                          onClick={() => setSelected(e)}
                          className={cn(
                            'flex w-full items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium',
                            KIND_META[e.kind].chip,
                          )}
                        >
                          <span className={cn('size-1.5 shrink-0 rounded-full', KIND_META[e.kind].dot)} />
                          <span className="truncate">{e.title}</span>
                        </button>
                      ))}
                      {dayEvents.length > 3 && (
                        <p className="px-1.5 text-[10.5px] font-medium text-muted-foreground">
                          +{dayEvents.length - 3} more
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          )}
          {view === 'week' && (
            <div className="grid grid-cols-7 gap-2">
              {weekDays.map((d) => {
                const dayEvents = byDay.get(dayKey(d)) ?? [];
                const isToday = dayKey(d) === dayKey(today);
                return (
                  <div key={d.toISOString()} className="min-h-32 rounded-xl border bg-card p-2 shadow-sm">
                    <p className={cn('text-[11px] font-bold uppercase tracking-wide', isToday ? 'text-primary' : 'text-muted-foreground')}>
                      {WEEKDAYS[(d.getDay() + 6) % 7]} {d.getDate()}
                    </p>
                    <div className="mt-1.5 space-y-1">
                      {dayEvents.length === 0 && <p className="text-[11px] text-muted-foreground">—</p>}
                      {dayEvents.map((e) => (
                        <button key={e.id} onClick={() => setSelected(e)} className={cn('flex w-full items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium', KIND_META[e.kind].chip)}>
                          <span className={cn('size-1.5 shrink-0 rounded-full', KIND_META[e.kind].dot)} />
                          <span className="truncate">{e.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {view === 'day' && (
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <h3 className="text-[14.5px] font-semibold text-foreground">{prettyDate(focusDay.toISOString())}</h3>
              <div className="mt-3 space-y-2">
                {(byDay.get(dayKey(focusDay)) ?? []).length === 0 && (
                  <p className="text-[13px] text-muted-foreground">Nothing scheduled this day.</p>
                )}
                {(byDay.get(dayKey(focusDay)) ?? []).map((e) => (
                  <button key={e.id} onClick={() => setSelected(e)} className="flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors hover:bg-muted/50">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn('size-2 shrink-0 rounded-full', KIND_META[e.kind].dot)} />
                      <span className="truncate text-[13.5px] font-medium text-foreground">{e.title}</span>
                    </span>
                    <span className="shrink-0 text-[12px] text-muted-foreground">{prettyDateTime(e.startsAt) ?? ''}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Event detail (§6.16.8.3 / §6.16.8.8) */}
          {selected && (
            <section aria-label="Event detail" className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className={cn('rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide', KIND_META[selected.kind].chip)}>
                    {KIND_META[selected.kind].label}
                  </span>
                  <h3 className="mt-2 text-[16px] font-semibold text-foreground">{selected.title}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3.5" />
                      {prettyDateTime(selected.startsAt) ?? 'Date to be announced'}
                      {selected.endsAt && selected.endsAt !== selected.startsAt
                        ? ` – ${prettyDateTime(selected.endsAt)}`
                        : ''}
                    </span>
                    {selected.courseTitle && <span>{selected.courseTitle}</span>}
                    {selected.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3.5" /> {selected.location}
                      </span>
                    )}
                    {selected.kind === 'assignment_due' && selected.status && (
                      <span>Status: {selected.status.replaceAll('_', ' ')}</span>
                    )}
                  </p>
                  {selected.description && (
                    <p className="mt-2.5 max-w-2xl text-[13.5px] leading-relaxed text-foreground/85">
                      {selected.description}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col gap-2">
                  {selected.meetingUrl && (
                    <a
                      href={selected.meetingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-[12px] font-bold uppercase tracking-[0.1em] text-primary-foreground transition-opacity hover:opacity-90"
                    >
                      <Video className="size-4" /> Join session
                    </a>
                  )}
                  {selected.href && (
                    <Link
                      href={selected.href}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border px-4 py-2 text-[12px] font-bold uppercase tracking-[0.1em] text-foreground transition-colors hover:border-primary/50"
                    >
                      <ExternalLink className="size-4" />
                      {selected.kind === 'assignment_due' ? 'Open assignment' : 'Open in Learn'}
                    </Link>
                  )}
                  <button
                    onClick={() => setSelected(null)}
                    className="text-[12px] font-semibold text-muted-foreground underline-offset-2 hover:underline"
                  >
                    Close
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Reading goal banner (§6.16.8.4.4) */}
          </div>
          <aside className="space-y-4">
            {/* Upcoming events (§6.16.8.4.1) */}
            <section aria-label="Upcoming events" className="rounded-xl border bg-card p-4 shadow-sm">
              <h3 className="text-[13px] font-semibold text-foreground">Upcoming events</h3>
              <ul className="mt-2.5 space-y-1">
                {visible
                  .filter((e) => e.startsAt && new Date(e.startsAt).getTime() >= new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime())
                  .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)))
                  .slice(0, 5)
                  .map((e) => (
                    <li key={e.id}>
                      <button onClick={() => setSelected(e)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/60">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className={cn('size-1.5 shrink-0 rounded-full', KIND_META[e.kind].dot)} />
                          <span className="truncate text-[12.5px] font-medium text-foreground">{e.title}</span>
                        </span>
                        <span className="shrink-0 text-[11.5px] text-muted-foreground">{prettyDate(e.startsAt)}</span>
                      </button>
                    </li>
                  ))}
                {visible.filter((e) => e.startsAt && new Date(e.startsAt).getTime() >= new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()).length === 0 && (
                  <li className="px-2 py-1 text-[12.5px] text-muted-foreground">Nothing coming up.</li>
                )}
              </ul>
            </section>
            {/* Quick actions (§6.16.8.4.3) */}
            <section aria-label="Quick actions" className="rounded-xl border bg-card p-4 shadow-sm">
              <h3 className="text-[13px] font-semibold text-foreground">Quick actions</h3>
              <div className="mt-2.5 grid gap-1.5">
                {[
                  { href: '/customer/learn/assignments', label: 'View assignments' },
                  { href: '/customer/learn/meet', label: 'Join or schedule a session' },
                  { href: '/customer/learn/grades', label: 'Check grades' },
                  { href: '/customer/learn/books', label: 'Continue reading' },
                ].map((a) => (
                  <Link key={a.href} href={a.href} className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                    {a.label}
                  </Link>
                ))}
              </div>
            </section>
          </aside>
          </div>

          {readingGoal && (readingGoal.targetBooks != null || readingGoal.targetMinutes != null) && (
            <section
              aria-label="Reading goal"
              className="flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3.5"
            >
              <span className="text-[13.5px] font-semibold text-foreground">This month&apos;s reading goal</span>
              {readingGoal.targetBooks != null && (
                <span className="text-[12.5px] text-muted-foreground">
                  {readingGoal.booksFinished} of {readingGoal.targetBooks} books finished
                </span>
              )}
              {readingGoal.targetMinutes != null && (
                <span className="text-[12.5px] text-muted-foreground">
                  {readingGoal.minutesRead} of {readingGoal.targetMinutes} minutes read
                </span>
              )}
              <Link href="/customer/learn/books" className="text-[12.5px] font-semibold text-primary hover:underline">
                Update goal
              </Link>
            </section>
          )}

          {/* Upcoming assignments (§6.16.8.7) */}
          {upcomingAssignments.length > 0 && (
            <section aria-label="Upcoming assignments" className="space-y-2.5">
              <h2 className="text-[15px] font-semibold text-foreground">Upcoming assignments</h2>
              <ol className="space-y-2.5">
                {upcomingAssignments.map((a) => (
                  <li key={a.id}>
                    <Link
                      href="/customer/learn/assignments"
                      className="flex items-baseline justify-between gap-3 rounded-xl border bg-card px-4 py-3.5 shadow-sm transition-colors hover:border-primary/50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-semibold text-foreground">{a.title}</span>
                        <span className="mt-0.5 block text-[12px] text-muted-foreground">
                          {a.courseTitle ?? ''}
                          {a.assignmentType ? ` · ${a.assignmentType.replaceAll('_', ' ')}` : ''}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
