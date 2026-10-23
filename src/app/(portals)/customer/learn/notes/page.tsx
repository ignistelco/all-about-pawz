'use client';

// ============================================================================
// Learn Notes (Customer Portal Tree §6.16.6) — the learner's notes over
// lms.learner_notes: filter tabs (All / Pinned / Favorites / Summarized
// / by course), a sort dropdown, note cards with SEPARATE pin and
// favorite toggles (pin = is_pinned; favorite = is_favorite, migration
// 20261064 — §6.16.6.2.2) and a three-dot menu (open, pin, favorite,
// copy, delete), a full note detail view with the AI summary when one
// exists, and note creation — all writes through POST
// /api/customer/learn/sections (owner-scoped). A note's heading is its
// stored title when the column carries one, otherwise the note's own
// first line.
// ============================================================================

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Copy,
  Heart,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Sparkles,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface NoteRow {
  id: string;
  title: string | null;
  content: string;
  aiSummary: string | null;
  noteType: string | null;
  isPinned: boolean;
  pinSupported: boolean;
  isFavorite: boolean;
  favoriteSupported: boolean;
  tags: string[];
  courseId: string | null;
  courseTitle: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

type NoteFilter = 'all' | 'pinned' | 'favorites' | 'summarized' | 'cohort';

interface SharedNote {
  id: string;
  content: string;
  authorName: string | null;
  courseId: string | null;
  courseTitle: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}
type NoteSort = 'updated' | 'created' | 'title';

function noteHeading(n: NoteRow): string {
  if (n.title && n.title.trim()) return n.title.trim();
  const firstLine = n.content.split('\n').map((s) => s.trim()).find(Boolean);
  return firstLine ? firstLine.slice(0, 90) : 'Untitled note';
}

export default function LearnNotesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<{
    notes: NoteRow[];
    sharedNotes?: SharedNote[];
  }>('notes');
  const notes = useMemo(() => data?.notes ?? [], [data]);
  const sharedNotes = useMemo(() => data?.sharedNotes ?? [], [data]);
  const blocked = unauthorized || !!pageError || loading;

  const [filter, setFilter] = useState<NoteFilter>('all');
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [sort, setSort] = useState<NoteSort>('updated');
  const [openId, setOpenId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState('');
  const [shareDraft, setShareDraft] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pinNotice, setPinNotice] = useState(false);

  const courses = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of notes) {
      if (n.courseId && n.courseTitle) map.set(n.courseId, n.courseTitle);
    }
    return [...map.entries()].map(([id, title]) => ({ id, title }));
  }, [notes]);

  const visible = useMemo(() => {
    let list = notes;
    if (filter === 'pinned') list = list.filter((n) => n.isPinned);
    if (filter === 'favorites') list = list.filter((n) => n.isFavorite);
    if (filter === 'summarized') list = list.filter((n) => n.aiSummary);
    if (courseFilter !== 'all') list = list.filter((n) => n.courseId === courseFilter);
    const sorted = [...list];
    if (sort === 'updated') {
      sorted.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
    } else if (sort === 'created') {
      sorted.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
    } else {
      sorted.sort((a, b) => noteHeading(a).localeCompare(noteHeading(b)));
    }
    // Pinned first within the All view, matching the page's promise.
    if (filter === 'all') {
      sorted.sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
    }
    return sorted;
  }, [notes, filter, courseFilter, sort]);

  const openNote = notes.find((n) => n.id === openId) ?? null;

  const post = async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/customer/learn/sections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section: 'notes', ...payload }),
    }).catch(() => null);
    if (!res) return { ok: false, error: 'network' };
    const d = await res.json().catch(() => null);
    return { ok: res.ok && !!d?.ok, error: (d?.error as string) || 'failed' };
  };

  const togglePin = async (n: NoteRow) => {
    setActionError(null);
    const r = await post({ action: 'pin', noteId: n.id, pinned: !n.isPinned });
    if (r.ok) {
      reload();
    } else if (r.error === 'pin_unavailable') {
      setPinNotice(true);
    } else {
      setActionError('That change could not be saved. Please try again.');
    }
  };

  const toggleFavorite = async (n: NoteRow) => {
    setActionError(null);
    const r = await post({ action: 'favorite', noteId: n.id, favorite: !n.isFavorite });
    if (r.ok) {
      reload();
    } else {
      setActionError('That change could not be saved. Please try again.');
    }
  };

  const createNote = async () => {
    if (busy || !draft.trim()) return;
    setBusy(true);
    setActionError(null);
    const r = await post({ action: 'create', body: draft, visibility: shareDraft ? 'cohort' : 'private' });
    setBusy(false);
    if (r.ok) {
      setDraft('');
      setShareDraft(false);
      setCreating(false);
      reload();
    } else {
      setActionError('Your note could not be saved. Please try again.');
    }
  };

  const saveEdit = async () => {
    if (!openNote || busy || !editDraft.trim()) return;
    setBusy(true);
    setActionError(null);
    const r = await post({ action: 'update', noteId: openNote.id, body: editDraft });
    setBusy(false);
    if (r.ok) {
      setEditing(false);
      reload();
    } else {
      setActionError('Your edit could not be saved. Please try again.');
    }
  };

  const deleteNote = async (n: NoteRow) => {
    setActionError(null);
    const r = await post({ action: 'delete', noteId: n.id });
    if (r.ok) {
      setMenuId(null);
      if (openId === n.id) setOpenId(null);
      reload();
    } else {
      setActionError('That note could not be deleted. Please try again.');
    }
  };

  const copyNote = (n: NoteRow) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(n.content).catch(() => undefined);
    }
    setMenuId(null);
  };

  return (
    <LearnSectionShell
      active="notes"
      title="Notes"
      intro="The notes you've kept while learning — pinned first, then most recent."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {actionError && (
        <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-[12.5px] font-medium text-destructive">
          {actionError}
        </p>
      )}
      {pinNotice && (
        <p className="mb-4 rounded-lg border bg-muted/40 px-4 py-2.5 text-[12.5px] font-medium text-muted-foreground">
          Pinning isn&apos;t enabled on this workspace yet — your notes are
          all kept here in date order until it is.
          <button onClick={() => setPinNotice(false)} className="ml-2 font-semibold text-primary underline-offset-2 hover:underline">
            Dismiss
          </button>
        </p>
      )}

      {!blocked && openNote && (
        <div className="space-y-4">
          <button
            onClick={() => {
              setOpenId(null);
              setEditing(false);
            }}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
          >
            <ArrowLeft className="size-3.5" /> All notes
          </button>
          <article className="rounded-xl border bg-card p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="min-w-0 text-[18px] font-semibold leading-snug text-foreground">
                {noteHeading(openNote)}
              </h2>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button variant="outline" onClick={() => togglePin(openNote)} className="h-8 rounded-lg px-3 text-[12px] font-semibold">
                  {openNote.isPinned ? <PinOff className="mr-1.5 size-3.5" /> : <Pin className="mr-1.5 size-3.5" />}
                  {openNote.isPinned ? 'Unpin' : 'Pin'}
                </Button>
                <Button variant="outline" onClick={() => toggleFavorite(openNote)} className="h-8 rounded-lg px-3 text-[12px] font-semibold">
                  <Heart className={cn('mr-1.5 size-3.5', openNote.isFavorite && 'fill-current text-destructive')} />
                  {openNote.isFavorite ? 'Unfavorite' : 'Favorite'}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setEditDraft(openNote.content);
                    setEditing((v) => !v);
                  }}
                  className="h-8 rounded-lg px-3 text-[12px] font-semibold"
                >
                  <Pencil className="mr-1.5 size-3.5" /> Edit
                </Button>
                <Button variant="outline" onClick={() => deleteNote(openNote)} className="h-8 rounded-lg px-3 text-[12px] font-semibold text-destructive">
                  <Trash2 className="mr-1.5 size-3.5" /> Delete
                </Button>
              </div>
            </div>
            <p className="mt-1.5 text-[12px] text-muted-foreground">
              {openNote.courseTitle ? `${openNote.courseTitle} · ` : ''}
              {openNote.createdAt ? `Created ${prettyDateTime(openNote.createdAt)} · ` : ''}
              {openNote.updatedAt ? `Updated ${prettyDateTime(openNote.updatedAt)}` : ''}
            </p>
            {openNote.tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {openNote.tags.map((t) => (
                  <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-semibold text-muted-foreground">
                    {t}
                  </span>
                ))}
              </div>
            )}
            {openNote.aiSummary && (
              <div className="mt-4 rounded-lg border border-primary/25 bg-primary/5 p-4">
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-primary">
                  <Sparkles className="size-3.5" /> AI summary
                </p>
                <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground/90">
                  {openNote.aiSummary}
                </p>
              </div>
            )}
            {editing ? (
              <div className="mt-4 space-y-2">
                <textarea
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  rows={10}
                  maxLength={20000}
                  aria-label="Note text"
                  className="w-full rounded-lg border bg-background px-3 py-2.5 text-[14px] leading-relaxed outline-none focus:border-primary"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                  <Button onClick={saveEdit} disabled={busy} className="h-9 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.1em]">
                    {busy ? 'Saving…' : 'Save note'}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-4 whitespace-pre-wrap text-[14.5px] leading-relaxed text-foreground/90">
                {openNote.content}
              </p>
            )}
          </article>
        </div>
      )}

      {!blocked && !openNote && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Note filters">
              {(
                [
                  { key: 'all', label: 'All notes' },
                  { key: 'pinned', label: 'Pinned' },
                  { key: 'favorites', label: 'Favorites' },
                  { key: 'cohort', label: 'Cohort shared' },
                  { key: 'summarized', label: 'With AI summary' },
                ] as { key: NoteFilter; label: string }[]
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
              {courses.length > 0 && (
                <select
                  value={courseFilter}
                  onChange={(e) => setCourseFilter(e.target.value)}
                  aria-label="Filter by course"
                  className="h-8 rounded-full border bg-background px-3 text-[12px] font-semibold outline-none focus:border-primary"
                >
                  <option value="all">All courses</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as NoteSort)}
                aria-label="Sort notes"
                className="h-9 rounded-lg border bg-background px-2.5 text-[12.5px] font-medium outline-none focus:border-primary"
              >
                <option value="updated">Recently updated</option>
                <option value="created">Recently created</option>
                <option value="title">Title A–Z</option>
              </select>
              <Button
                onClick={() => setCreating((v) => !v)}
                className="h-9 rounded-lg px-3.5 text-[12px] font-bold uppercase tracking-[0.1em]"
              >
                <Plus className="mr-1.5 size-4" /> New note
              </Button>
            </div>
          </div>

          {creating && (
            <section aria-label="New note" className="space-y-2 rounded-xl border bg-card p-5 shadow-sm">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={5}
                maxLength={20000}
                placeholder="Write your note — the first line becomes its heading."
                aria-label="Note text"
                className="w-full rounded-lg border bg-background px-3 py-2.5 text-[14px] leading-relaxed outline-none focus:border-primary"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={shareDraft}
                    onChange={(e) => setShareDraft(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  Share with my cohort (visible to cohort-mates on the same course)
                </label>
                <span className="flex gap-2">
                  <Button variant="ghost" onClick={() => setCreating(false)}>
                    Cancel
                  </Button>
                  <Button onClick={createNote} disabled={busy || !draft.trim()} className="h-9 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.1em]">
                    {busy ? 'Saving…' : 'Save note'}
                  </Button>
                </span>
              </div>
            </section>
          )}

          {filter === 'cohort' ? (
            sharedNotes.length === 0 ? (
              <LearnEmptyState icon={StickyNote} title="No cohort-shared notes yet">
                When a cohort-mate shares a note on a course you share, it
                appears here. Share one of yours with the checkbox on a new
                note.
              </LearnEmptyState>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {sharedNotes.map((n) => (
                  <article key={n.id} className="rounded-xl border bg-card p-5 shadow-sm">
                    <p className="line-clamp-5 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/90">
                      {n.content}
                    </p>
                    <p className="mt-3 text-[11.5px] text-muted-foreground">
                      Shared by {n.authorName || 'a cohort member'}
                      {n.courseTitle ? ` · ${n.courseTitle}` : ''}
                      {n.updatedAt ? ` · ${prettyDate(n.updatedAt)}` : ''}
                    </p>
                  </article>
                ))}
              </div>
            )
          ) : notes.length === 0 ? (
            <LearnEmptyState icon={StickyNote} title="No notes yet">
              You haven&apos;t saved any notes. Write your first one with
              New note — it will be kept here.
            </LearnEmptyState>
          ) : visible.length === 0 ? (
            <LearnEmptyState icon={StickyNote} title="No notes match this filter">
              Nothing here under this filter. Try All notes, or write a new
              note.
            </LearnEmptyState>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {visible.map((n) => (
                <article key={n.id} className="relative rounded-xl border bg-card p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <button onClick={() => setOpenId(n.id)} className="min-w-0 text-left">
                      <h2 className="truncate text-[14.5px] font-semibold leading-snug text-foreground">
                        {noteHeading(n)}
                      </h2>
                    </button>
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        onClick={() => toggleFavorite(n)}
                        aria-label={n.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                        aria-pressed={n.isFavorite}
                        className={cn(
                          'flex size-7 items-center justify-center rounded-full transition-colors',
                          n.isFavorite ? 'text-destructive' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <Heart className={cn('size-4', n.isFavorite && 'fill-current')} />
                      </button>
                      <button
                        onClick={() => togglePin(n)}
                        aria-label={n.isPinned ? 'Unpin note' : 'Pin note'}
                        aria-pressed={n.isPinned}
                        className={cn(
                          'flex size-7 items-center justify-center rounded-full transition-colors',
                          n.isPinned ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <Pin className="size-4" />
                      </button>
                      <span className="relative">
                        <button
                          onClick={() => setMenuId(menuId === n.id ? null : n.id)}
                          aria-label="Note actions"
                          aria-expanded={menuId === n.id}
                          className="flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                        >
                          <MoreVertical className="size-4" />
                        </button>
                        {menuId === n.id && (
                          <span className="absolute right-0 top-full z-30 mt-1 block w-40 rounded-xl border bg-card p-1.5 shadow-lg">
                            <button
                              onClick={() => {
                                setMenuId(null);
                                setOpenId(n.id);
                              }}
                              className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-foreground hover:bg-muted"
                            >
                              Open
                            </button>
                            <button
                              onClick={() => {
                                setMenuId(null);
                                togglePin(n);
                              }}
                              className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-foreground hover:bg-muted"
                            >
                              {n.isPinned ? 'Unpin' : 'Pin to top'}
                            </button>
                            <button
                              onClick={() => {
                                setMenuId(null);
                                toggleFavorite(n);
                              }}
                              className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-foreground hover:bg-muted"
                            >
                              <Heart className="size-3.5" /> {n.isFavorite ? 'Unfavorite' : 'Favorite'}
                            </button>
                            <button
                              onClick={() => copyNote(n)}
                              className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-foreground hover:bg-muted"
                            >
                              <Copy className="size-3.5" /> Copy text
                            </button>
                            <button
                              onClick={() => deleteNote(n)}
                              className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-destructive hover:bg-muted"
                            >
                              <Trash2 className="size-3.5" /> Delete
                            </button>
                          </span>
                        )}
                      </span>
                    </span>
                  </div>
                  <button onClick={() => setOpenId(n.id)} className="block w-full text-left">
                    <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">
                      {n.content}
                    </p>
                    <p className="mt-3 text-[11.5px] text-muted-foreground">
                      {n.courseTitle ? `${n.courseTitle} · ` : ''}
                      {prettyDate(n.updatedAt) ? `Updated ${prettyDate(n.updatedAt)}` : ''}
                      {n.aiSummary ? ' · AI summary' : ''}
                    </p>
                    {n.tags.length > 0 && (
                      <span className="mt-2 flex flex-wrap gap-1.5">
                        {n.tags.map((t) => (
                          <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-semibold text-muted-foreground">
                            {t}
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>
        <aside className="space-y-4">
          {/* Quick actions (§6.16.6.4.1) */}
          <section aria-label="Notes quick actions" className="rounded-xl border bg-card p-4 shadow-sm">
            <h3 className="text-[13px] font-semibold text-foreground">Quick actions</h3>
            <div className="mt-2.5 grid gap-1.5">
              <button onClick={() => setCreating(true)} className="rounded-lg border px-3 py-2 text-left text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                New note
              </button>
              <button onClick={() => setFilter('pinned')} className="rounded-lg border px-3 py-2 text-left text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                Pinned notes
              </button>
              <button onClick={() => setFilter('favorites')} className="rounded-lg border px-3 py-2 text-left text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                Favorite notes
              </button>
              <Link href="/customer/learn/notebook" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                Open the notebook
              </Link>
            </div>
          </section>
          {/* Categories (§6.16.6.4.2): by course, then tags */}
          <section aria-label="Note categories" className="rounded-xl border bg-card p-4 shadow-sm">
            <h3 className="text-[13px] font-semibold text-foreground">Categories</h3>
            <ul className="mt-2.5 space-y-1">
              {courses.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => setCourseFilter(c.id)}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60"
                  >
                    <span className="truncate">{c.title}</span>
                    <span className="text-[11.5px] text-muted-foreground">
                      {notes.filter((n) => n.courseId === c.id).length}
                    </span>
                  </button>
                </li>
              ))}
              {courses.length === 0 && <li className="px-2 py-1 text-[12.5px] text-muted-foreground">No course notes yet.</li>}
            </ul>
            {Array.from(new Set(notes.flatMap((n) => n.tags))).length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {Array.from(new Set(notes.flatMap((n) => n.tags))).slice(0, 10).map((t) => (
                  <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </section>
          {/* Recent activity (§6.16.6.4.3) */}
          <section aria-label="Recent note activity" className="rounded-xl border bg-card p-4 shadow-sm">
            <h3 className="text-[13px] font-semibold text-foreground">Recent activity</h3>
            <ul className="mt-2.5 space-y-1">
              {[...notes]
                .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
                .slice(0, 4)
                .map((n) => (
                  <li key={n.id}>
                    <button onClick={() => setOpenId(n.id)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/60">
                      <span className="truncate text-[12.5px] font-medium text-foreground">{noteHeading(n)}</span>
                      <span className="shrink-0 text-[11.5px] text-muted-foreground">{prettyDate(n.updatedAt)}</span>
                    </button>
                  </li>
                ))}
              {notes.length === 0 && <li className="px-2 py-1 text-[12.5px] text-muted-foreground">No notes yet.</li>}
            </ul>
          </section>
        </aside>
        </div>
      )}
    </LearnSectionShell>
  );
}
