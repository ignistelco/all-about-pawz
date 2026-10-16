'use client';

// ============================================================================
// Lesson viewer (Customer Portal Tree §6.16.3.1.1 / §6.16.3.1.7) — the page
// the lessons list always pointed at but never had: lesson header,
// content served from lms.lessons.content_body + lms.content_blocks,
// prev/next navigation inside the module, progress writes to
// lms.lesson_progress, and the lesson's Quick Checks (§6.16.3.3).
// Content renders as text, never raw HTML. A lesson whose content rows
// don't exist yet renders its real honest empty state — the material
// simply hasn't been added by the school.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  HelpCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDateTime,
} from '@/components/pawz/customer/learn-sections';

interface LessonBlock {
  id: string;
  blockType: string | null;
  title: string | null;
  body: string | null;
  content: Record<string, unknown> | null;
  sortOrder: number;
  isRequired: boolean;
}

interface NavItem {
  id: string;
  title: string;
  isPublished: boolean;
}

interface QuickCheck {
  id: string;
  title: string;
  quizType: string | null;
  isPublished: boolean;
  passingScore: number | null;
}

interface LessonDetail {
  id: string;
  title: string;
  description: string | null;
  lessonType: string | null;
  contentBody: string | null;
  estimatedMinutes: number | null;
  isRequired: boolean;
  isPublished: boolean;
  moduleTitle: string;
  courseId: string;
  courseTitle: string;
  blocks: LessonBlock[];
  myStatus: string | null;
  myProgress: number | null;
  myCompletedAt: string | null;
  previous: NavItem | null;
  next: NavItem | null;
  quickChecks: QuickCheck[];
}

function Paragraphs({ text }: { text: string }) {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const blocks = paras.length > 0 ? paras : [text];
  return (
    <div className="space-y-3.5">
      {blocks.map((p, i) => (
        <p key={i} className="whitespace-pre-line text-[14.5px] leading-relaxed text-foreground/90">
          {p}
        </p>
      ))}
    </div>
  );
}

function blockText(block: LessonBlock): string | null {
  if (block.body && block.body.trim()) return block.body;
  const c = block.content;
  if (c) {
    for (const key of ['text', 'body', 'caption', 'description']) {
      const v = c[key];
      if (typeof v === 'string' && v.trim()) return v;
    }
  }
  return null;
}

function blockUrl(block: LessonBlock): string | null {
  const c = block.content;
  if (!c) return null;
  for (const key of ['url', 'href', 'public_url']) {
    const v = c[key];
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
  }
  return null;
}

/** A video block's Mux asset reference (content convention:
 *  { muxAssetRowId } — the lms.mux_video_assets row, resolved to
 *  signed playback URLs by /api/customer/learn/video). */
function muxAssetRowId(block: LessonBlock): string | null {
  if (block.blockType !== 'video') return null;
  const v = block.content?.muxAssetRowId;
  return typeof v === 'string' && v ? v : null;
}

function MuxVideoBlock({ assetRowId }: { assetRowId: string }) {
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'ready'; mp4Url: string }
    | { kind: 'unavailable'; message: string }
  >({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/customer/learn/video?asset=${encodeURIComponent(assetRowId)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (cancelled) return;
        if (r.ok && typeof d?.mp4Url === 'string') {
          setState({ kind: 'ready', mp4Url: d.mp4Url });
        } else {
          setState({
            kind: 'unavailable',
            message:
              (typeof d?.message === 'string' && d.message) ||
              'This video is unavailable right now.',
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ kind: 'unavailable', message: 'This video could not be loaded.' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [assetRowId]);

  if (state.kind === 'loading') {
    return <p className="text-[13px] text-muted-foreground">Loading video…</p>;
  }
  if (state.kind === 'unavailable') {
    return (
      <p className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
        <FileText className="size-3.5" /> {state.message}
      </p>
    );
  }
  return (
    <video
      controls
      preload="metadata"
      src={state.mp4Url}
      className="aspect-video w-full rounded-lg bg-black"
    />
  );
}

export default function LearnLessonViewerPage() {
  const params = useParams<{ id: string }>();
  const lessonId = String(params?.id || '');
  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [savingProgress, setSavingProgress] = useState(false);
  const startedRef = useRef(false);

  const load = useCallback(() => {
    if (!lessonId) return;
    fetch(`/api/customer/learn/lesson?id=${encodeURIComponent(lessonId)}`)
      .then(async (r) => {
        if (r.status === 401) {
          setUnauthorized(true);
          return null;
        }
        if (r.status === 404 || r.status === 403) {
          setNotFound(true);
          return null;
        }
        if (!r.ok) {
          setPageError('Could not load this lesson right now.');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d?.lesson) return;
        setLesson(d.lesson as LessonDetail);
        setPageError(null);
      })
      .catch(() => setPageError('Could not load this lesson right now.'));
  }, [lessonId]);

  useEffect(() => {
    load();
  }, [load]);

  // Opening a lesson starts it: record in_progress once per mount when
  // the learner hasn't started/completed it yet.
  useEffect(() => {
    if (!lesson || startedRef.current) return;
    if (lesson.myStatus && lesson.myStatus !== 'not_started') return;
    startedRef.current = true;
    fetch('/api/customer/learn/lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lessonId: lesson.id, action: 'start' }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.status) {
          setLesson((prev) =>
            prev ? { ...prev, myStatus: d.status, myProgress: d.progressPercentage } : prev,
          );
        }
      })
      .catch(() => undefined);
  }, [lesson]);

  const markComplete = useCallback(() => {
    if (!lesson || savingProgress) return;
    setSavingProgress(true);
    fetch('/api/customer/learn/lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lessonId: lesson.id, action: 'complete' }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.status) {
          setLesson((prev) =>
            prev
              ? {
                  ...prev,
                  myStatus: d.status,
                  myProgress: d.progressPercentage,
                  myCompletedAt: new Date().toISOString(),
                }
              : prev,
          );
        }
      })
      .catch(() => undefined)
      .finally(() => setSavingProgress(false));
  }, [lesson, savingProgress]);

  const loading = lesson === null && !unauthorized && !pageError && !notFound;
  const blocked = unauthorized || !!pageError || loading;
  const completed = lesson?.myStatus === 'completed' || !!lesson?.myCompletedAt;
  const hasContent =
    !!lesson &&
    ((lesson.contentBody && lesson.contentBody.trim().length > 0) || lesson.blocks.length > 0);

  return (
    <LearnSectionShell
      active="lessons"
      title={lesson ? lesson.title : 'Lesson'}
      intro={
        lesson
          ? `${lesson.courseTitle} · ${lesson.moduleTitle}`
          : 'Lesson material from your enrolled course.'
      }
    >
      <LearnSectionStates
        unauthorized={unauthorized}
        pageError={pageError}
        loading={loading}
        onRetry={load}
      />

      {!blocked && notFound && (
        <LearnEmptyState icon={BookOpen} title="This lesson isn't available">
          It may not be part of a course you&apos;re enrolled in, or it may
          have been removed. Head back to your lessons list to pick another.
        </LearnEmptyState>
      )}

      {!blocked && lesson && (
        <div className="space-y-5">
          <div>
            <Link
              href="/customer/learn/lessons"
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
            >
              <ArrowLeft className="size-3.5" /> All lessons
            </Link>
          </div>

          {/* Lesson header (§6.16.2.2.1) */}
          <header className="rounded-xl border bg-card p-6 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              {lesson.lessonType && (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                  {lesson.lessonType.replace(/_/g, ' ')}
                </span>
              )}
              {!lesson.isPublished && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                  Draft — not yet published
                </span>
              )}
              {lesson.isRequired && (
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Required
                </span>
              )}
              {lesson.estimatedMinutes != null && (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground">
                  <Clock className="size-3.5" /> {lesson.estimatedMinutes} min
                </span>
              )}
              {completed ? (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-primary">
                  <CheckCircle2 className="size-3.5" /> Completed
                  {lesson.myCompletedAt
                    ? ` · ${prettyDateTime(lesson.myCompletedAt)}`
                    : ''}
                </span>
              ) : lesson.myProgress != null && lesson.myProgress > 0 ? (
                <span className="text-[11.5px] font-semibold tabular-nums text-primary">
                  {Math.round(lesson.myProgress)}% through
                </span>
              ) : null}
            </div>
            {lesson.description && (
              <p className="mt-3 text-[13.5px] leading-relaxed text-muted-foreground">
                {lesson.description}
              </p>
            )}
          </header>

          {/* Lesson content (§6.16.3.1.1) */}
          {hasContent ? (
            <article className="space-y-5 rounded-xl border bg-card p-6 shadow-sm">
              {lesson.contentBody && lesson.contentBody.trim() && (
                <Paragraphs text={lesson.contentBody} />
              )}
              {lesson.blocks.map((block) => {
                const text = blockText(block);
                const url = blockUrl(block);
                const muxId = muxAssetRowId(block);
                return (
                  <section key={block.id} className="space-y-2">
                    {block.title && (
                      <h2 className="text-[15.5px] font-semibold text-foreground">
                        {block.title}
                      </h2>
                    )}
                    {text && <Paragraphs text={text} />}
                    {muxId && <MuxVideoBlock assetRowId={muxId} />}
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary underline-offset-2 hover:underline"
                      >
                        <ExternalLink className="size-3.5" />
                        {block.title || 'Open resource'}
                      </a>
                    )}
                    {!text && !url && !muxId && (
                      <p className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                        <FileText className="size-3.5" />
                        {block.blockType
                          ? `${block.blockType.replace(/_/g, ' ')} material`
                          : 'Lesson material'}
                      </p>
                    )}
                  </section>
                );
              })}
            </article>
          ) : (
            <LearnEmptyState icon={BookOpen} title="No lesson content yet">
              The school hasn&apos;t added the material for this lesson yet.
              When it&apos;s added, it will appear here.
            </LearnEmptyState>
          )}

          {/* Progress action */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-5 py-4 shadow-sm">
            <p className="text-[13px] text-muted-foreground">
              {completed
                ? 'You have completed this lesson.'
                : 'Finished reading? Mark the lesson complete to record your progress.'}
            </p>
            {!completed && (
              <Button
                onClick={markComplete}
                disabled={savingProgress}
                className="h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]"
              >
                <CheckCircle2 className="mr-1.5 size-4" />
                {savingProgress ? 'Saving…' : 'Mark complete'}
              </Button>
            )}
          </div>

          {/* Quick checks attached to this lesson (§6.16.3.3) */}
          {lesson.quickChecks.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-[15px] font-semibold text-foreground">Quick check</h2>
              {lesson.quickChecks.map((q) => (
                <Link
                  key={q.id}
                  href={`/customer/learn/quizzes/${q.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border bg-card px-5 py-4 shadow-sm transition-colors hover:border-primary/50"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10">
                      <HelpCircle className="size-4.5 text-primary" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold text-foreground">
                        {q.title}
                      </span>
                      <span className="block text-[12px] text-muted-foreground">
                        {q.passingScore != null ? `Passing ${q.passingScore}%` : 'Quick check'}
                        {!q.isPublished ? ' · Draft' : ''}
                      </span>
                    </span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              ))}
            </section>
          )}

          {/* Prev / next navigation (§6.16.3.1.7) */}
          {(lesson.previous || lesson.next) && (
            <nav
              aria-label="Lesson navigation"
              className="flex items-stretch justify-between gap-3"
            >
              {lesson.previous ? (
                <Link
                  href={`/customer/learn/lessons/${lesson.previous.id}`}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border bg-card px-4 py-3.5 shadow-sm transition-colors hover:border-primary/50"
                >
                  <ArrowLeft className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Previous lesson
                    </span>
                    <span className="block truncate text-[13px] font-semibold text-foreground">
                      {lesson.previous.title}
                    </span>
                  </span>
                </Link>
              ) : (
                <span className="flex-1" />
              )}
              {lesson.next ? (
                <Link
                  href={`/customer/learn/lessons/${lesson.next.id}`}
                  className="flex min-w-0 flex-1 items-center justify-end gap-2 rounded-xl border bg-card px-4 py-3.5 text-right shadow-sm transition-colors hover:border-primary/50"
                >
                  <span className="min-w-0">
                    <span className="block text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Next lesson
                    </span>
                    <span className="block truncate text-[13px] font-semibold text-foreground">
                      {lesson.next.title}
                    </span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              ) : (
                <span className="flex-1" />
              )}
            </nav>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
