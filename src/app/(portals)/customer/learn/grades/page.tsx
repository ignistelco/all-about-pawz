'use client';

import { Trophy } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface GradeRow {
  id: string;
  itemType: string | null;
  title: string;
  courseTitle: string | null;
  score: number | null;
  maxScore: number | null;
  percentage: number | null;
  letterGrade: string | null;
  status: string | null;
  feedback: string | null;
  dueAt: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
}

interface GradesPayload {
  summary: {
    gradedCount: number;
    averagePercentage: number | null;
    highestPercentage: number | null;
    lateCount: number;
  };
  grades: GradeRow[];
}

export default function LearnGradesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<GradesPayload>('grades');
  const grades = data?.grades ?? [];
  const summary = data?.summary;
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="grades"
      title="Grades"
      intro="Your grade book — every scored item, its feedback, and where you stand."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && grades.length === 0 && (
        <LearnEmptyState icon={Trophy} title="No grades yet">
          Nothing has been graded for you yet. When an instructor grades your
          work, the score and feedback land here.
        </LearnEmptyState>
      )}
      {!blocked && grades.length > 0 && summary && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Average score</p>
              <p className="mt-2 text-[24px] font-semibold tabular-nums text-foreground">
                {summary.averagePercentage != null ? `${summary.averagePercentage}%` : '—'}
              </p>
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Highest grade</p>
              <p className="mt-2 text-[24px] font-semibold tabular-nums text-foreground">
                {summary.highestPercentage != null ? `${summary.highestPercentage}%` : '—'}
              </p>
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Graded items</p>
              <p className="mt-2 text-[24px] font-semibold tabular-nums text-foreground">
                {summary.gradedCount}
                {summary.lateCount > 0 && (
                  <span className="ml-2 text-[12px] font-medium text-muted-foreground">
                    · {summary.lateCount} late
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
            <div className="divide-y divide-border">
              {grades.map((g) => (
                <div key={g.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-foreground">{g.title}</p>
                      <p className="mt-0.5 text-[12px] text-muted-foreground">
                        {g.courseTitle ?? 'Course'}
                        {g.itemType ? ` · ${g.itemType.replaceAll('_', ' ')}` : ''}
                        {g.status ? ` · ${g.status.replaceAll('_', ' ')}` : ''}
                      </p>
                    </div>
                    <p className="shrink-0 text-[15px] font-semibold tabular-nums text-foreground">
                      {g.score != null && g.maxScore != null
                        ? `${g.score} / ${g.maxScore}`
                        : g.percentage != null
                          ? `${g.percentage}%`
                          : '—'}
                      {g.letterGrade ? (
                        <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                          {g.letterGrade}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  {g.feedback && (
                    <p className="mt-2 rounded-lg bg-muted/50 px-3 py-2 text-[12.5px] leading-relaxed text-muted-foreground">
                      {g.feedback}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </LearnSectionShell>
  );
}
