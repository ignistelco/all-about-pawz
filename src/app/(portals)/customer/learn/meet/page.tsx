'use client';

// ============================================================================
// Learn Meet (Customer Portal Tree §6.16.13) — live sessions over
// lms.live_sessions for the learner's enrolled courses: upcoming vs
// past, expandable session detail (description, provider, times),
// join links out to the session's meeting provider (sessions run on
// the provider — there is no in-app call surface to fake), recording
// links after a session, and a Remind me action that writes a real
// lms.learner_reminders row for 30 minutes before the start.
// ============================================================================

import { useMemo, useState } from 'react';
import { Bell, BellRing, ChevronDown, ExternalLink, PlayCircle, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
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

interface MeetPayload {
  sessions: SessionRow[];
  reminderTimes: string[];
  courses?: { id: string; title: string }[];
}

function remindAtFor(s: SessionRow): string | null {
  if (!s.scheduledStart) return null;
  const t = new Date(s.scheduledStart).getTime();
  if (Number.isNaN(t)) return null;
  return new Date(t - 30 * 60 * 1000).toISOString();
}

export default function LearnMeetPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<MeetPayload>('meet');
  const sessions = useMemo(() => data?.sessions ?? [], [data]);
  const reminderTimes = useMemo(() => new Set(data?.reminderTimes ?? []), [data]);
  const blocked = unauthorized || !!pageError || loading;

  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [justSet, setJustSet] = useState<Set<string>>(new Set());
  // §6.16.13.3 — schedule a meeting for one of my courses.
  const courses = data?.courses ?? [];
  const [schedCourse, setSchedCourse] = useState('');
  const [schedTitle, setSchedTitle] = useState('');
  const [schedWhen, setSchedWhen] = useState('');
  const [schedMinutes, setSchedMinutes] = useState('30');
  const [schedLink, setSchedLink] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [schedDone, setSchedDone] = useState(false);

  const schedule = async () => {
    if (scheduling) return;
    setScheduling(true);
    setActionError(null);
    setSchedDone(false);
    try {
      const res = await fetch('/api/customer/learn/sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: 'meet',
          action: 'schedule',
          courseId: schedCourse || courses[0]?.id,
          title: schedTitle.trim(),
          startsAt: schedWhen ? new Date(schedWhen).toISOString() : '',
          durationMinutes: Number(schedMinutes) || 30,
          meetingUrl: schedLink.trim(),
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        setActionError(
          d?.error === 'meeting_in_past'
            ? 'Pick a time in the future.'
            : d?.error === 'invalid_meeting_url'
              ? 'Enter a valid https:// meeting link, or leave it blank.'
              : d?.error === 'not_enrolled'
                ? 'You can only schedule for a course you are enrolled in.'
                : 'That meeting could not be scheduled. Please try again.',
        );
        return;
      }
      setSchedTitle('');
      setSchedWhen('');
      setSchedLink('');
      setSchedDone(true);
      reload();
    } catch {
      setActionError('That meeting could not be scheduled. Please try again.');
    } finally {
      setScheduling(false);
    }
  };

  const now = Date.now();
  const upcoming = sessions.filter(
    (s) => !s.scheduledStart || new Date(s.scheduledStart).getTime() >= now,
  );
  const past = sessions.filter(
    (s) => s.scheduledStart && new Date(s.scheduledStart).getTime() < now,
  );

  const remind = async (s: SessionRow) => {
    setBusyId(s.id);
    setActionError(null);
    try {
      const res = await fetch('/api/customer/learn/sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'meet', action: 'remind', sessionId: s.id }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        setActionError(
          d?.error === 'reminder_in_past'
            ? 'That session starts too soon (or has passed) for a 30-minutes-before reminder.'
            : 'That reminder could not be set. Please try again.',
        );
        return;
      }
      setJustSet((prev) => new Set(prev).add(s.id));
      reload();
    } catch {
      setActionError('That reminder could not be set. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const hasReminder = (s: SessionRow) => {
    const at = remindAtFor(s);
    return justSet.has(s.id) || (at != null && reminderTimes.has(at));
  };

  const sessionCard = (s: SessionRow, isPast: boolean) => {
    const open = openId === s.id;
    return (
      <article key={s.id} className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[15.5px] font-semibold leading-snug text-foreground">{s.title}</h2>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {s.courseTitle ? `${s.courseTitle} · ` : ''}
              {prettyDateTime(s.scheduledStart) ?? 'Time to be announced'}
              {s.sessionType ? ` · ${s.sessionType.replace(/_/g, ' ')}` : ''}
              {s.status ? ` · ${s.status.replace(/_/g, ' ')}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {!isPast && s.meetingUrl && (
              <a
                href={s.meetingUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-[12px] font-bold uppercase tracking-[0.1em] text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Video className="size-4" /> Join
              </a>
            )}
            {!isPast && !s.meetingUrl && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12px] font-semibold text-muted-foreground">
                No video link yet — this meeting has no video room attached, so there is no call to join.
              </span>
            )}
            {isPast && s.recordingUrl && (
              <a
                href={s.recordingUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-[12px] font-bold uppercase tracking-[0.1em] text-foreground transition-colors hover:border-primary/50"
              >
                <PlayCircle className="size-4" /> Recording
              </a>
            )}
            {!isPast &&
              (hasReminder(s) ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-3 py-2 text-[12px] font-semibold text-primary">
                  <BellRing className="size-4" /> Reminder set
                </span>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => remind(s)}
                  disabled={busyId === s.id}
                  className="h-9 rounded-lg px-3 text-[12px] font-semibold"
                >
                  <Bell className="mr-1.5 size-4" />
                  {busyId === s.id ? 'Setting…' : 'Remind me'}
                </Button>
              ))}
            <button
              onClick={() => setOpenId(open ? null : s.id)}
              aria-expanded={open}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-[12px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
            >
              Details
              <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
            </button>
          </div>
        </div>
        {open && (
          <div className="mt-3 space-y-2 border-t pt-3">
            {s.description ? (
              <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground/85">
                {s.description}
              </p>
            ) : (
              <p className="text-[13px] text-muted-foreground">
                The instructor hasn&apos;t added a description for this session.
              </p>
            )}
            <p className="text-[12.5px] text-muted-foreground">
              {s.scheduledStart ? `Starts ${prettyDateTime(s.scheduledStart)}` : ''}
              {s.scheduledEnd ? ` · Ends ${prettyDateTime(s.scheduledEnd)}` : ''}
              {s.meetingProvider ? ` · Runs on ${s.meetingProvider}` : ''}
            </p>
            {!isPast && s.meetingUrl && (
              <p className="text-[12.5px] text-muted-foreground">
                Joining opens the session in {s.meetingProvider || 'the meeting app'} — the call
                itself runs there, not inside Learn.
              </p>
            )}
            {isPast && !s.recordingUrl && (
              <p className="text-[12.5px] text-muted-foreground">
                No recording has been posted for this session yet.
              </p>
            )}
            {isPast && s.recordingUrl && (
              <a
                href={s.recordingUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-primary underline-offset-2 hover:underline"
              >
                <ExternalLink className="size-3.5" /> Watch the recording
              </a>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <LearnSectionShell
      active="meet"
      title="Meet"
      intro="Live sessions for your courses — join links when a session is scheduled, recordings after."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {actionError && (
        <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-[12.5px] font-medium text-destructive">
          {actionError}
        </p>
      )}
      {!blocked && courses.length > 0 && (
        <section aria-label="Schedule a meeting" className="mb-6 rounded-xl border bg-card p-5 shadow-sm">
          <h2 className="text-[15px] font-semibold text-foreground">Schedule a meeting</h2>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            Book a study or check-in session for one of your courses — it appears on this page
            for you and your course group, with the reminder control like any live session.
            Add your own meeting link and the session gets a Join button; without one it
            lists as a scheduled session with no video room.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <select
              value={schedCourse || courses[0]?.id || ''}
              onChange={(e) => setSchedCourse(e.target.value)}
              aria-label="Course"
              className="h-10 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <input
              value={schedTitle}
              onChange={(e) => setSchedTitle(e.target.value)}
              placeholder="Meeting title — e.g. Week 3 study group"
              maxLength={200}
              aria-label="Meeting title"
              className="h-10 min-w-56 flex-1 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
            />
            <input
              type="datetime-local"
              value={schedWhen}
              onChange={(e) => setSchedWhen(e.target.value)}
              aria-label="Starts at"
              className="h-10 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
            />
            <select
              value={schedMinutes}
              onChange={(e) => setSchedMinutes(e.target.value)}
              aria-label="Duration"
              className="h-10 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
            >
              <option value="30">30 min</option>
              <option value="60">1 hour</option>
              <option value="90">90 min</option>
              <option value="120">2 hours</option>
            </select>
            <input
              value={schedLink}
              onChange={(e) => setSchedLink(e.target.value)}
              placeholder="Meeting link (optional) — your Zoom or Meet room"
              maxLength={2000}
              aria-label="Meeting link (optional)"
              className="h-10 min-w-56 flex-1 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={() => void schedule()}
              disabled={scheduling || !schedTitle.trim() || !schedWhen}
              className="h-10 rounded-lg bg-primary px-4 text-[12px] font-bold uppercase tracking-[0.1em] text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {scheduling ? 'Scheduling…' : 'Schedule'}
            </button>
          </div>
          {schedDone && (
            <p className="mt-2 text-[12.5px] font-medium text-primary">Meeting scheduled — find it under Upcoming below.</p>
          )}
        </section>
      )}
      {!blocked && sessions.length === 0 && (
        <LearnEmptyState icon={Video} title="No live sessions scheduled">
          Your courses don&apos;t have any live sessions coming up. When an
          instructor schedules one, its join link appears here.
        </LearnEmptyState>
      )}
      {!blocked && sessions.length > 0 && (
        <div className="space-y-6">
          {upcoming.length > 0 && (
            <section aria-label="Upcoming sessions" className="space-y-3">
              <h2 className="text-[15px] font-semibold text-foreground">Upcoming</h2>
              {upcoming.map((s) => sessionCard(s, false))}
            </section>
          )}
          {past.length > 0 && (
            <section aria-label="Past sessions" className="space-y-3">
              <h2 className="text-[15px] font-semibold text-foreground">Past sessions</h2>
              {past.map((s) => sessionCard(s, true))}
            </section>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
