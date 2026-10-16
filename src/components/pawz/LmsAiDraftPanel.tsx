'use client';

// ============================================================================
// LmsAiDraftPanel — AI-assisted lesson drafting for the LMS authoring tool.
//
// Self-contained client panel: the author describes the lesson (topic, an
// optional outline, and the course context), Generate calls
// POST /api/admin/lms/authoring/ai-draft, and the returned draft renders
// here for review — title, summary, body, worked example, quick-check
// questions, objectives, and the author's review notes. "Apply to lesson
// form" hands the draft to the parent via onApply, which fills the lesson
// form fields; SAVING stays the author's separate click in the authoring
// tool — this panel writes nothing itself.
//
// Honest states: no gateway → the endpoint's plain-language error shows in
// the panel and no draft appears. A draft is only ever rendered when the
// endpoint actually returned one — never fabricated client-side.
//
// Mounting: <LmsAiDraftPanel onApply={(draft) => fillForm(draft)} />
// where fillForm maps draft.title → lesson title, draft.summary → lesson
// description, draft.body → lesson content body, draft.workedExample →
// a worked-example content block, draft.checks → quick-check questions,
// draft.objectives → lesson objectives.
// ============================================================================

import { useState } from 'react';

export interface LmsLessonDraft {
  title: string;
  summary: string;
  body: string;
  workedExample: string;
  checks: string[];
  objectives: string[];
  authorNotes: string;
}

interface LmsAiDraftPanelProps {
  onApply: (draft: LmsLessonDraft) => void;
}

const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];

const inputCls =
  'w-full rounded-md border border-border bg-background px-2.5 py-2 text-[13px] text-foreground placeholder:text-muted-foreground';
const labelCls = 'block text-[12.5px] font-medium text-foreground';

export function LmsAiDraftPanel({ onApply }: LmsAiDraftPanelProps) {
  const [topic, setTopic] = useState('');
  const [outline, setOutline] = useState('');
  const [category, setCategory] = useState('');
  const [moduleTitle, setModuleTitle] = useState('');
  const [level, setLevel] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<LmsLessonDraft | null>(null);
  const [applied, setApplied] = useState(false);

  async function generate() {
    if (topic.trim().length < 3) {
      setError('Give the lesson a topic first — a few words is enough to draft from.');
      return;
    }
    setGenerating(true);
    setError(null);
    setApplied(false);
    try {
      const res = await fetch('/api/admin/lms/authoring/ai-draft', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          outline: outline.trim() || undefined,
          category: category.trim() || undefined,
          moduleTitle: moduleTitle.trim() || undefined,
          level: level || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        draft?: LmsLessonDraft;
        error?: string;
      } | null;
      if (!res.ok || !data?.draft) {
        setDraft(null);
        setError(
          data?.error ||
            'The AI drafting service is unavailable right now. Nothing was drafted — try again in a moment.',
        );
        return;
      }
      setDraft(data.draft);
    } catch {
      setDraft(null);
      setError(
        'The AI drafting service could not be reached. Nothing was drafted — check your connection and try again.',
      );
    } finally {
      setGenerating(false);
    }
  }

  return (
    <section aria-label="AI lesson drafting" className="space-y-5">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">Draft a lesson with AI</h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
          Describe the lesson and the AI drafts a starting point — title, lesson text, a worked
          example, and quick-check questions. The draft is yours to review and edit: applying it
          only fills the lesson form, and nothing is saved or published until you save the
          lesson yourself.
        </p>
      </div>

      <div className="space-y-3 rounded-lg border border-border bg-card p-4">
        <div>
          <label htmlFor="ai-draft-topic" className={labelCls}>
            Lesson topic *
          </label>
          <input
            id="ai-draft-topic"
            className={inputCls}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Brushing out a double coat without stressing the dog"
            maxLength={300}
          />
        </div>
        <div>
          <label htmlFor="ai-draft-outline" className={labelCls}>
            Outline <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <textarea
            id="ai-draft-outline"
            className={inputCls}
            value={outline}
            onChange={(e) => setOutline(e.target.value)}
            placeholder="Points the lesson must cover, in the order you want them…"
            rows={4}
            maxLength={3000}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="ai-draft-module" className={labelCls}>
              Module <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <input
              id="ai-draft-module"
              className={inputCls}
              value={moduleTitle}
              onChange={(e) => setModuleTitle(e.target.value)}
              placeholder="Module title"
              maxLength={200}
            />
          </div>
          <div>
            <label htmlFor="ai-draft-category" className={labelCls}>
              Category <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <input
              id="ai-draft-category"
              className={inputCls}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g. Grooming basics"
              maxLength={120}
            />
          </div>
          <div>
            <label htmlFor="ai-draft-level" className={labelCls}>
              Level <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <select
              id="ai-draft-level"
              className={inputCls}
              value={level}
              onChange={(e) => setLevel(e.target.value)}
            >
              <option value="">Any level</option>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-[12.5px] leading-relaxed text-destructive">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={generate}
          disabled={generating}
          className="rounded-md bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"
        >
          {generating ? 'Drafting…' : draft ? 'Generate a new draft' : 'Generate draft'}
        </button>
      </div>

      {draft && (
        <article className="space-y-4 rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              AI draft — not saved
            </span>
            <h3 className="text-[15px] font-semibold text-foreground">{draft.title}</h3>
          </div>

          {draft.summary && (
            <p className="text-[13px] leading-relaxed text-foreground">{draft.summary}</p>
          )}

          {draft.objectives.length > 0 && (
            <div>
              <h4 className="text-[12.5px] font-semibold text-foreground">Learning objectives</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-foreground">
                {draft.objectives.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h4 className="text-[12.5px] font-semibold text-foreground">Lesson text</h4>
            <div className="mt-1 space-y-2 text-[13px] leading-relaxed text-foreground">
              {draft.body.split(/\n\s*\n/).map((para, i) => (
                <p key={i}>{para}</p>
              ))}
            </div>
          </div>

          {draft.workedExample && (
            <div>
              <h4 className="text-[12.5px] font-semibold text-foreground">Worked example</h4>
              <div className="mt-1 space-y-2 text-[13px] leading-relaxed text-foreground">
                {draft.workedExample.split(/\n\s*\n/).map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
              </div>
            </div>
          )}

          {draft.checks.length > 0 && (
            <div>
              <h4 className="text-[12.5px] font-semibold text-foreground">
                Quick-check questions <span className="font-normal text-muted-foreground">(no answers — by design)</span>
              </h4>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-foreground">
                {draft.checks.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ol>
            </div>
          )}

          {draft.authorNotes && (
            <div className="rounded-md bg-muted/60 p-3">
              <h4 className="text-[12.5px] font-semibold text-foreground">Review before publishing</h4>
              <div className="mt-1 space-y-2 text-[12.5px] leading-relaxed text-muted-foreground">
                {draft.authorNotes.split(/\n\s*\n|\n/).filter(Boolean).map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                onApply(draft);
                setApplied(true);
              }}
              className="rounded-md bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground hover:opacity-90"
            >
              Apply to lesson form
            </button>
            {applied && (
              <p className="text-[12.5px] text-muted-foreground">
                Filled into the lesson form — review it there and save when you're ready.
              </p>
            )}
          </div>
        </article>
      )}
    </section>
  );
}
