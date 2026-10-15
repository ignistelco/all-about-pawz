'use client';

import { ExternalLink, Video } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface SessionRow {
  id: string;
  title: string;
  description: string | null;
  sessionType: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  status: string | null;
  meetingUrl: string | null;
  meetingProvider: string | null;
  recordingUrl: string | null;
  courseTitle: string | null;
}

export default function LearnMeetPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{ sessions: SessionRow[] }>('meet');
  const sessions = data?.sessions ?? [];
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="meet"
      title="Meet"
      intro="Live sessions for your courses — join links when a session is scheduled, recordings after."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && sessions.length === 0 && (
        <LearnEmptyState icon={Video} title="No live sessions scheduled">
          Your courses don&apos;t have any live sessions coming up. When an
          instructor schedules one, its join link appears here.
        </LearnEmptyState>
      )}
      {!blocked && sessions.length > 0 && (
        <div className="space-y-3">
          {sessions.map((s) => (
            <article key={s.id} className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[15.5px] font-semibold leading-snug text-foreground">{s.title}</h2>
                  <p className="mt-1 text-[12px] text-muted-foreground">
                    {s.courseTitle ? `${s.courseTitle} · ` : ''}
                    {prettyDateTime(s.scheduledStart) ?? 'Time to be announced'}
                    {s.status ? ` · ${s.status.replaceAll('_', ' ')}` : ''}
                  </p>
                </div>
                {s.meetingUrl ? (
                  <a
                    href={s.meetingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-[12px] font-bold uppercase tracking-[0.08em] text-primary-foreground"
                  >
                    Join <ExternalLink className="size-3.5" />
                  </a>
                ) : s.recordingUrl ? (
                  <a
                    href={s.recordingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-4 py-2 text-[12px] font-bold uppercase tracking-[0.08em] text-primary"
                  >
                    Watch recording
                  </a>
                ) : (
                  <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Link pending
                  </span>
                )}
              </div>
              {s.description && (
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{s.description}</p>
              )}
            </article>
          ))}
        </div>
      )}
    </LearnSectionShell>
  );
}
