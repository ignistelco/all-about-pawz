'use client';

// ============================================================================
// Learn Books / Reads (Customer Portal Tree §6.16.7) — reading over
// lms.reading_lists / reading_list_items / reading_progress /
// content_library_items: stat cards (books read, hours this month from
// time_spent_seconds, average rating), an aggregate progress dial,
// filter tabs (Continue reading / Finished / My library / Add to
// library), book cards with cover-or-initial tiles and subject (type)
// tags, a Recently Finished list, a real Add to Library write, book
// ratings (lms.book_ratings) and the reading goal (lms.reading_goals)
// with this month's progress — the stores landed with migration
// 20261064; before that, ratings and goals were not shown rather
// than invented.
// ============================================================================

import { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Clock, Library, Plus, Star, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface ListItem {
  id: string;
  itemType: string | null;
  contentItemId: string | null;
  title: string | null;
}

interface ReadingList {
  id: string;
  title: string;
  description: string | null;
  listType: string | null;
  itemCount: number;
  items: ListItem[];
}

interface ProgressRow {
  id: string;
  contentItemId: string | null;
  itemTitle: string | null;
  itemType: string | null;
  courseTitle: string | null;
  readingStatus: string | null;
  progressPercentage: number | null;
  currentPage: number | null;
  totalPages: number | null;
  currentSection: string | null;
  totalSections: number | null;
  coverUrl: string | null;
  lastReadAt: string | null;
  completedAt: string | null;
}

interface LibraryItem {
  id: string;
  title: string;
  itemType: string | null;
  coverUrl: string | null;
  author: string | null;
}

interface BookRating {
  contentItemId: string;
  average: number | null;
  count: number;
  mine: number | null;
}

interface ReadingGoal {
  period: string;
  targetBooks: number | null;
  targetMinutes: number | null;
  booksFinished: number;
  minutesRead: number;
}

interface BooksPayload {
  readingLists: ReadingList[];
  readingProgress: ProgressRow[];
  hoursThisMonth: number;
  libraryItems: LibraryItem[];
  bookRatings: BookRating[];
  averageRating: number | null;
  readingGoal: ReadingGoal | null;
}

type BooksTab = 'continue' | 'finished' | 'library' | 'add';

function CoverTile({ title, coverUrl, size = 'md' }: { title: string; coverUrl: string | null; size?: 'md' | 'sm' }) {
  const cls = size === 'md' ? 'h-28 w-20 text-[22px]' : 'h-16 w-12 text-[16px]';
  if (coverUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={coverUrl} alt="" className={cn('shrink-0 rounded-md border object-cover', cls)} />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md border bg-primary/10 font-bold text-primary',
        cls,
      )}
    >
      {(title.trim().charAt(0) || 'B').toUpperCase()}
    </span>
  );
}

function ProgressDial({ value }: { value: number | null }) {
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value));
  const r = 30;
  const circumference = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex size-20 items-center justify-center">
      <svg width="80" height="80" viewBox="0 0 80 80" role="img" aria-label={value == null ? 'No reading progress yet' : `Overall reading progress ${pct} percent`}>
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" className="stroke-muted" />
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - (pct / 100) * circumference}
          transform="rotate(-90 40 40)"
          className="stroke-primary"
        />
      </svg>
      <span className="absolute text-[14px] font-bold tabular-nums text-foreground">
        {value == null ? '—' : `${Math.round(pct)}%`}
      </span>
    </span>
  );
}

function StarsRow({
  mine,
  average,
  count,
  busy,
  onRate,
}: {
  mine: number | null;
  average: number | null;
  count: number;
  busy: boolean;
  onRate: (rating: number) => void;
}) {
  return (
    <span className="mt-2 flex flex-wrap items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={busy}
          onClick={() => onRate(n)}
          aria-label={`Rate ${n} star${n === 1 ? '' : 's'}`}
          className="p-0.5 disabled:opacity-50"
        >
          <Star
            className={cn(
              'size-4',
              (mine ?? 0) >= n ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground',
            )}
          />
        </button>
      ))}
      <span className="ml-1.5 text-[11.5px] text-muted-foreground">
        {average != null ? `Average ${average.toFixed(1)} · ${count} rating${count === 1 ? '' : 's'}` : 'Not rated yet — tap a star'}
      </span>
    </span>
  );
}

export default function LearnBooksPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<BooksPayload>('books');
  const lists = data?.readingLists ?? [];
  const progress = data?.readingProgress ?? [];
  const libraryItems = data?.libraryItems ?? [];
  const hoursThisMonth = data?.hoursThisMonth ?? 0;
  const bookRatings = data?.bookRatings ?? [];
  const averageRating = data?.averageRating ?? null;
  const readingGoal = data?.readingGoal ?? null;
  const blocked = unauthorized || !!pageError || loading;

  const ratingFor = (contentItemId: string | null): BookRating | null =>
    contentItemId ? (bookRatings.find((r) => r.contentItemId === contentItemId) ?? null) : null;

  const postBooks = async (payload: Record<string, unknown>): Promise<boolean> => {
    try {
      const res = await fetch('/api/customer/learn/sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'books', ...payload }),
      });
      const d = await res.json().catch(() => null);
      return res.ok && !!d?.ok;
    } catch {
      return false;
    }
  };

  const [ratingBusy, setRatingBusy] = useState<string | null>(null);
  const rateBook = async (contentItemId: string, rating: number) => {
    setRatingBusy(contentItemId);
    const ok = await postBooks({ action: 'rate_book', contentItemId, rating });
    if (!ok) setActionError('That rating could not be saved. Please try again.');
    else reload();
    setRatingBusy(null);
  };

  const [loggingId, setLoggingId] = useState<string | null>(null);
  const logReading = async (p: ProgressRow, seconds: number, finish = false) => {
    if (!p.contentItemId) return;
    setLoggingId(p.id);
    const ok = await postBooks({
      action: 'log_reading',
      contentItemId: p.contentItemId,
      seconds,
      ...(finish ? { progressPercentage: 100 } : {}),
    });
    if (!ok) setActionError('That reading time could not be saved. Please try again.');
    else reload();
    setLoggingId(null);
  };

  const [goalBooks, setGoalBooks] = useState('');
  const [goalMinutes, setGoalMinutes] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);
  const saveGoal = async () => {
    setSavingGoal(true);
    const ok = await postBooks({
      action: 'set_reading_goal',
      period: 'month',
      targetBooks: goalBooks === '' ? null : Number(goalBooks),
      targetMinutes: goalMinutes === '' ? null : Number(goalMinutes),
    });
    if (!ok) setActionError('That goal could not be saved. Please try again.');
    else reload();
    setSavingGoal(false);
  };

  const [tab, setTab] = useState<BooksTab>('continue');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const inProgress = useMemo(
    () => progress.filter((p) => !p.completedAt && p.readingStatus !== 'completed'),
    [progress],
  );
  const finished = useMemo(
    () => progress.filter((p) => p.completedAt || p.readingStatus === 'completed'),
    [progress],
  );
  const overallProgress = useMemo(() => {
    const vals = progress
      .map((p) => p.progressPercentage)
      .filter((v): v is number => v != null);
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }, [progress]);

  const addToLibrary = async (item: LibraryItem) => {
    setAddingId(item.id);
    setActionError(null);
    try {
      const res = await fetch('/api/customer/learn/sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: 'books',
          action: 'add_to_library',
          contentItemId: item.id,
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.ok) throw new Error('failed');
      reload();
      setTab('library');
    } catch {
      setActionError('That book could not be added. Please try again.');
    } finally {
      setAddingId(null);
    }
  };

  const progressCard = (p: ProgressRow) => (
    <article key={p.id} className="flex gap-4 rounded-xl border bg-card p-5 shadow-sm">
      <CoverTile title={p.itemTitle || 'Reading'} coverUrl={p.coverUrl} />
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[14.5px] font-semibold text-foreground">
          {p.itemTitle || 'Reading in progress'}
        </h3>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          {p.itemType && (
            <span className="mr-2 rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide">
              {p.itemType.replace(/_/g, ' ')}
            </span>
          )}
          {p.courseTitle ?? ''}
        </p>
        {p.currentSection && (
          <p className="mt-1.5 text-[12.5px] text-muted-foreground">
            {p.currentSection}
            {p.totalSections != null ? ` · ${p.totalSections} sections in all` : ''}
          </p>
        )}
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">
          {p.currentPage != null && p.totalPages != null
            ? `Page ${p.currentPage} of ${p.totalPages}`
            : p.currentPage != null
              ? `Page ${p.currentPage}`
              : ''}
          {p.lastReadAt ? ` · Last read ${prettyDate(p.lastReadAt)}` : ''}
        </p>
        {p.progressPercentage != null && (
          <div className="mt-2.5 flex items-center gap-2">
            <div
              role="progressbar"
              aria-valuenow={Math.round(p.progressPercentage)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, p.progressPercentage))}%` }} />
            </div>
            <span className="text-[11.5px] font-semibold tabular-nums text-muted-foreground">
              {Math.round(p.progressPercentage)}%
            </span>
          </div>
        )}
        {p.contentItemId && (
          <StarsRow
            mine={ratingFor(p.contentItemId)?.mine ?? null}
            average={ratingFor(p.contentItemId)?.average ?? null}
            count={ratingFor(p.contentItemId)?.count ?? 0}
            busy={ratingBusy === p.contentItemId}
            onRate={(n) => void rateBook(p.contentItemId as string, n)}
          />
        )}
        <span className="mt-3 flex flex-wrap gap-2">
          {p.contentItemId && (
            <Button
              variant="outline"
              onClick={() => {
                setHighlightId(p.contentItemId);
                setTab('library');
              }}
              className="h-8 rounded-lg px-3 text-[12px] font-semibold"
            >
              <BookOpen className="mr-1.5 size-3.5" /> Continue
            </Button>
          )}
          {p.contentItemId && !p.completedAt && p.readingStatus !== 'completed' && (
            <>
              <Button
                variant="outline"
                disabled={loggingId === p.id}
                onClick={() => void logReading(p, 15 * 60)}
                className="h-8 rounded-lg px-3 text-[12px] font-semibold"
              >
                <Clock className="mr-1.5 size-3.5" /> Log 15 min
              </Button>
              <Button
                variant="outline"
                disabled={loggingId === p.id}
                onClick={() => void logReading(p, 0, true)}
                className="h-8 rounded-lg px-3 text-[12px] font-semibold"
              >
                <CheckCircle2 className="mr-1.5 size-3.5" /> Mark finished
              </Button>
            </>
          )}
        </span>
      </div>
    </article>
  );

  return (
    <LearnSectionShell
      active="books"
      title="Books / Reads"
      intro="Your reading lists, what's in progress, and what you've finished."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {actionError && (
        <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-[12.5px] font-medium text-destructive">
          {actionError}
        </p>
      )}
      {!blocked && (
        <div className="space-y-5">
          {/* Stats (§6.16.7.3): overall dial, books read, hours this month, average rating */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center gap-4 rounded-xl border bg-card p-4 shadow-sm">
              <ProgressDial value={overallProgress} />
              <span>
                <span className="block text-[13px] font-semibold text-foreground">Reading progress</span>
                <span className="block text-[12px] text-muted-foreground">Across everything you&apos;re reading</span>
              </span>
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                <CheckCircle2 className="size-3.5" /> Books read
              </p>
              <p className="mt-1.5 text-[26px] font-bold tabular-nums text-foreground">{finished.length}</p>
              <p className="text-[12px] text-muted-foreground">Finished reads</p>
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                <Clock className="size-3.5" /> Hours this month
              </p>
              <p className="mt-1.5 text-[26px] font-bold tabular-nums text-foreground">{hoursThisMonth}</p>
              <p className="text-[12px] text-muted-foreground">Time spent reading</p>
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                <Star className="size-3.5" /> Average rating
              </p>
              <p className="mt-1.5 text-[26px] font-bold tabular-nums text-foreground">
                {averageRating != null ? averageRating.toFixed(1) : '—'}
              </p>
              <p className="text-[12px] text-muted-foreground">
                {averageRating != null ? 'Across your rated books' : 'Rate a book to start'}
              </p>
            </div>
          </div>

          {/* Reading goal (§6.16.7.4) */}
          <div className="rounded-xl border bg-card p-5 shadow-sm">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
              <Target className="size-4 text-primary" /> This month&apos;s reading goal
            </p>
            {readingGoal && (readingGoal.targetBooks != null || readingGoal.targetMinutes != null) ? (
              <div className="mt-3 space-y-2.5">
                {readingGoal.targetBooks != null && (
                  <div>
                    <p className="text-[12.5px] text-muted-foreground">
                      {readingGoal.booksFinished} of {readingGoal.targetBooks} books finished
                    </p>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.min(100, (readingGoal.booksFinished / Math.max(1, readingGoal.targetBooks)) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
                {readingGoal.targetMinutes != null && (
                  <div>
                    <p className="text-[12.5px] text-muted-foreground">
                      {readingGoal.minutesRead} of {readingGoal.targetMinutes} minutes read
                    </p>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.min(100, (readingGoal.minutesRead / Math.max(1, readingGoal.targetMinutes)) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-1.5 text-[12.5px] text-muted-foreground">
                No goal set yet — pick a target and this card tracks it against your real reading.
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <label className="text-[12px] text-muted-foreground">
                Books / month
                <input
                  type="number"
                  min={0}
                  value={goalBooks}
                  onChange={(e) => setGoalBooks(e.target.value)}
                  placeholder={readingGoal?.targetBooks != null ? String(readingGoal.targetBooks) : '2'}
                  className="mt-1 block h-9 w-28 rounded-lg border bg-background px-3 text-[13px] text-foreground outline-none focus:border-primary"
                />
              </label>
              <label className="text-[12px] text-muted-foreground">
                Minutes / month
                <input
                  type="number"
                  min={0}
                  value={goalMinutes}
                  onChange={(e) => setGoalMinutes(e.target.value)}
                  placeholder={readingGoal?.targetMinutes != null ? String(readingGoal.targetMinutes) : '300'}
                  className="mt-1 block h-9 w-28 rounded-lg border bg-background px-3 text-[13px] text-foreground outline-none focus:border-primary"
                />
              </label>
              <Button
                onClick={() => void saveGoal()}
                disabled={savingGoal || (goalBooks === '' && goalMinutes === '')}
                className="h-9 rounded-lg px-4 text-[12px] font-semibold"
              >
                {savingGoal ? 'Saving…' : 'Save goal'}
              </Button>
            </div>
          </div>

          {/* Filter tabs (§6.16.7.1) */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Books views">
            {(
              [
                { key: 'continue', label: `Continue reading (${inProgress.length})` },
                { key: 'finished', label: `Finished (${finished.length})` },
                { key: 'library', label: 'My library' },
                { key: 'add', label: 'Add to library' },
              ] as { key: BooksTab; label: string }[]
            ).map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors',
                  tab === t.key
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Recently Finished rail (§6.16.7.5) — the latest completed
              reads, visible from the default view. */}
          {tab === 'continue' && finished.length > 0 && (
            <section aria-label="Recently finished" className="space-y-2">
              <h3 className="text-[13px] font-semibold text-foreground">Recently finished</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {[...finished]
                  .sort((a, b) => String(b.completedAt ?? b.lastReadAt ?? '').localeCompare(String(a.completedAt ?? a.lastReadAt ?? '')))
                  .slice(0, 4)
                  .map((p) => (
                    <article key={p.id} className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
                      <CoverTile title={p.itemTitle || 'Reading'} coverUrl={p.coverUrl} />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium text-foreground">{p.itemTitle}</span>
                        <span className="block text-[11.5px] text-muted-foreground">
                          Finished{p.completedAt ? ` ${prettyDate(p.completedAt)}` : ''}
                        </span>
                      </span>
                    </article>
                  ))}
              </div>
            </section>
          )}

          {tab === 'continue' && (
            <div className="space-y-3">
              {inProgress.length === 0 ? (
                <LearnEmptyState icon={BookOpen} title="Nothing in progress">
                  You don&apos;t have any reading under way. Add a book from
                  the library and it will show up here as you read.
                </LearnEmptyState>
              ) : (
                inProgress.map(progressCard)
              )}
            </div>
          )}

          {tab === 'finished' && (
            <div className="space-y-3">
              {finished.length === 0 ? (
                <LearnEmptyState icon={CheckCircle2} title="No finished reads yet">
                  Books you finish will be listed here.
                </LearnEmptyState>
              ) : (
                finished.map((p) => (
                  <article key={p.id} className="flex items-center gap-4 rounded-xl border bg-card px-5 py-4 shadow-sm">
                    <CoverTile title={p.itemTitle || 'Book'} coverUrl={p.coverUrl} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-foreground">
                        {p.itemTitle || 'Finished read'}
                      </span>
                      <span className="block text-[12px] text-muted-foreground">
                        {p.courseTitle ? `${p.courseTitle} · ` : ''}
                        {p.completedAt ? `Finished ${prettyDate(p.completedAt)}` : 'Finished'}
                      </span>
                    </span>
                    <CheckCircle2 className="size-5 shrink-0 text-primary" />
                  </article>
                ))
              )}
            </div>
          )}

          {tab === 'library' && (
            <div className="space-y-6">
              {lists.length === 0 ? (
                <LearnEmptyState icon={Library} title="Your library is empty">
                  You haven&apos;t saved any reading lists yet. Add a book
                  from the library and your shelf will start here.
                </LearnEmptyState>
              ) : (
                lists.map((l) => (
                  <section key={l.id} aria-label={l.title} className="space-y-3">
                    <div>
                      <h2 className="text-[15px] font-semibold text-foreground">{l.title}</h2>
                      {l.description && (
                        <p className="mt-0.5 text-[12.5px] text-muted-foreground">{l.description}</p>
                      )}
                    </div>
                    {l.items.length === 0 ? (
                      <p className="text-[13px] text-muted-foreground">This list is empty.</p>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {l.items.map((i) => (
                          <article
                            key={i.id}
                            id={i.contentItemId ? `lib-${i.contentItemId}` : undefined}
                            className={cn(
                              'flex gap-3.5 rounded-xl border bg-card p-4 shadow-sm',
                              i.contentItemId && i.contentItemId === highlightId && 'border-primary ring-1 ring-primary',
                            )}
                          >
                            <CoverTile title={i.title || 'Book'} coverUrl={null} size="sm" />
                            <span className="min-w-0">
                              <span className="block truncate text-[13.5px] font-semibold text-foreground">
                                {i.title || 'Untitled item'}
                              </span>
                              {i.itemType && (
                                <span className="mt-1 inline-block rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {i.itemType.replace(/_/g, ' ')}
                                </span>
                              )}
                            </span>
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                ))
              )}
            </div>
          )}

          {tab === 'add' && (
            <div className="space-y-3">
              {libraryItems.length === 0 ? (
                <LearnEmptyState icon={Library} title="Nothing to add right now">
                  Every library book is already on your lists, or the
                  school hasn&apos;t stocked the library yet.
                </LearnEmptyState>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {libraryItems.map((item) => (
                    <article key={item.id} className="flex gap-3.5 rounded-xl border bg-card p-4 shadow-sm">
                      <CoverTile title={item.title} coverUrl={item.coverUrl} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-semibold text-foreground">
                          {item.title}
                        </span>
                        <span className="block text-[12px] text-muted-foreground">
                          {item.author ?? ''}
                          {item.itemType ? `${item.author ? ' · ' : ''}${item.itemType.replace(/_/g, ' ')}` : ''}
                        </span>
                        <Button
                          onClick={() => addToLibrary(item)}
                          disabled={addingId === item.id}
                          className="mt-2 h-8 rounded-lg px-3 text-[11.5px] font-bold uppercase tracking-[0.08em]"
                        >
                          <Plus className="mr-1 size-3.5" />
                          {addingId === item.id ? 'Adding…' : 'Add to library'}
                        </Button>
                      </span>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
