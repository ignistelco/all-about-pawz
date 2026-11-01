'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

// Shared month-grid calendar over the merged appointment events
// (vet consults + grooming + LMS, customer side; consults + declared
// availability windows, vet side). A day cell lists its events; the
// detail list below the grid carries Join links only where the event
// is actually joinable (joinable === true with a meetingUrl) — a
// learner-scheduled or unminted session never renders a Join link.
export interface AppointmentCalendarEvent {
  id: string;
  kind: string;
  title: string;
  detail: string | null;
  startsAt: string | null;
  endsAt: string | null;
  status: string | null;
  href: string | null;
  meetingUrl: string | null;
  joinable: boolean;
}

const KIND_LABEL: Record<string, string> = {
  vet_consult: 'Vet consult',
  grooming: 'Grooming',
  live_session: 'Live session',
  cohort_event: 'Cohort event',
  assignment_due: 'Assignment due',
  availability: 'Availability',
};

function dayKey(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export function AppointmentCalendar({ endpoint, title, intro }: {
  endpoint: string;
  title: string;
  intro: string;
}) {
  const [events, setEvents] = useState<AppointmentCalendarEvent[]>([]);
  const [partial, setPartial] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  useEffect(() => {
    fetch(endpoint, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { events: [] }))
      .then((j) => {
        setEvents(Array.isArray(j.events) ? j.events : []);
        setPartial(Array.isArray(j.partial) ? j.partial : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [endpoint]);

  const byDay = useMemo(() => {
    const m = new Map<string, AppointmentCalendarEvent[]>();
    for (const e of events) {
      const k = dayKey(e.startsAt);
      if (!k) continue;
      const arr = m.get(k) ?? [];
      arr.push(e);
      m.set(k, arr);
    }
    return m;
  }, [events]);

  const cells = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const out: Array<{ date: Date; key: string } | null> = [];
    for (let i = 0; i < startOffset; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month, d);
      out.push({ date, key: date.toISOString().slice(0, 10) });
    }
    return out;
  }, [cursor]);

  const monthLabel = cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const selectedEvents = selectedDay ? (byDay.get(selectedDay) ?? []) : [];
  const upcoming = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return events
      .filter((e) => (dayKey(e.startsAt) ?? '') >= today)
      .sort((a, b) => String(a.startsAt || '').localeCompare(String(b.startsAt || '')))
      .slice(0, 30);
  }, [events]);

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <CalendarDays className="size-5" /> {title}
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">{intro}</p>
        {partial.length > 0 && (
          <p className="text-[12px] text-muted-foreground mt-1">
            Some calendars could not be loaded just now: {partial.join(', ')} — the events shown are complete for the rest.
          </p>
        )}
      </div>

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading your calendar…</p>
      ) : events.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
          <CalendarDays className="size-8 mx-auto text-muted-foreground/50" />
          <p className="text-[14px] font-medium mt-3">Nothing on your calendar yet</p>
          <p className="text-[13px] text-muted-foreground mt-1 max-w-md mx-auto">
            Booked consults, grooming appointments, and class events will appear here as they are scheduled.
          </p>
        </div>
      ) : (
        <>
          <div className="bg-card border border-border rounded-xl shadow-card p-4">
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border"
                aria-label="Previous month"
              >
                <ChevronLeft className="size-4" />
              </button>
              <p className="text-[14px] font-semibold">{monthLabel}</p>
              <button
                type="button"
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border"
                aria-label="Next month"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted-foreground">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((cell, i) => {
                if (!cell) return <div key={`blank-${i}`} />;
                const dayEvents = byDay.get(cell.key) ?? [];
                const isSelected = selectedDay === cell.key;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDay(isSelected ? null : cell.key)}
                    className={cn(
                      'min-h-[64px] rounded-lg border p-1.5 text-left align-top',
                      isSelected ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/40',
                    )}
                  >
                    <span className="text-[12px] font-semibold">{cell.date.getDate()}</span>
                    <span className="mt-0.5 block space-y-0.5">
                      {dayEvents.slice(0, 3).map((e) => (
                        <span key={e.id} className="block truncate text-[10px] text-muted-foreground">
                          {e.title}
                        </span>
                      ))}
                      {dayEvents.length > 3 && (
                        <span className="block text-[10px] text-muted-foreground">+{dayEvents.length - 3} more</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedDay && (
            <div className="bg-card border border-border rounded-xl shadow-card p-5 space-y-3">
              <h2 className="text-[14px] font-semibold">
                {new Date(`${selectedDay}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
              </h2>
              {selectedEvents.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">Nothing scheduled that day.</p>
              ) : (
                selectedEvents.map((e) => (
                  <EventRow key={e.id} e={e} />
                ))
              )}
            </div>
          )}

          <div className="bg-card border border-border rounded-xl shadow-card p-5 space-y-3">
            <h2 className="text-[14px] font-semibold">Upcoming</h2>
            {upcoming.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">Nothing upcoming.</p>
            ) : (
              upcoming.map((e) => <EventRow key={e.id} e={e} />)
            )}
          </div>
        </>
      )}
    </div>
  );
}

function EventRow({ e }: { e: AppointmentCalendarEvent }) {
  const when = e.startsAt
    ? new Date(e.startsAt).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'Time to be announced';
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-[13px] font-medium">{e.title}</p>
        <p className="text-[12px] text-muted-foreground">
          {KIND_LABEL[e.kind] ?? e.kind} · {when}
          {e.status ? ` · ${e.status}` : ''}
          {e.detail ? ` · ${e.detail}` : ''}
        </p>
      </div>
      <div className="flex gap-2 shrink-0">
        {e.joinable && e.meetingUrl && (
          <a href={e.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-[12px] font-semibold text-primary-foreground">
            Join
          </a>
        )}
        {e.kind === 'live_session' && !e.joinable && (
          <span className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-[12px] text-muted-foreground">
            No video link yet
          </span>
        )}
        {e.href && (
          <Link href={e.href} className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-[12px] font-medium">
            Open
          </Link>
        )}
      </div>
    </div>
  );
}
