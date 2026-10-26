'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlarmClock,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  History,
  Send,
  Trophy,
} from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface AssignmentRow {
  id: string;
  title: string;
  instructions: string | null;
  assignmentType: string | null;
  submissionType: string | null;
  dueDate: string | null;
  lateSubmissionAllowed: boolean;
  courseId: string;
  courseTitle: string;
  submission: {
    id: string;
    status: string | null;
    submittedAt: string | null;
    isLate: boolean;
    hasText: boolean;
  } | null;
}

type Stage = 'todo' | 'submitted' | 'graded' | 'returned' | 'overdue';

// A date-only due date (midnight) means the END of that day, matching
// the submissions API's server-side lateness rule.
const dueDeadlineMs = (dueDate: string): number => {
  const d = new Date(dueDate);
  if (
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0
  ) {
    return d.getTime() + 24 * 60 * 60 * 1000 - 1;
  }
  return d.getTime();
};

const stageOf = (a: AssignmentRow, now: number): Stage => {
  const status = a.submission?.status ?? null;
  if (status === 'graded') return 'graded';
  if (status === 'returned') return 'returned';
  if (status === 'submitted' || status === 'under_review' || status === 'resubmitted') {
    return 'submitted';
  }
  if (a.dueDate && dueDeadlineMs(a.dueDate) < now) return 'overdue';
  return 'todo';
};

const FILTERS: { key: string; label: string; stages: Stage[] | null }[] = [
  { key: 'all', label: 'All', stages: null },
  { key: 'todo', label: 'To do', stages: ['todo', 'returned'] },
  { key: 'submitted', label: 'Turned in', stages: ['submitted'] },
  { key: 'graded', label: 'Graded', stages: ['graded'] },
  { key: 'overdue', label: 'Overdue', stages: ['overdue'] },
];

const STAGE_CHIP: Record<Stage, { label: string; className: string }> = {
  todo: { label: 'Not submitted', className: 'bg-muted text-muted-foreground' },
  submitted: { label: 'Turned in', className: 'bg-primary/10 text-primary' },
  graded: { label: 'Graded', className: 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-400' },
  returned: { label: 'Returned — resubmit', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  overdue: { label: 'Overdue', className: 'bg-destructive/10 text-destructive' },
};

// The §6.16.4.4 status pipeline: every assignment sits somewhere on
// Assigned → Turned in → Under review → Graded, derived from the real
// submission record.
const PIPELINE_STEPS = ['Assigned', 'Turned in', 'Under review', 'Graded'];

function pipelineIndex(a: AssignmentRow): number {
  switch (a.submission?.status) {
    case 'graded':
      return 3;
    case 'under_review':
      return 2;
    case 'submitted':
    case 'resubmitted':
    case 'returned':
      return 1;
    default:
      return 0;
  }
}

function StatusPipeline({ assignment }: { assignment: AssignmentRow }) {
  const current = pipelineIndex(assignment);
  return (
    <ol className="mt-4 flex items-center gap-1" aria-label="Submission progress">
      {PIPELINE_STEPS.map((step, i) => (
        <li key={step} className="flex min-w-0 flex-1 items-center gap-1 last:flex-none">
          <span
            className={cn(
              'flex shrink-0 items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide',
              i < current
                ? 'text-primary'
                : i === current
                  ? 'text-foreground'
                  : 'text-muted-foreground/60',
            )}
          >
            <span
              className={cn(
                'size-2 rounded-full',
                i < current
                  ? 'bg-primary'
                  : i === current
                    ? 'bg-brand-teal'
                    : 'bg-muted-foreground/30',
              )}
            />
            <span className="hidden sm:inline">{step}</span>
          </span>
          {i < PIPELINE_STEPS.length - 1 && (
            <span className={cn('h-px flex-1', i < current ? 'bg-primary' : 'bg-border')} />
          )}
        </li>
      ))}
    </ol>
  );
}

const SUBMIT_ERRORS: Record<string, string> = {
  already_submitted: 'This work is already turned in.',
  late_submissions_closed: 'The due date has passed and late submissions are closed for this assignment.',
  not_enrolled: 'You are not enrolled in this course.',
  assignment_not_found: 'This assignment is no longer available.',
  empty_submission: 'Add your work — text or a file link — before turning it in.',
  invalid_file_url: 'That file link does not look like a valid web address.',
};

function SubmitPanel({
  assignment,
  stage,
  onDone,
}: {
  assignment: AssignmentRow;
  stage: Stage;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit =
    stage === 'todo' ||
    stage === 'returned' ||
    (stage === 'overdue' && assignment.lateSubmissionAllowed);
  if (!canSubmit) return null;

  const wantsText = assignment.submissionType === 'text_entry' || assignment.submissionType == null;
  const wantsLink = !wantsText;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/customer/learn/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: assignment.id,
          textContent: text.trim() ? text : undefined,
          fileUrl: fileUrl.trim() ? fileUrl : undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(SUBMIT_ERRORS[data?.error ?? ''] ?? 'Could not turn in your work. Try again.');
        return;
      }
      setOpen(false);
      onDone();
    } catch {
      setError('Could not turn in your work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="mt-4">
        <Button
          onClick={() => setOpen(true)}
          className="h-9 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.08em]"
        >
          <Send className="mr-1.5 size-3.5" />
          {stage === 'returned' ? 'Resubmit work' : 'Turn in work'}
        </Button>
        {stage === 'overdue' && (
          <span className="ml-3 text-[12px] text-muted-foreground">
            Past due — late submissions are still accepted.
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-lg border bg-muted/30 p-4">
      <p className="text-[13px] font-semibold text-foreground">
        {stage === 'returned' ? 'Resubmit your work' : 'Turn in your work'}
      </p>
      {wantsText ? (
        <label className="mt-3 block">
          <span className="text-[12px] font-medium text-muted-foreground">Your work</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-[13.5px] text-foreground outline-none focus:border-primary"
            placeholder="Write or paste your work here…"
          />
        </label>
      ) : (
        <>
          <label className="mt-3 block">
            <span className="text-[12px] font-medium text-muted-foreground">
              Link to your file
            </span>
            <input
              value={fileUrl}
              onChange={(e) => setFileUrl(e.target.value)}
              type="url"
              inputMode="url"
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-[13.5px] text-foreground outline-none focus:border-primary"
              placeholder="https://… (a share link to your finished work)"
            />
          </label>
          <label className="mt-3 block">
            <span className="text-[12px] font-medium text-muted-foreground">
              Note for your instructor (optional)
            </span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-[13.5px] text-foreground outline-none focus:border-primary"
              placeholder="Anything your instructor should know…"
            />
          </label>
        </>
      )}
      {error && <p className="mt-3 text-[12.5px] font-medium text-destructive">{error}</p>}
      <div className="mt-4 flex gap-2">
        <Button
          onClick={submit}
          disabled={busy}
          className="h-9 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.08em]"
        >
          {busy ? 'Turning in…' : 'Turn in'}
        </Button>
        <Button
          variant="outline"
          onClick={() => setOpen(false)}
          disabled={busy}
          className="h-9 rounded-lg px-4 text-[12px] font-semibold"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

function AssignmentCard({
  assignment,
  stage,
  onSubmitted,
}: {
  assignment: AssignmentRow;
  stage: Stage;
  onSubmitted: () => void;
}) {
  const chip = assignment.submission
    ? {
        label:
          assignment.submission.status === 'under_review'
            ? 'Under review'
            : (STAGE_CHIP[stage]?.label ?? assignment.submission.status ?? 'Turned in'),
        className: STAGE_CHIP[stage].className,
      }
    : STAGE_CHIP[stage];
  return (
    <article className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15.5px] font-semibold leading-snug text-foreground">
            {assignment.title}
          </h2>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {assignment.courseTitle}
            {assignment.assignmentType ? ` · ${assignment.assignmentType.replaceAll('_', ' ')}` : ''}
            {assignment.submissionType ? ` · ${assignment.submissionType.replaceAll('_', ' ')}` : ''}
            {assignment.dueDate ? ` · due ${prettyDateTime(assignment.dueDate)}` : ''}
            {assignment.dueDate && assignment.lateSubmissionAllowed
              ? ' · late submissions accepted'
              : ''}
          </p>
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide',
            chip.className,
          )}
        >
          {chip.label}
          {assignment.submission?.isLate ? ' · late' : ''}
        </span>
      </div>
      {assignment.instructions && (
        <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-muted-foreground">
          {assignment.instructions}
        </p>
      )}
      <StatusPipeline assignment={assignment} />
      {assignment.submission ? (
        <p className="mt-3 text-[12px] text-muted-foreground">
          Turned in {prettyDateTime(assignment.submission.submittedAt) ?? ''}
          {assignment.submission.status === 'returned'
            ? ' — your instructor returned this for another try. Resubmit below.'
            : ' — your instructor reviews turned-in work and grades appear on your Grades page.'}
        </p>
      ) : null}
      <SubmitPanel assignment={assignment} stage={stage} onDone={onSubmitted} />
    </article>
  );
}

export default function LearnAssignmentsPage() {
  const { data, unauthorized, pageError, loading, reload } =
    useLearnSection<{ assignments: AssignmentRow[] }>('assignments');
  const assignments = data?.assignments ?? [];
  const blocked = unauthorized || !!pageError || loading;
  const [filter, setFilter] = useState('all');
  const [pastOpen, setPastOpen] = useState(false);

  const now = Date.now();
  const staged = useMemo(
    () => assignments.map((a) => ({ a, stage: stageOf(a, now) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assignments],
  );
  const counts = useMemo(() => {
    const c: Record<Stage, number> = { todo: 0, submitted: 0, graded: 0, returned: 0, overdue: 0 };
    for (const s of staged) c[s.stage] += 1;
    return c;
  }, [staged]);

  const isPast = (a: AssignmentRow) => a.dueDate != null && new Date(a.dueDate).getTime() < now;
  const activeFilter = FILTERS.find((f) => f.key === filter) ?? FILTERS[0];
  const matches = staged.filter(
    ({ stage }) => activeFilter.stages == null || activeFilter.stages.includes(stage),
  );
  const current = matches.filter(({ a }) => !isPast(a));
  const past = matches.filter(({ a }) => isPast(a));

  const upcoming = staged
    .filter(({ a, stage }) => (stage === 'todo' || stage === 'returned') && a.dueDate)
    .sort((x, y) => String(x.a.dueDate).localeCompare(String(y.a.dueDate)))
    .slice(0, 3);

  return (
    <LearnSectionShell
      active="assignments"
      title="Assignments"
      intro="The work your courses have assigned — turn it in right here, and track it from assigned to graded."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && assignments.length === 0 && (
        <LearnEmptyState icon={ClipboardList} title="No assignments yet">
          None of your enrolled courses have published an assignment yet.
          Assignments appear here as your instructors release them.
        </LearnEmptyState>
      )}
      {!blocked && assignments.length > 0 && (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-5">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter assignments">
              {FILTERS.map((f) => {
                const count =
                  f.stages == null
                    ? assignments.length
                    : staged.filter(({ stage }) => f.stages!.includes(stage)).length;
                return (
                  <button
                    key={f.key}
                    role="tab"
                    aria-selected={filter === f.key}
                    onClick={() => setFilter(f.key)}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                      filter === f.key
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground',
                    )}
                  >
                    {f.label}
                    <span className="ml-1.5 tabular-nums opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>

            {matches.length === 0 && (
              <LearnEmptyState icon={ClipboardList} title="Nothing in this view">
                No assignments match this filter right now.
              </LearnEmptyState>
            )}

            {current.length > 0 && (
              <div className="space-y-3">
                {current.map(({ a, stage }) => (
                  <AssignmentCard key={a.id} assignment={a} stage={stage} onSubmitted={reload} />
                ))}
              </div>
            )}

            {past.length > 0 && (
              <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
                <button
                  onClick={() => setPastOpen((v) => !v)}
                  aria-expanded={pastOpen}
                  className="flex w-full items-center justify-between px-5 py-4 text-left"
                >
                  <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-foreground">
                    <History className="size-4 text-muted-foreground" />
                    Past assignments
                    <span className="text-[12px] font-medium text-muted-foreground">
                      {past.length}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn('size-4 text-muted-foreground transition-transform', pastOpen && 'rotate-180')}
                  />
                </button>
                {pastOpen && (
                  <div className="space-y-3 border-t p-4">
                    {past.map(({ a, stage }) => (
                      <AssignmentCard key={a.id} assignment={a} stage={stage} onSubmitted={reload} />
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>

          <aside className="space-y-4 lg:sticky lg:top-6">
            <section className="rounded-xl border bg-card p-5 shadow-sm">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Assignment summary
              </h2>
              <dl className="mt-3 space-y-2 text-[13px]">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Total assigned</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{assignments.length}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">To do</dt>
                  <dd className="font-semibold tabular-nums text-foreground">
                    {counts.todo + counts.returned}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Turned in</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{counts.submitted}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Graded</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{counts.graded}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="inline-flex items-center gap-1 text-muted-foreground">
                    <AlarmClock className="size-3.5" /> Overdue
                  </dt>
                  <dd className="font-semibold tabular-nums text-foreground">{counts.overdue}</dd>
                </div>
              </dl>
            </section>

            <section className="rounded-xl border bg-card p-5 shadow-sm">
              <h2 className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <CalendarClock className="size-3.5" /> Upcoming assignments
              </h2>
              {upcoming.length === 0 ? (
                <p className="mt-3 text-[13px] text-muted-foreground">
                  Nothing coming due — everything with a due date is turned in.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {upcoming.map(({ a }) => (
                    <li key={a.id} className="text-[13px]">
                      <p className="font-semibold leading-snug text-foreground">{a.title}</p>
                      <p className="mt-0.5 text-[12px] text-muted-foreground">
                        {a.courseTitle} · due {prettyDateTime(a.dueDate)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border bg-card p-5 shadow-sm">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Quick actions
              </h2>
              <div className="mt-3 space-y-2">
                <Button asChild variant="outline" className="h-9 w-full justify-start rounded-lg text-[12.5px] font-semibold">
                  <Link href="/customer/learn/grades">
                    <Trophy className="mr-2 size-4" /> View my grades
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-9 w-full justify-start rounded-lg text-[12.5px] font-semibold">
                  <Link href="/customer/learn/quizzes">
                    <CheckCircle2 className="mr-2 size-4" /> Open quizzes
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-9 w-full justify-start rounded-lg text-[12.5px] font-semibold">
                  <Link href="/customer/learn">
                    <ClipboardList className="mr-2 size-4" /> Back to My Learning
                  </Link>
                </Button>
              </div>
            </section>
          </aside>
        </div>
      )}
    </LearnSectionShell>
  );
}
