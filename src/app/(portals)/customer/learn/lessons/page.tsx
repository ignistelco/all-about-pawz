'use client';

import Link from 'next/link';
import { BookOpen, CheckCircle2, Clock } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface LessonRow {
  id: string;
  title: string;
  lessonType: string | null;
  durationMinutes: number | null;
  moduleTitle: string | null;
  courseId: string;
  courseTitle: string;
  myStatus: string | null;
  myProgress: number | null;
  myCompletedAt: string | null;
}

export default function LearnLessonsPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{ lessons: LessonRow[] }>('lessons');
  const lessons = data?.lessons ?? [];
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="lessons"
      title="Lessons"
      intro="Every published lesson in the courses you're enrolled in, with your progress on each."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && lessons.length === 0 && (
        <LearnEmptyState icon={BookOpen} title="No lessons published yet">
          Your enrolled courses don&apos;t have published lessons yet. When the
          school publishes a lesson, it appears here with your progress.
        </LearnEmptyState>
      )}
      {!blocked && lessons.length > 0 && (
        <ol className="space-y-2.5">
          {lessons.map((l) => (
            <li key={l.id}>
              <Link
                href={`/customer/learn/lessons/${l.id}`}
                className="flex items-baseline justify-between gap-3 rounded-xl border bg-card px-4 py-3.5 shadow-sm transition-colors hover:border-primary/50"
              >
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold text-foreground">
                  {l.title}
                </span>
                <span className="mt-0.5 block text-[12px] text-muted-foreground">
                  {l.courseTitle}
                  {l.moduleTitle ? ` · ${l.moduleTitle}` : ''}
                  {l.durationMinutes != null ? ` · ${l.durationMinutes} min` : ''}
                </span>
              </span>
              {l.myStatus === 'completed' || l.myCompletedAt ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-semibold text-primary">
                  <CheckCircle2 className="size-3.5" /> Completed
                </span>
              ) : l.myProgress != null && l.myProgress > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-semibold tabular-nums text-primary">
                  <Clock className="size-3.5" /> {Math.round(l.myProgress)}%
                </span>
              ) : (
                <span className="shrink-0 text-[11.5px] font-medium text-muted-foreground">
                  Not started
                </span>
              )}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </LearnSectionShell>
  );
}
