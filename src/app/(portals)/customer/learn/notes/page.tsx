'use client';

import { Pin, StickyNote } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface NoteRow {
  id: string;
  title: string | null;
  content: string;
  noteType: string | null;
  isPinned: boolean;
  tags: string[];
  courseTitle: string | null;
  updatedAt: string | null;
}

export default function LearnNotesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{ notes: NoteRow[] }>('notes');
  const notes = data?.notes ?? [];
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="notes"
      title="Notes"
      intro="The notes you've kept while learning — pinned first, then most recent."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && notes.length === 0 && (
        <LearnEmptyState icon={StickyNote} title="No notes yet">
          You haven&apos;t saved any notes. Jot one down from your classroom
          and it will be kept here.
        </LearnEmptyState>
      )}
      {!blocked && notes.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {notes.map((n) => (
            <article key={n.id} className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-[14.5px] font-semibold leading-snug text-foreground">
                  {n.title || 'Untitled note'}
                </h2>
                {n.isPinned && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary">
                    <Pin className="size-3.5" /> Pinned
                  </span>
                )}
              </div>
              <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">
                {n.content}
              </p>
              <p className="mt-3 text-[11.5px] text-muted-foreground">
                {n.courseTitle ? `${n.courseTitle} · ` : ''}
                {prettyDate(n.updatedAt) ? `Updated ${prettyDate(n.updatedAt)}` : ''}
              </p>
              {n.tags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {n.tags.map((t) => (
                    <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-semibold text-muted-foreground">
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </LearnSectionShell>
  );
}
