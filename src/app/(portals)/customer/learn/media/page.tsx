'use client';

import { Layers, PlayCircle } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface MediaRow {
  id: string;
  assetType: string | null;
  title: string;
  description: string | null;
  fileUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  mimeType: string | null;
  createdAt: string | null;
}

const formatDuration = (s: number | null): string => {
  if (s == null) return '';
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m > 0 ? `${m}:${String(sec).padStart(2, '0')}` : `0:${String(sec).padStart(2, '0')}`;
};

export default function LearnMediaPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{ media: MediaRow[] }>('media');
  const media = data?.media ?? [];
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="media"
      title="Media"
      intro="Published course media — lessons on video and audio, diagrams, and more."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && media.length === 0 && (
        <LearnEmptyState icon={Layers} title="No media published">
          The school hasn&apos;t published any course media yet. Videos,
          audio, and other media will appear here when they do.
        </LearnEmptyState>
      )}
      {!blocked && media.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {media.map((m) => (
            <article key={m.id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
              {m.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.thumbnailUrl} alt="" className="h-36 w-full object-cover" />
              ) : (
                <div className="flex h-36 items-center justify-center bg-muted">
                  <PlayCircle className="size-10 text-primary" />
                </div>
              )}
              <div className="p-4">
                <h2 className="text-[14.5px] font-semibold leading-snug text-foreground">{m.title}</h2>
                <p className="mt-1 text-[12px] text-muted-foreground">
                  {m.assetType ? `${m.assetType.replaceAll('_', ' ')}` : 'Media'}
                  {m.durationSeconds != null ? ` · ${formatDuration(m.durationSeconds)}` : ''}
                  {prettyDate(m.createdAt) ? ` · ${prettyDate(m.createdAt)}` : ''}
                </p>
                {m.description && (
                  <p className="mt-2 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
                    {m.description}
                  </p>
                )}
                {m.fileUrl && (
                  <a
                    href={m.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.08em] text-primary hover:underline"
                  >
                    <PlayCircle className="size-4" /> Open media
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </LearnSectionShell>
  );
}
