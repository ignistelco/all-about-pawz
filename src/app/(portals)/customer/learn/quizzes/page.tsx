'use client';

import { HelpCircle } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface QuizRow {
  id: string;
  title: string;
  instructions: string | null;
  passingScore: number | null;
  timeLimitMinutes: number | null;
  maxAttempts: number | null;
  courseId: string;
  courseTitle: string;
  myAttempts: number;
  myBestScore: number | null;
  myBestMax: number | null;
}

export default function LearnQuizzesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{ quizzes: QuizRow[] }>('quizzes');
  const quizzes = data?.quizzes ?? [];
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="quizzes"
      title="Quizzes"
      intro="Checks in your enrolled courses, with your attempts and best scores."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && quizzes.length === 0 && (
        <LearnEmptyState icon={HelpCircle} title="No quizzes yet">
          None of your enrolled courses have published a quiz yet. Quizzes
          appear here as your instructors release them.
        </LearnEmptyState>
      )}
      {!blocked && quizzes.length > 0 && (
        <div className="space-y-3">
          {quizzes.map((q) => (
            <article key={q.id} className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[15.5px] font-semibold leading-snug text-foreground">{q.title}</h2>
                  <p className="mt-1 text-[12px] text-muted-foreground">
                    {q.courseTitle}
                    {q.passingScore != null ? ` · passing ${q.passingScore}` : ''}
                    {q.timeLimitMinutes != null ? ` · ${q.timeLimitMinutes} min` : ''}
                    {q.maxAttempts != null ? ` · up to ${q.maxAttempts} attempts` : ''}
                  </p>
                </div>
                {q.myAttempts > 0 ? (
                  <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                    Best {q.myBestScore ?? '—'}{q.myBestMax != null ? ` / ${q.myBestMax}` : ''}
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Not attempted
                  </span>
                )}
              </div>
              <p className="mt-3 text-[12px] text-muted-foreground">
                {q.myAttempts > 0
                  ? `${q.myAttempts} ${q.myAttempts === 1 ? 'attempt' : 'attempts'} recorded — take or retake it inside your classroom.`
                  : 'Take it inside your classroom when you reach it in the course.'}
              </p>
            </article>
          ))}
        </div>
      )}
    </LearnSectionShell>
  );
}
