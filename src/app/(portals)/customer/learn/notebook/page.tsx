'use client';

import { NotebookPen, Sparkles } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface NotebookPayload {
  notebookSections: { id: string; name: string; description: string | null; sectionType: string | null }[];
  notebookPages: {
    id: string;
    sectionId: string | null;
    title: string;
    contentFormat: string | null;
    isAiAssisted: boolean;
    updatedAt: string | null;
  }[];
}

export default function LearnNotebookPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<NotebookPayload>('notebook');
  const sections = data?.notebookSections ?? [];
  const pages = data?.notebookPages ?? [];
  const blocked = unauthorized || !!pageError || loading;
  const sectionName = new Map(sections.map((s) => [s.id, s.name]));

  return (
    <LearnSectionShell
      active="notebook"
      title="Notebook"
      intro="Your study notebook — sections and pages you've organized for yourself."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && pages.length === 0 && sections.length === 0 && (
        <LearnEmptyState icon={NotebookPen} title="Your notebook is empty">
          You haven&apos;t started a notebook yet. Your sections and pages
          will live here once you do — the AI study assistant works alongside
          you inside the classroom.
        </LearnEmptyState>
      )}
      {!blocked && (pages.length > 0 || sections.length > 0) && (
        <div className="space-y-6">
          {sections.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {sections.map((s) => (
                <span key={s.id} className="rounded-full bg-muted px-3 py-1 text-[12px] font-semibold text-muted-foreground">
                  {s.name}
                </span>
              ))}
            </div>
          )}
          <div className="space-y-2.5">
            {pages.map((p) => (
              <article
                key={p.id}
                className="flex items-baseline justify-between gap-3 rounded-xl border bg-card px-4 py-3.5 shadow-sm"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold text-foreground">{p.title}</span>
                  <span className="mt-0.5 block text-[12px] text-muted-foreground">
                    {p.sectionId && sectionName.get(p.sectionId) ? `${sectionName.get(p.sectionId)} · ` : ''}
                    {prettyDate(p.updatedAt) ? `Updated ${prettyDate(p.updatedAt)}` : ''}
                  </span>
                </span>
                {p.isAiAssisted && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary">
                    <Sparkles className="size-3.5" /> AI assisted
                  </span>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </LearnSectionShell>
  );
}
