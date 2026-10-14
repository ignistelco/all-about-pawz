'use client';

import { ClipboardList } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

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
  submission: { id: string; status: string | null; submittedAt: string | null } | null;
}

export default function LearnAssignmentsPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{ assignments: AssignmentRow[] }>('assignments');
  const assignments = data?.assignments ?? [];
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="assignments"
      title="Assignments"
      intro="The work your courses have assigned, and what you've turned in so far."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && assignments.length === 0 && (
        <LearnEmptyState icon={ClipboardList} title="No assignments yet">
          None of your enrolled courses have published an assignment yet.
          Assignments appear here as your instructors release them.
        </LearnEmptyState>
      )}
      {!blocked && assignments.length > 0 && (
        <div className="space-y-3">
          {assignments.map((a) => (
            <article key={a.id} className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[15.5px] font-semibold leading-snug text-foreground">{a.title}</h2>
                  <p className="mt-1 text-[12px] text-muted-foreground">
                    {a.courseTitle}
                    {a.assignmentType ? ` · ${a.assignmentType.replaceAll('_', ' ')}` : ''}
                    {a.submissionType ? ` · ${a.submissionType.replaceAll('_', ' ')}` : ''}
                    {a.dueDate ? ` · due ${prettyDateTime(a.dueDate)}` : ''}
                    {a.dueDate && a.lateSubmissionAllowed ? ' · late submissions accepted' : ''}
                  </p>
                </div>
                {a.submission ? (
                  <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                    {a.submission.status || 'Submitted'}
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Not submitted
                  </span>
                )}
              </div>
              {a.instructions && (
                <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-muted-foreground">
                  {a.instructions}
                </p>
              )}
              <p className="mt-3 text-[12px] text-muted-foreground">
                {a.submission
                  ? `Turned in ${prettyDateTime(a.submission.submittedAt) ?? ''} — work on it inside your classroom, where your instructor reviews it.`
                  : 'Open this assignment inside your classroom to work on it and turn it in.'}
              </p>
            </article>
          ))}
        </div>
      )}
    </LearnSectionShell>
  );
}
