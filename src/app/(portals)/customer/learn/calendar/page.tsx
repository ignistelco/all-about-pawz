'use client';

import { CalendarDays } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface EventRow {
  id: string;
  kind: 'live_session' | 'cohort_event';
  title: string;
  detail: string | null;
  startsAt: string | null;
  endsAt: string | null;
  status: string | null;
}

export default function LearnCalendarPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{ events: EventRow[] }>('calendar');
  const events = data?.events ?? [];
  const now = Date.now();
  const upcoming = events.filter((e) => !e.startsAt || new Date(e.startsAt).getTime() >= now);
  const past = events.filter((e) => e.startsAt && new Date(e.startsAt).getTime() < now);
  const blocked = unauthorized || !!pageError || loading;

  const row = (e: EventRow) => (
    <li key={e.id} className="flex items-baseline justify-between gap-3 rounded-xl border bg-card px-4 py-3.5 shadow-sm">
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-semibold text-foreground">{e.title}</span>
        <span className="mt-0.5 block text-[12px] text-muted-foreground">
          {e.kind === 'live_session' ? 'Live session' : 'Cohort event'}
          {e.detail ? ` · ${e.detail}` : ''}
          {e.status ? ` · ${e.status.replaceAll('_', ' ')}` : ''}
        </span>
      </span>
      <span className="shrink-0 text-right text-[12px] font-medium tabular-nums text-muted-foreground">
        {prettyDateTime(e.startsAt) ?? 'Date to be announced'}
      </span>
    </li>
  );

  return (
    <LearnSectionShell
      active="calendar"
      title="Calendar"
      intro="Live sessions and cohort events on your schedule."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && events.length === 0 && (
        <LearnEmptyState icon={CalendarDays} title="Nothing scheduled">
          No live sessions or cohort events are on your calendar. When your
          courses schedule them, they show up here.
        </LearnEmptyState>
      )}
      {!blocked && events.length > 0 && (
        <div className="space-y-6">
          {upcoming.length > 0 && (
            <section aria-label="Upcoming" className="space-y-2.5">
              <h2 className="text-[15px] font-semibold text-foreground">Upcoming</h2>
              <ol className="space-y-2.5">{upcoming.map(row)}</ol>
            </section>
          )}
          {past.length > 0 && (
            <section aria-label="Recent" className="space-y-2.5">
              <h2 className="text-[15px] font-semibold text-foreground">Recent</h2>
              <ol className="space-y-2.5">{past.map(row)}</ol>
            </section>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
