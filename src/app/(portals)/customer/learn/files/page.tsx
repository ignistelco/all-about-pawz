'use client';

// ============================================================================
// Learn Files / Uploads (Customer Portal Tree §6.16.10) — the learner's
// files over lms.file_uploads: a real file table with type badges,
// filter tabs and category chips (from the files' own types), a
// storage-usage bar from lms.storage_usage, drag-and-drop + picker
// upload into the customer-documents bucket (POST
// /api/customer/learn/files), and downloads for storage-backed files.
// Files recorded before storage existed stay honest metadata rows —
// no download is offered for bytes the system doesn't hold.
// ============================================================================

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Download,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  FolderOpen,
  Play,
  UploadCloud,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface FileRow {
  id: string;
  fileName: string;
  fileUrl: string | null;
  downloadable: boolean;
  mimeType: string | null;
  sizeBytes: number | null;
  fileType: string | null;
  shared?: boolean;
  createdAt: string | null;
}

interface FilesPayload {
  files: FileRow[];
  storage: { totalFiles: number; totalSizeBytes: number; storageLimitBytes: number | null } | null;
  uploadsEnabled: boolean;
  recentActivity?: { kind: string; label: string; at: string | null }[];
}

const formatSize = (bytes: number | null): string => {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

function categoryOf(f: FileRow): string {
  const t = (f.fileType || '').toLowerCase();
  const m = (f.mimeType || '').toLowerCase();
  if (t) return t;
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (m.includes('spreadsheet') || m.includes('csv')) return 'spreadsheet';
  if (m.includes('presentation')) return 'presentation';
  if (m) return 'document';
  return 'file';
}

const BADGE_STYLES: Record<string, string> = {
  document: 'bg-brand-teal/15 text-brand-teal dark:text-brand-teal',
  image: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  video: 'bg-violet-500/15 text-violet-700 dark:text-violet-400',
  audio: 'bg-pink-500/15 text-pink-700 dark:text-pink-400',
  spreadsheet: 'bg-teal-500/15 text-teal-700 dark:text-teal-400',
  presentation: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
};

const CATEGORY_ICON: Record<string, typeof FileText> = {
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  spreadsheet: FileSpreadsheet,
};

export default function LearnFilesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<FilesPayload>('files');
  const files = useMemo(() => data?.files ?? [], [data]);
  const storage = data?.storage ?? null;
  const uploadsEnabled = data?.uploadsEnabled ?? false;
  const blocked = unauthorized || !!pageError || loading;

  const [category, setCategory] = useState<string>('all');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const webInputRef = useRef<HTMLInputElement | null>(null);
  // §6.16.10.4/10.5 — add an external resource by URL (a Drive/Dropbox
  // share link, a video page, any https resource); embeds open inline.
  const [webUrl, setWebUrl] = useState('');
  const [webName, setWebName] = useState('');
  const [importing, setImporting] = useState(false);
  const [embedOpen, setEmbedOpen] = useState<string | null>(null);

  const importUrl = async () => {
    const url = webUrl.trim();
    if (!url || importing) return;
    setImporting(true);
    setActionError(null);
    try {
      const res = await fetch('/api/customer/learn/sections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ section: 'files', action: 'import_url', url, name: webName.trim() || undefined }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) {
        setActionError(
          d?.error === 'invalid_url'
            ? 'Enter a full https:// link — a Drive or Dropbox share link works.'
            : 'That link could not be added. Please try again.',
        );
      } else {
        setWebUrl('');
        setWebName('');
        reload();
      }
    } catch {
      setActionError('That link could not be added. Please try again.');
    } finally {
      setImporting(false);
    }
  };

  const embedSrc = (f: FileRow): string | null => {
    if (!f.fileUrl || f.fileType !== 'embed') return null;
    try {
      const u = new URL(f.fileUrl);
      const host = u.hostname.replace(/^www\./, '');
      if (host === 'youtube.com') {
        const v = u.searchParams.get('v');
        return v ? `https://www.youtube.com/embed/${v}` : null;
      }
      if (host === 'youtu.be') return `https://www.youtube.com/embed/${u.pathname.slice(1)}`;
      if (host === 'vimeo.com') return `https://player.vimeo.com/video/${u.pathname.slice(1)}`;
      if (host === 'player.vimeo.com') return f.fileUrl;
      return f.fileUrl;
    } catch {
      return null;
    }
  };

  const categories = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of files) map.set(categoryOf(f), (map.get(categoryOf(f)) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [files]);
  const visible = category === 'all' ? files : files.filter((f) => categoryOf(f) === category);

  const storagePct =
    storage && storage.storageLimitBytes && storage.storageLimitBytes > 0
      ? Math.min(100, Math.round((storage.totalSizeBytes / storage.storageLimitBytes) * 100))
      : null;

  const upload = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file || uploading) return;
    setUploading(true);
    setActionError(null);
    setUploadNotice(null);
    try {
      const form = new FormData();
      form.set('file', file);
      const res = await fetch('/api/customer/learn/files', { method: 'POST', body: form });
      const d = await res.json().catch(() => null);
      if (res.status === 501) {
        setUploadNotice('File uploads aren’t enabled on this workspace yet — your existing files are below.');
      } else if (!res.ok || !d?.ok) {
        setActionError(
          d?.error === 'file_too_large'
            ? 'That file is too large — the limit is 25 MB.'
            : 'That file could not be uploaded. Please try again.',
        );
      } else {
        reload();
      }
    } catch {
      setActionError('That file could not be uploaded. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <LearnSectionShell
      active="files"
      title="Files / Uploads"
      intro="The files you've brought into your learning — coursework, documents, and uploads."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {actionError && (
        <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-[12.5px] font-medium text-destructive">
          {actionError}
        </p>
      )}
      {!blocked && (
        <div className="space-y-5">
          {/* Upload (§6.16.10.3) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (uploadsEnabled) upload(e.dataTransfer.files);
            }}
            className={cn(
              'rounded-xl border border-dashed bg-card p-6 text-center shadow-sm transition-colors',
              dragging && 'border-primary bg-primary/5',
            )}
          >
            <UploadCloud className="mx-auto size-8 text-primary" />
            <p className="mt-2 text-[14px] font-semibold text-foreground">
              {uploading ? 'Uploading…' : 'Drop a file here, or choose one'}
            </p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {uploadsEnabled
                ? 'Up to 25 MB. The file is stored with your account and listed below.'
                : 'Uploads aren’t enabled on this workspace yet.'}
            </p>
            {uploadNotice && (
              <p className="mt-2 text-[12.5px] font-medium text-muted-foreground">{uploadNotice}</p>
            )}
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                upload(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              onClick={() => inputRef.current?.click()}
              disabled={uploading || !uploadsEnabled}
              className="mt-3 rounded-lg bg-primary px-4 py-2 text-[12px] font-bold uppercase tracking-[0.1em] text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              Choose file
            </button>
          </div>

          {/* Add from web / cloud (§6.16.10.4) + embeds (§6.16.10.5) */}
          <div className="rounded-xl border bg-card p-5 shadow-sm">
            <p className="text-[14px] font-semibold text-foreground">Add from the web</p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              Paste a link — a Google Drive or Dropbox share link, a YouTube or Vimeo video, or
              any https resource. Videos from YouTube and Vimeo embed right here; everything else
              is saved as a resource that opens at its source.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                ref={webInputRef}
                value={webUrl}
                onChange={(e) => setWebUrl(e.target.value)}
                placeholder="https://…"
                inputMode="url"
                aria-label="Resource URL"
                className="h-10 min-w-56 flex-1 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
              />
              <input
                value={webName}
                onChange={(e) => setWebName(e.target.value)}
                placeholder="Name (optional)"
                aria-label="Resource name"
                maxLength={255}
                className="h-10 min-w-40 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
              />
              <button
                onClick={() => void importUrl()}
                disabled={importing || !webUrl.trim()}
                className="h-10 rounded-lg bg-primary px-4 text-[12px] font-bold uppercase tracking-[0.1em] text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {importing ? 'Adding…' : 'Add resource'}
              </button>
            </div>
          </div>

          {/* Storage (§6.16.10.2.1) */}
          {storage && storagePct != null && (
            <div className="rounded-xl border bg-card p-4 shadow-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-[13px] font-semibold text-foreground">Storage</p>
                <p className="text-[12px] tabular-nums text-muted-foreground">
                  {formatSize(storage.totalSizeBytes)} of {formatSize(storage.storageLimitBytes)} used
                  across {storage.totalFiles} {storage.totalFiles === 1 ? 'file' : 'files'}
                </p>
              </div>
              <div
                role="progressbar"
                aria-valuenow={storagePct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${storagePct}%` }} />
              </div>
            </div>
          )}

          {/* Quick actions (§6.16.10.2.2) */}
          <div className="rounded-xl border bg-card p-4 shadow-sm">
            <p className="text-[13px] font-semibold text-foreground">Quick actions</p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <button
                onClick={() => inputRef.current?.click()}
                className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60"
              >
                Upload a file
              </button>
              <button
                onClick={() => webInputRef.current?.focus()}
                className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60"
              >
                Add from the web
              </button>
              <Link href="/customer/learn/share" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                Share a file
              </Link>
              <Link href="/customer/learn/media" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                Open media library
              </Link>
            </div>
          </div>

          {/* Recent activity (§6.16.10.2.4) */}
          {(data?.recentActivity ?? []).length > 0 && (
            <div className="rounded-xl border bg-card p-4 shadow-sm">
              <p className="text-[13px] font-semibold text-foreground">Recent activity</p>
              <ul className="mt-2 space-y-1.5">
                {(data?.recentActivity ?? []).map((a, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
                    <span className="text-foreground">
                      <span className="font-medium">{a.kind}</span>
                      <span className="text-muted-foreground"> · {a.label}</span>
                    </span>
                    <span className="text-[11.5px] text-muted-foreground">{prettyDate(a.at) ?? ''}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Filter tabs / categories (§6.16.10.1.1 / 10.2.3) */}
          {files.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="File categories">
              <button
                role="tab"
                aria-selected={category === 'all'}
                onClick={() => setCategory('all')}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-[12px] font-semibold capitalize transition-colors',
                  category === 'all'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                All ({files.length})
              </button>
              {categories.map(([c, count]) => (
                <button
                  key={c}
                  role="tab"
                  aria-selected={category === c}
                  onClick={() => setCategory(c)}
                  className={cn(
                    'rounded-full px-3.5 py-1.5 text-[12px] font-semibold capitalize transition-colors',
                    category === c
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {c.replace(/_/g, ' ')} ({count})
                </button>
              ))}
            </div>
          )}

          {/* File table (§6.16.10.1.2) */}
          {files.length === 0 ? (
            <LearnEmptyState icon={FolderOpen} title="No files uploaded">
              You haven&apos;t uploaded any files yet. Add one above and it
              will be listed here.
            </LearnEmptyState>
          ) : visible.length === 0 ? (
            <LearnEmptyState icon={FolderOpen} title="No files in this category">
              Nothing here under this filter — try All.
            </LearnEmptyState>
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
              <table className="w-full min-w-[560px] text-left">
                <thead>
                  <tr className="border-b bg-muted/40 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2.5">Name</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Size</th>
                    <th className="px-4 py-2.5">Uploaded</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((f) => {
                    const cat = categoryOf(f);
                    const Icon = CATEGORY_ICON[cat] ?? FileText;
                    return (
                      <>
                      <tr key={f.id} className="border-b last:border-0">
                        <td className="max-w-64 px-4 py-3">
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Icon className="size-4.5 shrink-0 text-primary" />
                            <span className="truncate text-[13.5px] font-medium text-foreground">
                              {f.fileName}
                            </span>
                            {f.shared && (
                              <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                                Shared by you
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10.5px] font-semibold capitalize',
                              BADGE_STYLES[cat] || 'bg-muted text-muted-foreground',
                            )}
                          >
                            {cat.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[12.5px] tabular-nums text-muted-foreground">
                          {formatSize(f.sizeBytes)}
                        </td>
                        <td className="px-4 py-3 text-[12.5px] text-muted-foreground">
                          {prettyDate(f.createdAt) ?? ''}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span className="inline-flex items-center gap-3">
                            {embedSrc(f) && (
                              <button
                                type="button"
                                onClick={() => setEmbedOpen(embedOpen === f.id ? null : f.id)}
                                aria-expanded={embedOpen === f.id}
                                className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
                              >
                                <Play className="size-3.5" /> {embedOpen === f.id ? 'Close' : 'Embed'}
                              </button>
                            )}
                          {f.fileUrl ? (
                            <a
                              href={f.fileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
                            >
                              <Download className="size-3.5" /> Download
                            </a>
                          ) : f.downloadable ? (
                            <a
                              href={`/api/customer/learn/files?id=${f.id}`}
                              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
                            >
                              <Download className="size-3.5" /> Download
                            </a>
                          ) : (
                            <span className="text-[11.5px] text-muted-foreground">Record only</span>
                          )}
                          </span>
                        </td>
                      </tr>
                      {embedOpen === f.id && embedSrc(f) && (
                        <tr className="border-b last:border-0">
                          <td colSpan={5} className="px-4 py-3">
                            <iframe
                              src={embedSrc(f) as string}
                              title={f.fileName}
                              className="aspect-video w-full rounded-lg border"
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              allowFullScreen
                            />
                          </td>
                        </tr>
                      )}
                      </>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
