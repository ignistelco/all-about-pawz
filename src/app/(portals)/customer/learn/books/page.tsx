'use client';

import { Library } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface BooksPayload {
  readingLists: {
    id: string;
    title: string;
    description: string | null;
    listType: string | null;
    itemCount: number;
    items: { id: string; itemType: string | null; title: string | null }[];
  }[];
  readingProgress: {
    id: string;
    readingStatus: string | null;
    progressPercentage: number | null;
    currentPage: number | null;
    totalPages: number | null;
    currentSection: string | null;
    lastReadAt: string | null;
    completedAt: string | null;
  }[];
}

export default function LearnBooksPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<BooksPayload>('books');
  const lists = data?.readingLists ?? [];
  const progress = data?.readingProgress ?? [];
  const blocked = unauthorized || !!pageError || loading;
  const inProgress = progress.filter((p) => !p.completedAt);
  const finished = progress.filter((p) => p.completedAt);

  return (
    <LearnSectionShell
      active="books"
      title="Books / Reads"
      intro="Your reading lists, what's on them, and how far you've gotten."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && lists.length === 0 && progress.length === 0 && (
        <LearnEmptyState icon={Library} title="No reading yet">
          You don&apos;t have any reading lists or reading in progress. Books
          and reads from your courses will collect here.
        </LearnEmptyState>
      )}
      {!blocked && (lists.length > 0 || progress.length > 0) && (
        <div className="space-y-6">
          {inProgress.length > 0 && (
            <section aria-label="Currently reading" className="space-y-3">
              <h2 className="text-[15px] font-semibold text-foreground">Continue reading</h2>
              {inProgress.map((p) => (
                <article key={p.id} className="rounded-xl border bg-card p-5 shadow-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-[14px] font-semibold text-foreground">
                      {p.currentSection || 'Reading in progress'}
                    </p>
                    <p className="shrink-0 text-[13px] font-semibold tabular-nums text-primary">
                      {p.progressPercentage != null ? `${Math.round(p.progressPercentage)}%` : ''}
                    </p>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="progressbar"
                    aria-valuenow={p.progressPercentage ?? 0} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${p.progressPercentage ?? 0}%` }} />
                  </div>
                  <p className="mt-2 text-[12px] text-muted-foreground">
                    {p.currentPage != null && p.totalPages != null
                      ? `Page ${p.currentPage} of ${p.totalPages} · `
                      : ''}
                    {prettyDate(p.lastReadAt) ? `Last read ${prettyDate(p.lastReadAt)}` : ''}
                  </p>
                </article>
              ))}
            </section>
          )}

          {lists.map((l) => (
            <section key={l.id} aria-label={l.title} className="rounded-xl border bg-card p-5 shadow-sm">
              <h2 className="text-[15px] font-semibold text-foreground">{l.title}</h2>
              {l.description && (
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{l.description}</p>
              )}
              {l.items.length > 0 ? (
                <ol className="mt-3 space-y-2">
                  {l.items.map((i) => (
                    <li key={i.id} className="flex items-baseline gap-2.5 text-[13px] text-foreground">
                      <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                      <span>{i.title || 'Untitled item'}{i.itemType ? <span className="text-muted-foreground"> · {i.itemType.replaceAll('_', ' ')}</span> : null}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-[12.5px] text-muted-foreground">Nothing on this list yet.</p>
              )}
            </section>
          ))}

          {finished.length > 0 && (
            <p className="text-[12.5px] text-muted-foreground">
              {finished.length} {finished.length === 1 ? 'read' : 'reads'} finished — nice work.
            </p>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
