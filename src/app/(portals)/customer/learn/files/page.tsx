'use client';

import { FileText, FolderOpen } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface FilesPayload {
  files: {
    id: string;
    fileName: string;
    fileUrl: string | null;
    mimeType: string | null;
    sizeBytes: number | null;
    fileType: string | null;
    accessLevel: string | null;
    createdAt: string | null;
  }[];
  storage: { totalFiles: number; totalSizeBytes: number; storageLimitBytes: number | null } | null;
}

const formatSize = (bytes: number | null): string => {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function LearnFilesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<FilesPayload>('files');
  const files = data?.files ?? [];
  const storage = data?.storage ?? null;
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="files"
      title="Files / Uploads"
      intro="The files you've brought into your learning — coursework, documents, and uploads."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && storage && storage.storageLimitBytes != null && storage.storageLimitBytes > 0 && (
        <p className="text-[12.5px] text-muted-foreground">
          Storage: {formatSize(storage.totalSizeBytes)} of {formatSize(storage.storageLimitBytes)} used
          across {storage.totalFiles} {storage.totalFiles === 1 ? 'file' : 'files'}.
        </p>
      )}
      {!blocked && files.length === 0 && (
        <LearnEmptyState icon={FolderOpen} title="No files uploaded">
          You haven&apos;t uploaded any files yet. Files you add from your
          classroom will be listed here.
        </LearnEmptyState>
      )}
      {!blocked && files.length > 0 && (
        <div className="space-y-2.5">
          {files.map((f) => {
            const inner = (
              <>
                <span className="flex min-w-0 items-center gap-3">
                  <FileText className="size-5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold text-foreground">{f.fileName}</span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">
                      {f.fileType ? `${f.fileType} · ` : ''}
                      {formatSize(f.sizeBytes)}
                      {prettyDate(f.createdAt) ? ` · ${prettyDate(f.createdAt)}` : ''}
                    </span>
                  </span>
                </span>
              </>
            );
            return f.fileUrl ? (
              <a
                key={f.id}
                href={f.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="block rounded-xl border bg-card px-4 py-3.5 shadow-sm transition-shadow hover:shadow-md"
              >
                {inner}
              </a>
            ) : (
              <div key={f.id} className="rounded-xl border bg-card px-4 py-3.5 shadow-sm">
                {inner}
              </div>
            );
          })}
        </div>
      )}
    </LearnSectionShell>
  );
}
