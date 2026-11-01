'use client';

// ============================================================================
// Learn Media (Customer Portal Tree §6.16.12) — the published media
// gallery over lms.media_assets with real in-page players: <video>
// (poster, caption track when the asset carries one, native controls
// + fullscreen) for video, <audio> for audio, inline images, and
// link-out cards only for types a browser can't play. Filter tabs by
// kind. Transcripts render when the asset carries one. Learners
// upload their own media through the learner upload leg (the Files
// store): uploads from this page list under "My uploads" below,
// distinct from the school's published gallery.
// ============================================================================

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Box, ExternalLink, FileAudio, FileImage, FileVideo, Layers, Play, Upload } from 'lucide-react';
import ModelViewer3D from '@/components/pawz/ModelViewer3D';
import { cn } from '@/lib/utils';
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
  isScorm?: boolean;
  title: string;
  description: string | null;
  fileUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  mimeType: string | null;
  captionsUrl: string | null;
  transcript: string | null;
  createdAt: string | null;
}

interface MyUpload {
  id: string;
  fileName: string;
  mimeType: string | null;
  fileType: string | null;
  fileUrl: string | null;
  createdAt: string | null;
}

interface XapiStatement {
  id: string;
  verb: string | null;
  objectType: string | null;
  objectId: string | null;
  result: Record<string, unknown>;
  createdAt: string | null;
}

type MediaKind = 'video' | 'audio' | 'image' | 'model3d' | 'other';
type MediaFilter = 'all' | MediaKind;

function kindOf(m: MediaRow): MediaKind {
  const t = (m.assetType || '').toLowerCase();
  const mime = (m.mimeType || '').toLowerCase();
  const url = (m.fileUrl || '').toLowerCase();
  if (t.includes('3d') || t.includes('model') || mime.startsWith('model/') || /\.(glb|gltf)(\?|$)/.test(url)) return 'model3d';
  if (t.includes('video') || mime.startsWith('video/')) return 'video';
  if (t.includes('audio') || t.includes('podcast') || mime.startsWith('audio/')) return 'audio';
  if (t.includes('image') || t.includes('diagram') || mime.startsWith('image/')) return 'image';
  return 'other';
}

const formatDuration = (s: number | null): string => {
  if (s == null) return '';
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m > 0 ? `${m}:${String(sec).padStart(2, '0')}` : `0:${String(sec).padStart(2, '0')}`;
};

const KIND_ICON: Record<MediaKind, typeof FileVideo> = {
  video: FileVideo,
  audio: FileAudio,
  image: FileImage,
  model3d: Box,
  other: Layers,
};

export default function LearnMediaPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{
    media: MediaRow[];
    xapiStatements?: XapiStatement[];
    storage?: { totalFiles: number; totalSizeBytes: number; storageLimitBytes: number | null } | null;
    myUploads?: MyUpload[];
  }>('media');
  const media = useMemo(() => data?.media ?? [], [data]);
  const xapiStatements = data?.xapiStatements ?? [];
  const storage = data?.storage ?? null;
  const myUploads = data?.myUploads ?? [];
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState<string | null>(null);

  const uploadMedia = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file || uploading) return;
    setUploading(true);
    setUploadNote(null);
    try {
      const form = new FormData();
      form.set('file', file);
      const res = await fetch('/api/customer/learn/files', { method: 'POST', body: form });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) throw new Error('failed');
      setUploadNote(`${file.name} uploaded — it is listed under My uploads and in Files.`);
      reload();
    } catch {
      setUploadNote('That upload did not go through. Please try again.');
    } finally {
      setUploading(false);
    }
  };
  const [scormOpen, setScormOpen] = useState<MediaRow | null>(null);
  const blocked = unauthorized || !!pageError || loading;
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [openTranscript, setOpenTranscript] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<MediaKind, number> = { video: 0, audio: 0, image: 0, model3d: 0, other: 0 };
    for (const m of media) c[kindOf(m)] += 1;
    return c;
  }, [media]);
  const visible = filter === 'all' ? media : media.filter((m) => kindOf(m) === filter);

  return (
    <LearnSectionShell
      active="media"
      title="Media"
      intro="Published course media — lessons on video and audio, diagrams, and more."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && media.length === 0 && (
        <LearnEmptyState icon={Layers} title="No media published">
          Your school hasn&apos;t published any media yet. Videos, audio,
          and diagrams from your courses will appear here.
        </LearnEmptyState>
      )}
      {!blocked && media.length > 0 && (
        <div className="space-y-5">
          {/* Filter tabs (§6.16.12.5) */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Media filters">
            {(
              [
                { key: 'all', label: `All (${media.length})` },
                { key: 'video', label: `Video (${counts.video})` },
                { key: 'audio', label: `Audio (${counts.audio})` },
                { key: 'image', label: `Images (${counts.image})` },
                { key: 'other', label: `Other (${counts.other})` },
              ] as { key: MediaFilter; label: string }[]
            ).map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={filter === t.key}
                onClick={() => setFilter(t.key)}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors',
                  filter === t.key
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <LearnEmptyState icon={Layers} title="Nothing in this filter">
              No media of this kind has been published yet.
            </LearnEmptyState>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {visible.map((m) => {
                const kind = kindOf(m);
                const Icon = KIND_ICON[kind];
                return (
                  <article key={m.id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
                    {kind === 'model3d' && m.fileUrl ? (
                      <ModelViewer3D src={m.fileUrl} title={m.title} poster={m.thumbnailUrl} />
                    ) : kind === 'video' && m.fileUrl ? (
                      <video
                        controls
                        preload="metadata"
                        poster={m.thumbnailUrl || undefined}
                        className="aspect-video w-full bg-black"
                        src={m.fileUrl}
                      >
                        {m.captionsUrl && <track kind="captions" src={m.captionsUrl} label="Captions" />}
                      </video>
                    ) : kind === 'image' && m.fileUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.fileUrl} alt={m.title} className="aspect-video w-full object-cover" />
                    ) : m.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.thumbnailUrl} alt="" className="aspect-video w-full object-cover" />
                    ) : (
                      <span className="flex aspect-video w-full items-center justify-center bg-muted/50">
                        <Icon className="size-10 text-muted-foreground" />
                      </span>
                    )}
                    <div className="space-y-2 p-4">
                      <h2 className="text-[14px] font-semibold leading-snug text-foreground">{m.title}</h2>
                      <p className="text-[11.5px] uppercase tracking-wide text-muted-foreground">
                        {(m.assetType || 'media').replace(/_/g, ' ')}
                        {m.durationSeconds ? ` · ${formatDuration(m.durationSeconds)}` : ''}
                        {prettyDate(m.createdAt) ? ` · ${prettyDate(m.createdAt)}` : ''}
                      </p>
                      {kind === 'audio' && m.fileUrl && (
                        <audio controls preload="metadata" className="w-full" src={m.fileUrl} />
                      )}
                      {m.description && (
                        <p className="line-clamp-3 text-[12.5px] leading-relaxed text-muted-foreground">
                          {m.description}
                        </p>
                      )}
                      <span className="flex flex-wrap items-center gap-3">
                        {m.isScorm && m.fileUrl && (
                          <button
                            type="button"
                            onClick={() => setScormOpen(m)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-primary-foreground hover:opacity-90"
                          >
                            <Play className="size-3.5" /> Launch course
                          </button>
                        )}
                        {kind === 'other' && m.fileUrl && (
                          <a
                            href={m.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
                          >
                            <ExternalLink className="size-3.5" /> Open media
                          </a>
                        )}
                        {m.transcript && (
                          <button
                            onClick={() => setOpenTranscript(openTranscript === m.id ? null : m.id)}
                            aria-expanded={openTranscript === m.id}
                            className="text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
                          >
                            {openTranscript === m.id ? 'Hide transcript' : 'View transcript'}
                          </button>
                        )}
                      </span>
                      {m.transcript && openTranscript === m.id && (
                        <div className="rounded-lg bg-muted/50 p-3.5">
                          <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-foreground/85">
                            {m.transcript}
                          </p>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Upload + storage + quick actions (§6.16.12.4 / 12.6 / 12.7) */}
          <div className="grid gap-4 md:grid-cols-3">
            <section aria-label="Upload media" className="rounded-xl border bg-card p-4 shadow-sm">
              <h3 className="text-[13px] font-semibold text-foreground">Upload media</h3>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                Your own images, audio, and video — stored with your files.
              </p>
              <input ref={uploadRef} type="file" accept="image/*,audio/*,video/*" className="hidden" onChange={(e) => { uploadMedia(e.target.files); e.target.value = ''; }} />
              <button
                onClick={() => uploadRef.current?.click()}
                disabled={uploading}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[12px] font-bold uppercase tracking-[0.08em] text-primary-foreground disabled:opacity-50"
              >
                <Upload className="size-4" /> {uploading ? 'Uploading…' : 'Choose a file'}
              </button>
              {uploadNote && <p className="mt-2 text-[12px] font-medium text-muted-foreground">{uploadNote}</p>}
            </section>
            <section aria-label="Storage usage" className="rounded-xl border bg-card p-4 shadow-sm">
              <h3 className="text-[13px] font-semibold text-foreground">Storage usage</h3>
              {storage ? (
                <>
                  <p className="mt-1 text-[12.5px] text-muted-foreground">
                    {storage.totalFiles} files · {(storage.totalSizeBytes / 1024).toFixed(1)} KB used
                    {storage.storageLimitBytes ? ` of ${(storage.storageLimitBytes / 1024 / 1024).toFixed(1)} MB` : ''}
                  </p>
                  {storage.storageLimitBytes ? (
                    <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.min(100, (storage.totalSizeBytes / storage.storageLimitBytes) * 100)}%` }}
                      />
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="mt-1 text-[12.5px] text-muted-foreground">No storage record yet — your first upload starts one.</p>
              )}
            </section>
            <section aria-label="Media quick actions" className="rounded-xl border bg-card p-4 shadow-sm">
              <h3 className="text-[13px] font-semibold text-foreground">Quick actions</h3>
              <div className="mt-2.5 grid gap-1.5">
                <Link href="/customer/learn/files" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                  Open my files
                </Link>
                <Link href="/customer/learn/share" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                  Share media
                </Link>
                <Link href="/customer/learn/notebook" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                  Use in a notebook page
                </Link>
              </div>
            </section>
          </div>

          {/* My uploads (§6.16.12.4) */}
          {myUploads.length > 0 && (
            <section aria-label="My uploads" className="rounded-xl border bg-card p-4 shadow-sm">
              <h3 className="text-[13px] font-semibold text-foreground">My uploads</h3>
              <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {myUploads.map((u) => (
                  <li key={u.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
                    <span className="truncate text-[12.5px] font-medium text-foreground">{u.fileName}</span>
                    <span className="flex shrink-0 items-center gap-2 text-[11.5px] text-muted-foreground">
                      {prettyDate(u.createdAt) ?? ''}
                      {u.fileUrl && (
                        <a href={u.fileUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline-offset-2 hover:underline">
                          Open
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Recent activity (§6.16.12.8): newest media additions and
              newest learning records, merged newest-first. */}
          {(media.length > 0 || xapiStatements.length > 0) && (
            <div className="rounded-xl border bg-card p-4 shadow-sm">
              <p className="text-[13px] font-semibold text-foreground">Recent activity</p>
              <ul className="mt-2 space-y-1.5">
                {[
                  ...media.slice(0, 3).map((m) => ({
                    label: `${kindOf(m) === 'model3d' ? '3D model' : 'Added'} · ${m.title}`,
                    at: m.createdAt,
                  })),
                  ...xapiStatements.slice(0, 3).map((s) => ({
                    label: [s.verb, s.objectType].filter(Boolean).join(' · ') || 'Learning activity',
                    at: s.createdAt,
                  })),
                ]
                  .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
                  .slice(0, 5)
                  .map((a, i) => (
                    <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
                      <span className="text-foreground">{a.label}</span>
                      <span className="text-[11.5px] text-muted-foreground">{prettyDate(a.at) ?? ''}</span>
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {/* Learning records — my xAPI statements (§6.16.12.10) */}
          <section aria-label="Learning records" className="rounded-xl border bg-card p-5 shadow-sm">
            <h2 className="text-[14.5px] font-semibold text-foreground">My learning records (xAPI)</h2>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              Every lesson you start or finish and every quiz you answer is recorded as an xAPI
              statement — this is the record, newest first.
            </p>
            {xapiStatements.length === 0 ? (
              <p className="mt-3 text-[13px] text-muted-foreground">
                No statements yet — start a lesson and your first record will appear here.
              </p>
            ) : (
              <ol className="mt-3 space-y-2">
                {xapiStatements.map((s) => {
                  const score = (s.result as { score?: { raw?: number; max?: number } })?.score;
                  return (
                    <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-muted/40 px-3.5 py-2.5">
                      <span className="text-[13px] text-foreground">
                        <span className="font-semibold capitalize">{s.verb || 'recorded'}</span>{' '}
                        {s.objectType || 'activity'}
                        {score && typeof score.raw === 'number'
                          ? ` · scored ${score.raw}${typeof score.max === 'number' ? ` of ${score.max}` : ''}`
                          : ''}
                      </span>
                      <span className="text-[11.5px] text-muted-foreground">{prettyDate(s.createdAt) ?? ''}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      )}

      {/* SCORM player (§6.16.12.10) */}
      {scormOpen?.fileUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={scormOpen.title}>
          <div className="w-full max-w-5xl overflow-hidden rounded-xl bg-card shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <p className="truncate text-[14px] font-semibold text-foreground">{scormOpen.title}</p>
              <button
                type="button"
                onClick={() => setScormOpen(null)}
                className="rounded-lg border px-3 py-1.5 text-[12px] font-semibold hover:border-primary/50"
              >
                Close
              </button>
            </div>
            <iframe src={scormOpen.fileUrl} title={scormOpen.title} className="aspect-video w-full" allow="fullscreen" />
          </div>
        </div>
      )}
    </LearnSectionShell>
  );
}
