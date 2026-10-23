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
//
// Viewer surfaces (§6.16.2.6 / §6.16.3.2 / §6.16.3.4): a lesson toolbar
// (mode switcher, read aloud, expand/collapse), Lesson / Resources /
// Quick Checks modes, a real <video> player for video blocks (native
// playback controls, caption track when the block carries one,
// fullscreen), image/diagram blocks with annotation markers when the
// block data carries annotations, a Key Takeaways box and a Transcript
// section — every one of them rendered only from data the lesson
// actually carries; absent data renders nothing, never a placeholder.
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FileText,
  HelpCircle,
  ListChecks,
  Pause,
  Play,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import ModelViewer3D from '@/components/pawz/ModelViewer3D';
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

type ViewerMode = 'lesson' | 'practice' | 'quiz' | 'resources';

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

function contentString(block: LessonBlock, keys: string[]): string | null {
  const c = block.content;
  if (!c) return null;
  for (const key of keys) {
    const v = c[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

function blockText(block: LessonBlock): string | null {
  if (block.body && block.body.trim()) return block.body;
  return contentString(block, ['text', 'body', 'caption', 'description']);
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

const VIDEO_EXT = /\.(mp4|webm|mov|m4v)(\?.*)?$/i;

function blockVideoUrl(block: LessonBlock): string | null {
  const direct = contentString(block, ['video_url', 'videoUrl']);
  if (direct) return direct;
  const url = blockUrl(block);
  if (!url) return null;
  if ((block.blockType || '').toLowerCase().includes('video')) return url;
  return VIDEO_EXT.test(url) ? url : null;
}

function blockCaptionsUrl(block: LessonBlock): string | null {
  return contentString(block, ['captions_url', 'caption_url', 'subtitles_url', 'captionsUrl']);
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)(\?.*)?$/i;

function blockImageUrl(block: LessonBlock): string | null {
  const direct = contentString(block, ['image_url', 'imageUrl']);
  if (direct) return direct;
  const url = blockUrl(block);
  if (!url) return null;
  const t = (block.blockType || '').toLowerCase();
  if (t.includes('image') || t.includes('diagram') || t.includes('figure')) return url;
  return IMAGE_EXT.test(url) ? url : null;
}

interface BlockAnnotation {
  label: string;
  x: number | null;
  y: number | null;
}

function blockAnnotations(block: LessonBlock): BlockAnnotation[] {
  const raw = block.content?.annotations;
  if (!Array.isArray(raw)) return [];
  const out: BlockAnnotation[] = [];
  for (const a of raw) {
    if (!a || typeof a !== 'object') continue;
    const rec = a as Record<string, unknown>;
    const label = typeof rec.label === 'string' ? rec.label : typeof rec.text === 'string' ? rec.text : '';
    if (!label) continue;
    out.push({
      label,
      x: typeof rec.x === 'number' ? rec.x : null,
      y: typeof rec.y === 'number' ? rec.y : null,
    });
  }
  return out;
}

function isTakeawaysBlock(block: LessonBlock): boolean {
  const t = (block.blockType || '').toLowerCase();
  return t.includes('takeaway');
}

function blockTakeaways(block: LessonBlock): string[] {
  const items = block.content?.items ?? block.content?.takeaways;
  if (Array.isArray(items)) {
    return items.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  }
  const text = blockText(block);
  if (!text) return [];
  return text.split(/\n+/).map((s) => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
}

function isTranscriptBlock(block: LessonBlock): boolean {
  const t = (block.blockType || '').toLowerCase();
  if (t.includes('transcript')) return true;
  return !!contentString(block, ['transcript']);
}

function blockTranscript(block: LessonBlock): string | null {
  return contentString(block, ['transcript']) ?? blockText(block);
}

const MODEL_EXT = /\.(glb|gltf)(\?.*)?$/i;

function blockModelUrl(block: LessonBlock): string | null {
  const direct = contentString(block, ['model_url', 'modelUrl', 'glb_url', 'gltf_url']);
  if (direct) return direct;
  const url = blockUrl(block);
  if (!url) return null;
  const t = (block.blockType || '').toLowerCase();
  if (t.includes('3d') || t.includes('model')) return url;
  return MODEL_EXT.test(url) ? url : null;
}

function blockKind(block: LessonBlock): 'video' | 'image' | 'takeaways' | 'transcript' | 'model3d' | 'text' {
  if (muxAssetRowId(block)) return 'video';
  if (blockVideoUrl(block)) return 'video';
  if (blockModelUrl(block)) return 'model3d';
  if (isTakeawaysBlock(block)) return 'takeaways';
  if (isTranscriptBlock(block)) return 'transcript';
  if (blockImageUrl(block)) return 'image';
  return 'text';
}

export default function LearnLessonViewerPage() {
  const params = useParams<{ id: string }>();
  const lessonId = String(params?.id || '');
  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [savingProgress, setSavingProgress] = useState(false);
  const [mode, setMode] = useState<ViewerMode>('lesson');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [speaking, setSpeaking] = useState(false);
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

  // Stop any read-aloud when leaving the lesson.
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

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

  const readableText = useMemo(() => {
    if (!lesson) return '';
    const parts: string[] = [lesson.title];
    if (lesson.description) parts.push(lesson.description);
    if (lesson.contentBody) parts.push(lesson.contentBody);
    for (const b of lesson.blocks) {
      const t = blockText(b);
      if (t) parts.push(t);
    }
    return parts.join('\n\n');
  }, [lesson]);

  const toggleReadAloud = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    if (!readableText) return;
    const utter = new SpeechSynthesisUtterance(readableText);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    setSpeaking(true);
  }, [speaking, readableText]);

  const loading = lesson === null && !unauthorized && !pageError && !notFound;
  const blocked = unauthorized || !!pageError || loading;
  const completed = lesson?.myStatus === 'completed' || !!lesson?.myCompletedAt;
  const hasContent =
    !!lesson &&
    ((lesson.contentBody && lesson.contentBody.trim().length > 0) || lesson.blocks.length > 0);
  const resourceBlocks = useMemo(
    () => (lesson ? lesson.blocks.filter((b) => blockUrl(b) && !blockVideoUrl(b)) : []),
    [lesson],
  );
  const practiceChecks = useMemo(
    () => (lesson ? lesson.quickChecks.filter((q) => (q.quizType || '').toLowerCase().includes('practice')) : []),
    [lesson],
  );
  const quizChecks = useMemo(
    () => (lesson ? lesson.quickChecks.filter((q) => !(q.quizType || '').toLowerCase().includes('practice')) : []),
    [lesson],
  );
  const allCollapsed = lesson ? lesson.blocks.length > 0 && lesson.blocks.every((b) => collapsed[b.id]) : false;

  const toggleBlock = (id: string) =>
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  const setAllBlocks = (collapse: boolean) => {
    if (!lesson) return;
    const next: Record<string, boolean> = {};
    for (const b of lesson.blocks) next[b.id] = collapse;
    setCollapsed(next);
  };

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

          {/* Lesson toolbar (§6.16.2.6.5): mode switcher (§6.16.2.6.1 /
              §6.16.3.2), read aloud (§6.16.2.2.5 / §6.16.3.1.3),
              expand/collapse (§6.16.3.1.5) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Lesson mode">
              {(
                [
                  { key: 'lesson', label: 'Lesson' },
                  { key: 'practice', label: 'Practice' },
                  { key: 'quiz', label: 'Quiz' },
                  { key: 'resources', label: 'Resources' },
                ] as { key: ViewerMode; label: string }[]
              ).map((t) => (
                <button
                  key={t.key}
                  role="tab"
                  aria-selected={mode === t.key}
                  onClick={() => setMode(t.key)}
                  className={cn(
                    'rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors',
                    mode === t.key
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t.label}
                  {t.key === 'practice' && practiceChecks.length > 0
                    ? ` (${practiceChecks.length})`
                    : ''}
                  {t.key === 'quiz' && quizChecks.length > 0
                    ? ` (${quizChecks.length})`
                    : ''}
                  {t.key === 'resources' && resourceBlocks.length > 0
                    ? ` (${resourceBlocks.length})`
                    : ''}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                onClick={toggleReadAloud}
                disabled={!readableText}
                className="h-8 rounded-lg px-3 text-[12px] font-semibold"
                aria-pressed={speaking}
              >
                {speaking ? <Pause className="mr-1.5 size-3.5" /> : <Play className="mr-1.5 size-3.5" />}
                {speaking ? 'Stop' : 'Read aloud'}
              </Button>
              {lesson.blocks.length > 0 && mode === 'lesson' && (
                <Button
                  variant="ghost"
                  onClick={() => setAllBlocks(!allCollapsed)}
                  className="h-8 rounded-lg px-3 text-[12px] font-semibold"
                >
                  {allCollapsed ? 'Expand all' : 'Collapse all'}
                </Button>
              )}
            </div>
          </div>

          {mode === 'lesson' && (
            <>
              {hasContent ? (
                <article className="space-y-5 rounded-xl border bg-card p-6 shadow-sm">
                  {lesson.contentBody && lesson.contentBody.trim() && (
                    <Paragraphs text={lesson.contentBody} />
                  )}
                  {lesson.blocks.map((block) => {
                    const kind = blockKind(block);
                    const isCollapsed = !!collapsed[block.id];
                    return (
                      <section key={block.id} className="space-y-2">
                        <button
                          onClick={() => toggleBlock(block.id)}
                          aria-expanded={!isCollapsed}
                          className="flex w-full items-center justify-between gap-2 text-left"
                        >
                          <span className="text-[15.5px] font-semibold text-foreground">
                            {block.title ||
                              (kind === 'takeaways'
                                ? 'Key takeaways'
                                : kind === 'transcript'
                                  ? 'Transcript'
                                  : kind === 'video'
                                    ? 'Video'
                                    : kind === 'model3d'
                                      ? 'Interactive 3D model'
                                      : '')}
                          </span>
                          <ChevronDown
                            className={cn(
                              'size-4 shrink-0 text-muted-foreground transition-transform',
                              isCollapsed && '-rotate-90',
                            )}
                          />
                        </button>
                        {!isCollapsed && <BlockBody block={block} kind={kind} />}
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
            </>
          )}

          {mode === 'resources' && (
            <section className="space-y-3">
              <h2 className="text-[15px] font-semibold text-foreground">Resources</h2>
              {resourceBlocks.length === 0 ? (
                <LearnEmptyState icon={FileText} title="No resources for this lesson">
                  This lesson doesn&apos;t link any extra material. When the
                  school adds resources, they will appear here.
                </LearnEmptyState>
              ) : (
                resourceBlocks.map((block) => (
                  <a
                    key={block.id}
                    href={blockUrl(block) || '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 rounded-xl border bg-card px-5 py-4 shadow-sm transition-colors hover:border-primary/50"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10">
                        <ExternalLink className="size-4.5 text-primary" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-semibold text-foreground">
                          {block.title || 'Lesson resource'}
                        </span>
                        <span className="block truncate text-[12px] text-muted-foreground">
                          {blockText(block) || blockUrl(block)}
                        </span>
                      </span>
                    </span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  </a>
                ))
              )}
            </section>
          )}

          {mode === 'practice' && (
            <div className="space-y-6">
              <CheckGroup title="Practice" checks={practiceChecks} />
              {practiceChecks.length === 0 && (
                <LearnEmptyState icon={ListChecks} title="No practice for this lesson">
                  This lesson has no practice checks attached. When the
                  school adds one, it will appear here.
                </LearnEmptyState>
              )}
            </div>
          )}

          {mode === 'quiz' && (
            <div className="space-y-6">
              <CheckGroup title="Quick checks" checks={quizChecks} />
              {quizChecks.length === 0 && (
                <LearnEmptyState icon={ListChecks} title="No quiz for this lesson">
                  This lesson has no quiz checks attached. When the school
                  adds one, it will appear here.
                </LearnEmptyState>
              )}
            </div>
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

function CheckGroup({ title, checks }: { title: string; checks: QuickCheck[] }) {
  if (checks.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-[15px] font-semibold text-foreground">{title}</h2>
      {checks.map((q) => (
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
  );
}

/** A video block's Mux asset reference (content convention:
 *  { muxAssetRowId } — the lms.mux_video_assets row, resolved to
 *  signed playback URLs by /api/customer/learn/video). Grafted from the
 *  telemedicine/LMS wave at the 2026-10-16 landing merge. */
function muxAssetRowId(block: LessonBlock): string | null {
  if ((block.blockType || '').toLowerCase() !== 'video') return null;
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

function BlockBody({ block, kind }: { block: LessonBlock; kind: ReturnType<typeof blockKind> }) {
  if (kind === 'model3d') {
    // §6.16.3.1.2 — interactive 3D model block (glTF/GLB via the
    // shared model-viewer surface).
    const src = blockModelUrl(block);
    const text = blockText(block);
    return (
      <div className="space-y-2">
        {src && <ModelViewer3D src={src} title={block.title || 'Interactive 3D model'} />}
        {text && <Paragraphs text={text} />}
      </div>
    );
  }
  if (kind === 'video') {
    const muxId = muxAssetRowId(block);
    const src = blockVideoUrl(block);
    const captions = blockCaptionsUrl(block);
    const text = blockText(block);
    return (
      <div className="space-y-2">
        {muxId ? (
          <MuxVideoBlock assetRowId={muxId} />
        ) : (
          src && (
            <video controls preload="metadata" className="w-full rounded-lg bg-black" src={src}>
              {captions && <track kind="captions" src={captions} label="Captions" />}
            </video>
          )
        )}
        {text && <Paragraphs text={text} />}
      </div>
    );
  }
  if (kind === 'takeaways') {
    const items = blockTakeaways(block);
    if (items.length === 0) return null;
    return (
      <div className="rounded-lg border border-primary/25 bg-primary/5 p-4">
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-primary">
          <Sparkles className="size-3.5" /> Key takeaways
        </p>
        <ul className="list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-foreground/90">
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      </div>
    );
  }
  if (kind === 'transcript') {
    const text = blockTranscript(block);
    if (!text) return null;
    return (
      <div className="rounded-lg bg-muted/50 p-4">
        <Paragraphs text={text} />
      </div>
    );
  }
  if (kind === 'image') {
    const src = blockImageUrl(block);
    const annotations = blockAnnotations(block);
    const text = blockText(block);
    return (
      <figure className="space-y-2">
        {src && (
          <span className="relative block overflow-hidden rounded-lg border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={block.title || 'Lesson diagram'} className="w-full" />
            {annotations
              .filter((a) => a.x != null && a.y != null)
              .map((a, i) => (
                <span
                  key={i}
                  title={a.label}
                  className="absolute flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground shadow"
                  style={{ left: `${a.x}%`, top: `${a.y}%` }}
                >
                  {i + 1}
                </span>
              ))}
          </span>
        )}
        {annotations.length > 0 && (
          <ol className="list-decimal space-y-1 pl-5 text-[13px] text-muted-foreground">
            {annotations.map((a, i) => (
              <li key={i}>{a.label}</li>
            ))}
          </ol>
        )}
        {text && (
          <figcaption>
            <Paragraphs text={text} />
          </figcaption>
        )}
      </figure>
    );
  }
  const text = blockText(block);
  const url = blockUrl(block);
  return (
    <>
      {text && <Paragraphs text={text} />}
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
      {!text && !url && (
        <p className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <FileText className="size-3.5" />
          {block.blockType
            ? `${block.blockType.replace(/_/g, ' ')} material`
            : 'Lesson material'}
        </p>
      )}
    </>
  );
}
