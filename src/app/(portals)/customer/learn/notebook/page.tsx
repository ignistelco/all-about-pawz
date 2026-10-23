'use client';

// ============================================================================
// Learn Notebook (Customer Portal Tree §6.16.11) — the AI study
// notebook: the real tutor chat (consent-gated, course-grounded,
// history persisted) with suggested prompts and a Powered by AI
// badge, plus the learner's notebooks over lms.notebook_sections /
// lms.notebook_pages — create a notebook (blank, or named from a
// template in lms.notebook_templates), add pages, star pages, and
// browse templates. Writes go through POST
// /api/customer/learn/sections, owner-scoped.
// ============================================================================

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { LayoutTemplate, NotebookPen, Plus, Sparkles, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';
import { AiTutorChatPanel } from '@/components/pawz/LmsTutorChat';
import LearnAiSettings from '@/components/pawz/LearnAiSettings';

interface NotebookSection {
  id: string;
  name: string;
  description: string | null;
  sectionType: string | null;
}

interface NotebookPageRow {
  id: string;
  sectionId: string | null;
  title: string;
  contentFormat: string | null;
  isStarred: boolean;
  updatedAt: string | null;
}

interface NotebookTemplate {
  id: string;
  name: string;
  description: string | null;
  templateType: string | null;
}

interface NotebookPayload {
  notebookSections: NotebookSection[];
  notebookPages: NotebookPageRow[];
  notebookTemplates: NotebookTemplate[];
  sharedTemplates?: NotebookTemplate[];
}

const SUGGESTED_PROMPTS = [
  'Summarize what I should review today',
  'Quiz me on my current course',
  'Explain the hardest idea in my course simply',
  'Turn my recent lesson into flashcards',
];

export default function LearnNotebookPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<NotebookPayload>('notebook');
  const sections = useMemo(() => data?.notebookSections ?? [], [data]);
  const pages = useMemo(() => data?.notebookPages ?? [], [data]);
  const templates = data?.notebookTemplates ?? [];
  const sharedTemplates = data?.sharedTemplates ?? [];
  const [aiSectionId, setAiSectionId] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const blocked = unauthorized || !!pageError || loading;
  const sectionName = new Map(sections.map((s) => [s.id, s.name]));

  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [pageTitles, setPageTitles] = useState<Record<string, string>>({});
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const post = async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/customer/learn/sections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section: 'notebook', ...payload }),
    }).catch(() => null);
    if (!res) return false;
    const d = await res.json().catch(() => null);
    return res.ok && !!d?.ok;
  };

  const createNotebook = async (name: string, templateId?: string) => {
    if (!name.trim() || creating) return;
    setCreating(true);
    setActionError(null);
    const ok = await post({ action: 'create_section', name: name.trim(), ...(templateId ? { templateId } : {}) });
    setCreating(false);
    if (ok) {
      setNewName('');
      reload();
    } else {
      setActionError('That notebook could not be created. Please try again.');
    }
  };

  const draftWithAi = async () => {
    const sectionId = aiSectionId || sections[0]?.id || '';
    if (!sectionId || !aiPrompt.trim() || aiBusy) return;
    setAiBusy(true);
    setAiNote(null);
    setActionError(null);
    const ok = await post({ action: 'ai_draft_page', sectionId, prompt: aiPrompt.trim() });
    setAiBusy(false);
    if (ok) {
      setAiPrompt('');
      setAiNote('Draft saved as a new page in that notebook.');
      reload();
    } else {
      setAiNote('The AI draft could not be created. Please try again.');
    }
  };

  const addPage = async (sectionId: string) => {
    const title = (pageTitles[sectionId] || '').trim();
    if (!title || addingTo) return;
    setAddingTo(sectionId);
    setActionError(null);
    const ok = await post({ action: 'create_page', sectionId, title });
    setAddingTo(null);
    if (ok) {
      setPageTitles((prev) => ({ ...prev, [sectionId]: '' }));
      reload();
    } else {
      setActionError('That page could not be added. Please try again.');
    }
  };

  const toggleStar = async (p: NotebookPageRow) => {
    setActionError(null);
    const ok = await post({ action: 'star_page', pageId: p.id, starred: !p.isStarred });
    if (ok) reload();
    else setActionError('That change could not be saved. Please try again.');
  };

  const pagesBySection = useMemo(() => {
    const map = new Map<string, NotebookPageRow[]>();
    for (const p of pages) {
      const key = p.sectionId ?? 'none';
      const arr = map.get(key) ?? [];
      arr.push(p);
      map.set(key, arr);
    }
    return map;
  }, [pages]);

  return (
    <LearnSectionShell
      active="notebook"
      title="Notebook"
      intro="Your AI study notebook — ask the tutor, keep sections and pages of your own."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {actionError && (
        <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-[12.5px] font-medium text-destructive">
          {actionError}
        </p>
      )}

      {/* AI study assistant (§6.16.11.1) */}
      {!blocked && (
        <section aria-label="AI study assistant" className="mb-8">
          <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
            <Sparkles className="size-3.5" /> Powered by AI
          </p>
          <AiTutorChatPanel prompts={SUGGESTED_PROMPTS} />
        </section>
      )}

      {/* AI settings inside Learn (§6.16.11.1.5) */}
      {!blocked && <LearnAiSettings />}

      {!blocked && (
        <div className="space-y-6">
          {/* New notebook (§6.16.11.2.1 / 2.2) */}
          <section aria-label="New notebook" className="rounded-xl border bg-card p-5 shadow-sm">
            <h2 className="text-[14.5px] font-semibold text-foreground">Start a notebook</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Notebook name — e.g. Grooming basics"
                maxLength={120}
                aria-label="Notebook name"
                className="h-10 min-w-56 flex-1 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
              />
              <Button
                onClick={() => createNotebook(newName)}
                disabled={creating || !newName.trim()}
                className="h-10 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.1em]"
              >
                <Plus className="mr-1.5 size-4" />
                {creating ? 'Creating…' : 'Blank notebook'}
              </Button>
            </div>
            {/* Creation modes (§6.16.11.2.2): blank / template / AI draft */}
            {sections.length > 0 && (
              <div className="mt-4 border-t pt-4">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  <Sparkles className="size-3.5" /> Or draft a page with AI
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <select
                    value={aiSectionId || sections[0]?.id || ''}
                    onChange={(e) => setAiSectionId(e.target.value)}
                    aria-label="Notebook for the AI draft"
                    className="h-10 rounded-lg border bg-background px-2.5 text-[13px] outline-none focus:border-primary"
                  >
                    {sections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {sec.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="What should the page cover? e.g. Nail trimming safety notes"
                    maxLength={500}
                    aria-label="AI draft prompt"
                    className="h-10 min-w-56 flex-1 rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                  />
                  <Button onClick={draftWithAi} disabled={aiBusy || !aiPrompt.trim()} className="h-10 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.1em]">
                    {aiBusy ? 'Drafting…' : 'Draft page'}
                  </Button>
                </div>
                {aiNote && <p className="mt-2 text-[12.5px] font-medium text-muted-foreground">{aiNote}</p>}
              </div>
            )}
            {templates.length > 0 && (
              <div className="mt-4">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                  <LayoutTemplate className="size-3.5" /> Or start from a template
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {templates.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => createNotebook(t.name, t.id)}
                      disabled={creating}
                      title={t.description || t.name}
                      className="rounded-full border px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-primary/60 disabled:opacity-50"
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Shared with me (§6.16.11.2.5) */}
          {sharedTemplates.length > 0 && (
            <section aria-label="Shared with me" className="rounded-xl border bg-card p-5 shadow-sm">
              <h2 className="text-[14.5px] font-semibold text-foreground">Shared with me</h2>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                Templates other authors shared — start a notebook from one and its content comes with it.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {sharedTemplates.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => createNotebook(t.name, t.id)}
                    disabled={creating}
                    title={t.description || t.name}
                    className="rounded-full border px-3 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:border-primary/60 disabled:opacity-50"
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Quick actions + recent activity (§6.16.11.3.1 / 3.2) */}
          {(sections.length > 0 || pages.length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              <section aria-label="Notebook quick actions" className="rounded-xl border bg-card p-4 shadow-sm">
                <h3 className="text-[13px] font-semibold text-foreground">Quick actions</h3>
                <div className="mt-2.5 grid gap-1.5">
                  <Link href="/customer/learn/notes" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                    Open my notes
                  </Link>
                  <Link href="/customer/learn/share" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                    Share a page
                  </Link>
                  <Link href="/customer/learn/files" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                    Attach from files
                  </Link>
                </div>
              </section>
              <section aria-label="Recent notebook activity" className="rounded-xl border bg-card p-4 shadow-sm">
                <h3 className="text-[13px] font-semibold text-foreground">Recent activity</h3>
                <ul className="mt-2.5 space-y-1">
                  {pages.slice(0, 5).map((pg) => (
                    <li key={pg.id} className="flex items-center justify-between gap-2 px-1 py-1 text-[12.5px]">
                      <span className="truncate font-medium text-foreground">
                        {pg.title}
                        <span className="text-muted-foreground"> · {sectionName.get(pg.sectionId ?? '') || 'Notebook'}</span>
                      </span>
                      <span className="shrink-0 text-[11.5px] text-muted-foreground">{prettyDate(pg.updatedAt) ?? ''}</span>
                    </li>
                  ))}
                  {pages.length === 0 && <li className="px-1 py-1 text-[12.5px] text-muted-foreground">No pages yet.</li>}
                </ul>
              </section>
            </div>
          )}

          {/* My notebooks (§6.16.11.2.3) */}
          {sections.length === 0 && pages.length === 0 ? (
            <LearnEmptyState icon={NotebookPen} title="Your notebook is empty">
              You haven&apos;t started a notebook yet. Create one above —
              sections and pages you add will live here.
            </LearnEmptyState>
          ) : (
            <div className="space-y-6">
              {sections.map((s) => (
                <section key={s.id} aria-label={s.name} className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-[15px] font-semibold text-foreground">{s.name}</h2>
                    {s.description && (
                      <p className="text-[12px] text-muted-foreground">{s.description}</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    {(pagesBySection.get(s.id) ?? []).map((p) => (
                      <article
                        key={p.id}
                        className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[13.5px] font-semibold text-foreground">{p.title}</span>
                          <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                            {prettyDate(p.updatedAt) ? `Updated ${prettyDate(p.updatedAt)}` : ''}
                          </span>
                        </span>
                        <button
                          onClick={() => toggleStar(p)}
                          aria-pressed={p.isStarred}
                          aria-label={p.isStarred ? 'Unstar page' : 'Star page'}
                          className={cn(
                            'flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors',
                            p.isStarred ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <Star className="size-3.5" />
                          {p.isStarred ? 'Starred' : 'Star'}
                        </button>
                      </article>
                    ))}
                    {(pagesBySection.get(s.id) ?? []).length === 0 && (
                      <p className="text-[12.5px] text-muted-foreground">No pages yet — add the first one:</p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={pageTitles[s.id] || ''}
                      onChange={(e) => setPageTitles((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      placeholder="New page title…"
                      maxLength={200}
                      aria-label={`New page in ${s.name}`}
                      className="h-9 min-w-48 flex-1 rounded-lg border bg-background px-3 text-[13px] outline-none focus:border-primary"
                      onKeyDown={(e) => e.key === 'Enter' && addPage(s.id)}
                    />
                    <Button
                      variant="outline"
                      onClick={() => addPage(s.id)}
                      disabled={addingTo === s.id || !(pageTitles[s.id] || '').trim()}
                      className="h-9 rounded-lg px-3 text-[12px] font-semibold"
                    >
                      <Plus className="mr-1 size-3.5" />
                      {addingTo === s.id ? 'Adding…' : 'Add page'}
                    </Button>
                  </div>
                </section>
              ))}
              {(pagesBySection.get('none') ?? []).length > 0 && (
                <section aria-label="Pages without a notebook" className="space-y-2">
                  <h2 className="text-[15px] font-semibold text-foreground">Other pages</h2>
                  {(pagesBySection.get('none') ?? []).map((p) => (
                    <article key={p.id} className="flex items-baseline justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-semibold text-foreground">{p.title}</span>
                        <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                          {p.sectionId && sectionName.get(p.sectionId) ? `${sectionName.get(p.sectionId)} · ` : ''}
                          {prettyDate(p.updatedAt) ? `Updated ${prettyDate(p.updatedAt)}` : ''}
                        </span>
                      </span>
                      {p.isStarred && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary">
                          <Star className="size-3.5" /> Starred
                        </span>
                      )}
                    </article>
                  ))}
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
