'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownWideNarrow,
  BarChart3,
  ClipboardList,
  MessageSquareQuote,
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

interface GradeRow {
  id: string;
  itemType: string | null;
  title: string;
  courseId: string | null;
  courseTitle: string | null;
  score: number | null;
  maxScore: number | null;
  percentage: number | null;
  letterGrade: string | null;
  status: string | null;
  feedback: string | null;
  gradedAt: string | null;
}

interface GradesPayload {
  summary: {
    gradedCount: number;
    completedCount: number;
    averagePercentage: number | null;
    highestPercentage: number | null;
    lateCount: number;
    missingCount: number;
  };
  subjects: string[];
  subjectPerformance: {
    courseTitle: string;
    gradedCount: number;
    averagePercentage: number | null;
  }[];
  recentFeedback: {
    id: string;
    title: string;
    courseTitle: string | null;
    feedback: string;
    gradedAt: string | null;
  }[];
  grades: GradeRow[];
}

type SortKey = 'newest' | 'oldest' | 'highest' | 'lowest' | 'title';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'newest', label: 'Newest first' },
  { key: 'oldest', label: 'Oldest first' },
  { key: 'highest', label: 'Highest score' },
  { key: 'lowest', label: 'Lowest score' },
  { key: 'title', label: 'Title A–Z' },
];

function scoreText(g: GradeRow): string {
  if (g.score != null && g.maxScore != null) return `${g.score} / ${g.maxScore}`;
  if (g.percentage != null) return `${g.percentage}%`;
  return '—';
}

function StatusBadge({ status }: { status: string | null }) {
  const label = status ? status.replaceAll('_', ' ') : '—';
  const tone =
    status === 'released'
      ? 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-400'
      : 'bg-muted text-muted-foreground';
  return (
    <span
      className={cn(
        'inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide',
        tone,
      )}
    >
      {label}
    </span>
  );
}

// The §6.16.5.2.1 average-score gauge: a real semicircular gauge,
// not a numeric card.
function AverageGauge({ average }: { average: number | null }) {
  const value = average ?? 0;
  const clamped = Math.max(0, Math.min(100, value));
  const r = 54;
  const circumference = Math.PI * r;
  const filled = (clamped / 100) * circumference;
  return (
    <div className="flex items-center gap-5">
      <svg width="140" height="80" viewBox="0 0 140 80" role="img" aria-label={`Average score ${average == null ? 'not yet available' : `${average} percent`}`}>
        <path
          d="M 10 70 A 54 54 0 0 1 130 70"
          fill="none"
          stroke="currentColor"
          strokeWidth="12"
          strokeLinecap="round"
          className="text-muted"
        />
        <path
          d="M 10 70 A 54 54 0 0 1 130 70"
          fill="none"
          stroke="currentColor"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference}`}
          className="text-primary"
        />
      </svg>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Average score
        </p>
        <p className="mt-1 text-[26px] font-semibold tabular-nums text-foreground">
          {average == null ? '—' : `${average}%`}
        </p>
      </div>
    </div>
  );
}

export default function LearnGradesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<GradesPayload>('grades');
  const grades = data?.grades ?? [];
  const summary = data?.summary;
  const subjects = data?.subjects ?? [];
  const subjectPerformance = data?.subjectPerformance ?? [];
  const recentFeedback = data?.recentFeedback ?? [];
  const blocked = unauthorized || !!pageError || loading;
  const [subject, setSubject] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('newest');

  const visible = useMemo(() => {
    const list = grades.filter((g) => subject == null || (g.courseTitle ?? 'Course') === subject);
    const byTime = (g: GradeRow) => (g.gradedAt ? new Date(g.gradedAt).getTime() : 0);
    const pct = (g: GradeRow) => g.percentage ?? -1;
    switch (sort) {
      case 'oldest':
        return [...list].sort((a, b) => byTime(a) - byTime(b));
      case 'highest':
        return [...list].sort((a, b) => pct(b) - pct(a));
      case 'lowest':
        return [...list].sort((a, b) => pct(a) - pct(b));
      case 'title':
        return [...list].sort((a, b) => a.title.localeCompare(b.title));
      case 'newest':
      default:
        return [...list].sort((a, b) => byTime(b) - byTime(a));
    }
  }, [grades, subject, sort]);

  return (
    <LearnSectionShell
      active="grades"
      title="Grades"
      intro="Your grade book — every scored item, its feedback, and where you stand."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked &&
        grades.length === 0 &&
        !(summary && summary.completedCount + summary.lateCount + summary.missingCount > 0) && (
          <LearnEmptyState icon={Trophy} title="No grades yet">
            Nothing has been graded for you yet. When an instructor grades your
            work, the score and feedback land here.
          </LearnEmptyState>
        )}
      {!blocked && summary && (grades.length > 0 || summary.completedCount + summary.lateCount + summary.missingCount > 0) && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border bg-card p-5 shadow-sm sm:col-span-2 xl:col-span-1">
              <AverageGauge average={summary.averagePercentage} />
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Highest grade
              </p>
              <p className="mt-2 text-[24px] font-semibold tabular-nums text-foreground">
                {summary.highestPercentage != null ? `${summary.highestPercentage}%` : '—'}
              </p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                across {summary.gradedCount} graded {summary.gradedCount === 1 ? 'item' : 'items'}
              </p>
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Assignments completed
              </p>
              <p className="mt-2 text-[24px] font-semibold tabular-nums text-foreground">
                {summary.completedCount}
              </p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                work you have turned in, graded or not
              </p>
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Late · Missing
              </p>
              <p className="mt-2 text-[24px] font-semibold tabular-nums text-foreground">
                {summary.lateCount}
                <span className="mx-1.5 text-muted-foreground/50">·</span>
                {summary.missingCount}
              </p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                late submissions · assignments still missing
              </p>
            </div>
          </div>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-5">
              {subjects.length > 1 && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter grades by subject">
                  <button
                    onClick={() => setSubject(null)}
                    aria-pressed={subject == null}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                      subject == null
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground',
                    )}
                  >
                    All subjects
                  </button>
                  {subjects.map((s) => (
                    <button
                      key={s}
                      onClick={() => setSubject(s)}
                      aria-pressed={subject === s}
                      className={cn(
                        'rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                        subject === s
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground',
                      )}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end">
                <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-muted-foreground">
                  <ArrowDownWideNarrow className="size-4" aria-hidden="true" />
                  <span className="sr-only">Sort grades</span>
                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortKey)}
                    className="h-9 rounded-lg border bg-card px-2.5 text-[12.5px] font-semibold text-foreground outline-none focus:border-primary"
                  >
                    {SORTS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {visible.length === 0 ? (
                <LearnEmptyState icon={Trophy} title="Nothing here">
                  No grades in this subject yet.
                </LearnEmptyState>
              ) : (
                <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
                  <table className="w-full min-w-[640px] border-collapse text-left">
                    <caption className="sr-only">
                      Graded items with scores, status, and instructor feedback
                    </caption>
                    <thead>
                      <tr className="border-b bg-muted/40">
                        {['Item', 'Course', 'Type', 'Status', 'Score', 'Graded'].map((h) => (
                          <th
                            key={h}
                            scope="col"
                            className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {visible.map((g) => (
                        <tr key={g.id} className="align-top">
                          <td className="px-5 py-4">
                            <p className="text-[14px] font-semibold text-foreground">{g.title}</p>
                            {g.feedback && (
                              <p className="mt-2 max-w-md rounded-lg bg-muted/50 px-3 py-2 text-[12.5px] leading-relaxed text-muted-foreground">
                                <span className="font-semibold text-foreground">Feedback: </span>
                                {g.feedback}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-4 text-[12.5px] text-muted-foreground">
                            {g.courseTitle ?? 'Course'}
                          </td>
                          <td className="px-5 py-4 text-[12.5px] capitalize text-muted-foreground">
                            {g.itemType ? g.itemType.replaceAll('_', ' ') : '—'}
                          </td>
                          <td className="px-5 py-4">
                            <StatusBadge status={g.status} />
                          </td>
                          <td className="px-5 py-4 text-[14px] font-semibold tabular-nums text-foreground">
                            {scoreText(g)}
                            {g.letterGrade ? (
                              <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                                {g.letterGrade}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-5 py-4 text-[12.5px] text-muted-foreground">
                            {g.gradedAt ? prettyDateTime(g.gradedAt) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <aside className="space-y-4 lg:sticky lg:top-6">
              <section className="rounded-xl border bg-card p-5 shadow-sm">
                <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Grade summary
                </h2>
                <dl className="mt-3 space-y-2 text-[13px]">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Average</dt>
                    <dd className="font-semibold tabular-nums text-foreground">
                      {summary.averagePercentage == null ? '—' : `${summary.averagePercentage}%`}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Highest</dt>
                    <dd className="font-semibold tabular-nums text-foreground">
                      {summary.highestPercentage == null ? '—' : `${summary.highestPercentage}%`}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Graded items</dt>
                    <dd className="font-semibold tabular-nums text-foreground">{summary.gradedCount}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Completed</dt>
                    <dd className="font-semibold tabular-nums text-foreground">
                      {summary.completedCount}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Late</dt>
                    <dd className="font-semibold tabular-nums text-foreground">{summary.lateCount}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Missing</dt>
                    <dd className="font-semibold tabular-nums text-foreground">
                      {summary.missingCount}
                    </dd>
                  </div>
                </dl>
              </section>

              {subjectPerformance.length > 0 && (
                <section className="rounded-xl border bg-card p-5 shadow-sm">
                  <h2 className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <BarChart3 className="size-3.5" /> Subject performance
                  </h2>
                  <ul className="mt-3 space-y-3">
                    {subjectPerformance.map((s) => (
                      <li key={s.courseTitle}>
                        <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                          <span className="truncate font-medium text-foreground">{s.courseTitle}</span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">
                            {s.averagePercentage == null ? '—' : `${s.averagePercentage}%`}
                          </span>
                        </div>
                        <div
                          className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
                          role="progressbar"
                          aria-valuenow={s.averagePercentage ?? 0}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${s.courseTitle} average`}
                        >
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${s.averagePercentage ?? 0}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="rounded-xl border bg-card p-5 shadow-sm">
                <h2 className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <MessageSquareQuote className="size-3.5" /> Recent feedback
                </h2>
                {recentFeedback.length === 0 ? (
                  <p className="mt-3 text-[13px] text-muted-foreground">
                    No instructor feedback yet. When an instructor leaves a note on your work, it
                    shows up here.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-3">
                    {recentFeedback.map((f) => (
                      <li key={f.id} className="text-[12.5px]">
                        <p className="font-semibold text-foreground">{f.title}</p>
                        <p className="mt-1 leading-relaxed text-muted-foreground">
                          “{f.feedback}”
                        </p>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {f.courseTitle}
                          {f.gradedAt ? ` · ${prettyDateTime(f.gradedAt)}` : ''}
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
                    <Link href="/customer/learn/assignments">
                      <ClipboardList className="mr-2 size-4" /> View my assignments
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="h-9 w-full justify-start rounded-lg text-[12.5px] font-semibold">
                    <Link href="/customer/learn">
                      <Trophy className="mr-2 size-4" /> Back to My Learning
                    </Link>
                  </Button>
                </div>
              </section>
            </aside>
          </div>
        </>
      )}
    </LearnSectionShell>
  );
}
