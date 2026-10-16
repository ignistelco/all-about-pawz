'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Row,
  SaveState,
  IDLE,
  SaveStateNote,
  PublishedBadge,
  MoveButtons,
  FieldLabel,
  inputCls,
  btnCls,
  btnGhostCls,
  btnSmallCls,
  s,
  str,
  slugify,
  fetchList,
  fetchRow,
  postRow,
  patchRow,
  deleteRow,
  bySortOrder,
  moveInOrder,
  nextSortOrder,
} from './LmsAuthoringShared';
import { LmsAiDraftPanel, type LmsLessonDraft } from './LmsAiDraftPanel';

// ============================================================================
// LMS Authoring Tool — course structure + lesson editor (the lower half of
// /admin/lms-authoring, mounted by LmsAuthoringSurfaces).
//
// ORDERING: modules and lessons render in sort_order (then title — the
// same order the learner reads use) and Move Up / Move Down PERSIST the
// new order through moveInOrder (renumber in steps of 10 via the [id]
// PATCH routes). There are no raw sort_order number inputs anywhere.
//
// LESSON FIELDS = WHAT THE READERS CONSUME (lib/lms/learning-loop
// getLessonDetail + the customer lesson viewer):
//   lessons.title / description / lesson_type / content_body /
//   estimated_minutes / is_required / is_published,
//   content_blocks (block_type, title, body, content, sort_order),
//   quizzes on the lesson + their questions (question_bank via
//   quiz_questions).
// The lesson body is lessons.content_body (rendered first by the viewer)
// plus text content blocks. A WORKED EXAMPLE has no dedicated column in
// the reader contract — the viewer renders content blocks in order under
// their titles — so it is authored as a block_type 'see_it' block titled
// "Worked example", and this editor says exactly that where it happens.
// ============================================================================

const MODULES_API = '/api/admin/lms/modules';
const LESSONS_API = '/api/admin/lms/lessons';
const BLOCKS_API = '/api/admin/lms/content_blocks';
const QUIZZES_API = '/api/admin/lms/quizzes';
const QBANK_API = '/api/admin/lms/question_bank';
const QQUESTIONS_API = '/api/admin/lms/quiz_questions';

const LESSON_TYPES = [
  'text',
  'video',
  'video_pdf_mashup',
  'article',
  'quiz',
  'assignment',
  'practice_test',
  'coding_exercise',
  'roleplay',
  'lab',
  'discussion',
] as const;

// ============================================================================
// COURSE STRUCTURE — modules (ordered) → lessons (ordered)
// ============================================================================

export function CourseStructureEditor({
  course,
  modules,
  modulesLive,
  lessons,
  lessonsLive,
  onChanged,
}: {
  course: Row;
  modules: Row[];
  modulesLive: boolean;
  lessons: Row[];
  lessonsLive: boolean;
  onChanged: () => void;
}) {
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [moduleState, setModuleState] = useState<SaveState>(IDLE);
  const [lessonState, setLessonState] = useState<SaveState>(IDLE);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lessonDraft, setLessonDraft] = useState<Row | 'new' | null>(null);

  const sortedModules = useMemo(() => [...modules].sort(bySortOrder), [modules]);
  const selectedModule = useMemo(
    () => sortedModules.find((m) => String(m.id) === selectedModuleId) ?? null,
    [sortedModules, selectedModuleId],
  );
  const moduleLessons = useMemo(
    () =>
      selectedModule
        ? lessons.filter((l) => String(l.module_id) === String(selectedModule.id)).sort(bySortOrder)
        : [],
    [lessons, selectedModule],
  );

  const moveModule = async (index: number, dir: -1 | 1) => {
    setBusyKey(`module-${index}`);
    setModuleState(IDLE);
    try {
      await moveInOrder(MODULES_API, sortedModules, index, dir);
    } catch (e) {
      setModuleState({ kind: 'error', message: (e as Error).message });
    } finally {
      setBusyKey(null);
      onChanged();
    }
  };

  const moveLesson = async (index: number, dir: -1 | 1) => {
    setBusyKey(`lesson-${index}`);
    setLessonState(IDLE);
    try {
      await moveInOrder(LESSONS_API, moduleLessons, index, dir);
    } catch (e) {
      setLessonState({ kind: 'error', message: (e as Error).message });
    } finally {
      setBusyKey(null);
      onChanged();
    }
  };

  const addModule = async () => {
    if (!newModuleTitle.trim()) {
      setModuleState({ kind: 'error', message: 'Give the module a title.' });
      return;
    }
    setModuleState({ kind: 'saving' });
    try {
      const row = await postRow(MODULES_API, {
        course_id: String(course.id),
        title: newModuleTitle.trim(),
        slug: slugify(newModuleTitle) || 'module',
        sort_order: nextSortOrder(sortedModules),
      });
      setModuleState({ kind: 'done', message: `Module “${str(row.title)}” added at the end — move it into place with the Move controls.` });
      setNewModuleTitle('');
      setSelectedModuleId(String(row.id));
      setLessonDraft(null);
      onChanged();
    } catch (e) {
      setModuleState({ kind: 'error', message: (e as Error).message });
    }
  };

  return (
    <div className="space-y-6">
      {/* ---------------------------------------------------------- modules */}
      <div className="rounded-xl border bg-card p-5 shadow-sm">
        <h3 className="text-[15px] font-semibold text-foreground">Modules — in the order learners meet them</h3>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">
          Move Up / Move Down rewrites the modules&apos; order on the server (saved in
          steps of 10); the learner catalog reads exactly this order.
        </p>

        {!modulesLive && (
          <p className="mt-3 rounded-md bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-700 dark:text-amber-400">
            Modules couldn&apos;t be read — the database didn&apos;t answer. Nothing is shown rather than a guessed order.
          </p>
        )}
        {modulesLive && sortedModules.length === 0 && (
          <p className="mt-3 text-[13px] text-muted-foreground">No modules in this course yet — add the first one below.</p>
        )}

        <div className="mt-3 space-y-1.5">
          {sortedModules.map((m, i) => (
            <div
              key={String(m.id)}
              className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
                selectedModuleId === String(m.id) ? 'border-primary/50 bg-primary/5' : 'border-border/70'
              }`}
            >
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  setSelectedModuleId(String(m.id));
                  setLessonDraft(null);
                }}
              >
                <span className="block truncate text-[13.5px] font-semibold text-foreground">
                  <span className="mr-2 text-muted-foreground">{i + 1}.</span>
                  {s(m.title)}
                </span>
                <span className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <PublishedBadge published={!!m.is_published} />
                  {lessonsLive
                    ? `${lessons.filter((l) => String(l.module_id) === String(m.id)).length} lessons`
                    : 'lessons unread'}
                </span>
              </button>
              <MoveButtons
                onUp={() => void moveModule(i, -1)}
                onDown={() => void moveModule(i, 1)}
                upDisabled={i === 0}
                downDisabled={i === sortedModules.length - 1}
                busy={busyKey !== null}
              />
            </div>
          ))}
        </div>
        <SaveStateNote state={moduleState} />

        <form
          className="mt-4 flex flex-wrap items-end gap-2 border-t border-border/70 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void addModule();
          }}
        >
          <label className="block min-w-52 flex-1">
            <FieldLabel>New module title</FieldLabel>
            <input className={inputCls} value={newModuleTitle} onChange={(e) => setNewModuleTitle(e.target.value)} placeholder="Week 1 — Reading your dog" />
          </label>
          <button type="submit" className={btnGhostCls} disabled={!modulesLive || moduleState.kind === 'saving'}>
            + Add module
          </button>
        </form>
      </div>

      {/* ---------------------------------------------------------- lessons */}
      {selectedModule && (
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-semibold text-foreground">Lessons in “{s(selectedModule.title)}”</h3>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                Same rule as modules: the Move controls save the order learners step through (prev/next follows it too).
              </p>
            </div>
            <button
              type="button"
              className={btnGhostCls}
              onClick={() => setLessonDraft('new')}
            >
              + New lesson
            </button>
          </div>

          {!lessonsLive && (
            <p className="mt-3 rounded-md bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-700 dark:text-amber-400">
              Lessons couldn&apos;t be read — the database didn&apos;t answer.
            </p>
          )}
          {lessonsLive && moduleLessons.length === 0 && (
            <p className="mt-3 text-[13px] text-muted-foreground">No lessons in this module yet — write the first one.</p>
          )}

          <div className="mt-3 space-y-1.5">
            {moduleLessons.map((l, i) => (
              <div
                key={String(l.id)}
                className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
                  lessonDraft && lessonDraft !== 'new' && String(lessonDraft.id) === String(l.id)
                    ? 'border-primary/50 bg-primary/5'
                    : 'border-border/70'
                }`}
              >
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setLessonDraft(l)}>
                  <span className="block truncate text-[13.5px] font-semibold text-foreground">
                    <span className="mr-2 text-muted-foreground">{i + 1}.</span>
                    {s(l.title)}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                    <PublishedBadge published={!!l.is_published} />
                    {str(l.lesson_type).replace(/_/g, ' ')}
                    {l.estimated_minutes != null ? ` · ${s(l.estimated_minutes)} min` : ''}
                  </span>
                </button>
                <MoveButtons
                  onUp={() => void moveLesson(i, -1)}
                  onDown={() => void moveLesson(i, 1)}
                  upDisabled={i === 0}
                  downDisabled={i === moduleLessons.length - 1}
                  busy={busyKey !== null}
                />
              </div>
            ))}
          </div>
          <SaveStateNote state={lessonState} />

          {lessonDraft && selectedModule && (
            <LessonEditorPanel
              key={lessonDraft === 'new' ? 'new-lesson' : String(lessonDraft.id)}
              course={course}
              module={selectedModule}
              lesson={lessonDraft === 'new' ? null : lessonDraft}
              onSaved={(row) => {
                setLessonDraft(row);
                onChanged();
              }}
              onClose={() => setLessonDraft(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// LESSON EDITOR
// ============================================================================

function LessonEditorPanel({
  course,
  module,
  lesson,
  onSaved,
  onClose,
}: {
  course: Row;
  module: Row;
  lesson: Row | null;
  onSaved: (row: Row) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(str(lesson?.title));
  const [description, setDescription] = useState(str(lesson?.description));
  const [lessonType, setLessonType] = useState(str(lesson?.lesson_type) || 'text');
  const [minutes, setMinutes] = useState(lesson?.estimated_minutes == null ? '' : String(lesson.estimated_minutes));
  const [isRequired, setIsRequired] = useState(lesson ? !!lesson.is_required : true);
  const [contentBody, setContentBody] = useState(str(lesson?.content_body));
  const [state, setState] = useState<SaveState>(IDLE);
  const [aiState, setAiState] = useState<SaveState>(IDLE);
  // Bumped after an AI draft attaches blocks/checks so the editors below
  // remount and show what was written.
  const [editorTick, setEditorTick] = useState(0);

  // AI draft → this form. Title/description/body only FILL the form (they
  // stay unsaved until the author clicks "Save lesson"). The worked example
  // and quick checks attach to a SAVED lesson through the same write paths
  // BlocksEditor / QuickChecksEditor use (see_it block; draft quiz +
  // question_bank + quiz_questions, short_answer with no answer key — the
  // draft's checks are prompts, graded by hand). Objectives have no lesson
  // field anywhere in the readers, so they stay visible in the draft panel
  // for the author instead of being written somewhere nothing reads.
  const applyDraft = async (draft: LmsLessonDraft) => {
    if (draft.title.trim()) setTitle(draft.title.trim());
    if (draft.summary.trim()) setDescription(draft.summary.trim());
    if (draft.body.trim()) setContentBody(draft.body.trim());
    if (!lesson) {
      setAiState({
        kind: 'done',
        message:
          'Draft filled into the form above — nothing saved yet. Save the lesson, then Apply the draft again to attach its worked example and quick checks to the saved lesson.',
      });
      return;
    }
    const attached: string[] = [];
    const failed: string[] = [];
    setAiState({ kind: 'saving' });
    if (draft.workedExample.trim()) {
      try {
        const blocksRes = await fetchList(
          `${BLOCKS_API}?lesson_id=${String(lesson.id)}&limit=200&order=sort_order.asc`,
        );
        const blocks = [...blocksRes.rows].sort(bySortOrder);
        const existing = blocks.find((b) => str(b.block_type) === 'see_it');
        if (existing) {
          await patchRow(BLOCKS_API, String(existing.id), { body: draft.workedExample.trim() });
          attached.push('worked example written onto the lesson’s see_it block');
        } else {
          await postRow(BLOCKS_API, {
            lesson_id: String(lesson.id),
            block_type: 'see_it',
            title: 'Worked example',
            body: draft.workedExample.trim(),
            sort_order: nextSortOrder(blocks),
          });
          attached.push('worked example added as a see_it block');
        }
      } catch {
        failed.push('worked example');
      }
    }
    if (draft.checks.length) {
      try {
        const quiz = await postRow(QUIZZES_API, {
          course_id: String(course.id),
          lesson_id: String(lesson.id),
          title: `${(draft.title || str(lesson.title)).trim() || 'Lesson'} — quick check`,
          quiz_type: 'quiz',
          passing_score: 70,
        });
        let order = 0;
        let written = 0;
        for (const check of draft.checks) {
          const text = check.trim();
          if (!text) continue;
          order += 10;
          const bank = await postRow(QBANK_API, {
            question_type: 'short_answer',
            question_text: text,
            answer_options: [],
            explanation: null,
            points_possible: 1,
            correct_answer: {},
            course_id: String(course.id),
          });
          await postRow(QQUESTIONS_API, {
            quiz_id: String(quiz.id),
            question_id: String(bank.id),
            sort_order: order,
            points_possible: 1,
          });
          written += 1;
        }
        attached.push(
          `${written} quick-check question(s) added to a new DRAFT check — publish the check from Quick checks below when ready`,
        );
      } catch {
        failed.push('quick checks');
      }
    }
    if (attached.length) setEditorTick((t) => t + 1);
    if (failed.length) {
      setAiState({
        kind: 'error',
        message: `Draft filled into the form. Couldn't attach: ${failed.join(', ')} — add them in the editors below.${
          attached.length ? ` Attached: ${attached.join('; ')}.` : ''
        }`,
      });
    } else {
      setAiState({
        kind: 'done',
        message: `Draft applied. Title/description/body are in the form — click "Save lesson" to keep them.${
          attached.length ? ` Attached to the saved lesson: ${attached.join('; ')}.` : ''
        }`,
      });
    }
  };

  const save = async () => {
    if (!title.trim()) {
      setState({ kind: 'error', message: 'A lesson needs a title.' });
      return;
    }
    setState({ kind: 'saving' });
    const body: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim() || null,
      lesson_type: lessonType,
      estimated_minutes: minutes.trim() && Number.isFinite(Number(minutes)) ? Number(minutes) : null,
      is_required: isRequired,
      content_body: contentBody.trim() ? contentBody : null,
    };
    try {
      let createSortOrder: number | undefined;
      if (!lesson) {
        // A brand-new lesson lands at the END of its module, in the same
        // steps-of-10 order the Move controls maintain.
        const siblings = await fetchList(
          `${LESSONS_API}?module_id=${String(module.id)}&limit=500`,
        );
        createSortOrder = nextSortOrder(siblings.rows);
      }
      const row = lesson
        ? await patchRow(LESSONS_API, String(lesson.id), body)
        : await postRow(LESSONS_API, {
            ...body,
            module_id: String(module.id),
            course_id: String(course.id),
            slug: slugify(title) || 'lesson',
            sort_order: createSortOrder,
          });
      setState({ kind: 'done', message: lesson ? 'Lesson saved.' : `Lesson “${str(row.title)}” created at the end of the module.` });
      onSaved(row);
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };

  return (
    <div className="mt-5 space-y-5 border-t border-border pt-4">
      <div className="flex items-start justify-between gap-3">
        <h4 className="text-[14px] font-semibold text-foreground">
          {lesson ? `Lesson editor — “${s(lesson.title)}”` : 'New lesson'}
        </h4>
        <button type="button" className={btnSmallCls} onClick={onClose}>
          Close editor
        </button>
      </div>

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <FieldLabel>Lesson title *</FieldLabel>
            <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Loose-leash basics" />
          </label>
          <label className="block">
            <FieldLabel>Type</FieldLabel>
            <select className={inputCls} value={lessonType} onChange={(e) => setLessonType(e.target.value)}>
              {LESSON_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <FieldLabel>Estimated minutes</FieldLabel>
            <input className={inputCls} value={minutes} onChange={(e) => setMinutes(e.target.value)} inputMode="numeric" placeholder="10" />
          </label>
          <label className="flex items-end gap-2 pb-2">
            <input type="checkbox" checked={isRequired} onChange={(e) => setIsRequired(e.target.checked)} />
            <span className="text-[13px] text-foreground">Required lesson</span>
          </label>
        </div>
        <label className="block">
          <FieldLabel>Short description (shown in the lesson header)</FieldLabel>
          <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this lesson covers, in one line." />
        </label>
        <label className="block">
          <FieldLabel>Lesson body — the main reading material (blank lines split paragraphs; the viewer renders this first, then the blocks below)</FieldLabel>
          <textarea className={inputCls} rows={8} value={contentBody} onChange={(e) => setContentBody(e.target.value)} placeholder="Write the lesson material here. Real content only — drafts stay invisible to learners until the course is published." />
        </label>
        <SaveStateNote state={state} />
        <button type="submit" className={btnCls} disabled={state.kind === 'saving'}>
          {state.kind === 'saving' ? 'Saving…' : lesson ? 'Save lesson' : 'Create lesson'}
        </button>
      </form>

      {lesson ? (
        <>
          <BlocksEditor key={`blocks-${editorTick}`} lesson={lesson} />
          <QuickChecksEditor key={`checks-${editorTick}`} course={course} lesson={lesson} />
        </>
      ) : (
        <p className="text-[12.5px] text-muted-foreground">
          Save the lesson first — its content blocks, worked example and quick checks attach to the saved lesson.
        </p>
      )}

      {/* ==================================================================
          AI DRAFT PANEL (mounted by the coordinator)
          LmsAiDraftPanel generates a draft through the platform AI gateway
          (POST /api/admin/lms/authoring/ai-draft, invocations recorded
          under feature "lms_lesson_draft"). Applying a draft fills this
          form and, on a saved lesson, attaches the worked example and
          quick checks through the same writers the editors above use —
          nothing is published by applying, and the lesson's own fields
          still save only on the author's "Save lesson" click.
          ================================================================== */}
      <section
        id="lms-ai-draft-panel-mount"
        data-ai-draft-mount="lesson-editor"
        aria-label="AI lesson drafting"
        className="rounded-lg border border-dashed border-border p-4"
      >
        <LmsAiDraftPanel onApply={(draft) => void applyDraft(draft)} />
        <SaveStateNote state={aiState} />
      </section>
    </div>
  );
}

// ============================================================================
// CONTENT BLOCKS — body text blocks + the worked example
// ============================================================================

function BlockBodyEditor({
  block,
  heading,
  onChanged,
}: {
  block: Row;
  heading: string;
  onChanged: () => void;
}) {
  const [title, setTitle] = useState(str(block.title));
  const [body, setBody] = useState(str(block.body));
  const [state, setState] = useState<SaveState>(IDLE);

  const save = async () => {
    setState({ kind: 'saving' });
    try {
      await patchRow(BLOCKS_API, String(block.id), {
        title: title.trim() || null,
        body: body.trim() ? body : null,
      });
      setState({ kind: 'done', message: 'Block saved.' });
      onChanged();
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };

  return (
    <div className="rounded-lg border border-border/70 p-3">
      <p className="text-[12px] font-bold uppercase tracking-wider text-muted-foreground">{heading}</p>
      <div className="mt-2 space-y-2">
        <label className="block">
          <FieldLabel>Block heading (the viewer titles the section with it)</FieldLabel>
          <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="block">
          <FieldLabel>Text</FieldLabel>
          <textarea className={inputCls} rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write the material — blank lines split paragraphs." />
        </label>
        <SaveStateNote state={state} />
        <button type="button" className={btnSmallCls} disabled={state.kind === 'saving'} onClick={() => void save()}>
          {state.kind === 'saving' ? 'Saving…' : 'Save block'}
        </button>
      </div>
    </div>
  );
}

function BlocksEditor({ lesson }: { lesson: Row }) {
  const [res, setRes] = useState<{ live: boolean; rows: Row[] } | null>(null);
  const [tick, setTick] = useState(0);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [state, setState] = useState<SaveState>(IDLE);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const r = await fetchList(`${BLOCKS_API}?lesson_id=${String(lesson.id)}&limit=200&order=sort_order.asc`);
      if (!cancelled) setRes(r);
    })();
    return () => {
      cancelled = true;
    };
  }, [lesson.id, tick]);

  const blocks = useMemo(() => [...(res?.rows ?? [])].sort(bySortOrder), [res]);
  const workedExample = blocks.find((b) => str(b.block_type) === 'see_it') ?? null;
  const textBlocks = blocks.filter((b) => str(b.block_type) === 'text');
  const otherBlocks = blocks.filter((b) => !['text', 'see_it'].includes(str(b.block_type)));

  const addBlock = async (blockType: 'text' | 'see_it') => {
    if (blockType === 'text' && !newBody.trim() && !newTitle.trim()) {
      setState({ kind: 'error', message: 'Write the block text (or at least a heading) first.' });
      return;
    }
    setState({ kind: 'saving' });
    try {
      await postRow(BLOCKS_API, {
        lesson_id: String(lesson.id),
        block_type: blockType,
        title: blockType === 'see_it' ? 'Worked example' : newTitle.trim() || null,
        body: blockType === 'see_it' ? null : newBody.trim() || null,
        sort_order: nextSortOrder(blocks),
      });
      setState({
        kind: 'done',
        message: blockType === 'see_it' ? 'Worked example block added — write its text in its editor above.' : 'Text block added at the end of the lesson.',
      });
      setNewTitle('');
      setNewBody('');
      reload();
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h5 className="text-[13.5px] font-semibold text-foreground">Lesson blocks</h5>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
          After the lesson body, the viewer renders these blocks in order under their
          headings. A <strong>worked example</strong> is a block of type{' '}
          <span className="font-mono text-[11.5px]">see_it</span> titled “Worked example” —
          that is the exact shape the learner viewer renders; there is no separate
          worked-example field.
        </p>
      </div>

      {res && !res.live && (
        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-700 dark:text-amber-400">
          Blocks couldn&apos;t be read — the database didn&apos;t answer.
        </p>
      )}

      {workedExample ? (
        <BlockBodyEditor
          key={String(workedExample.id)}
          block={workedExample}
          heading="Worked example (see_it block)"
          onChanged={reload}
        />
      ) : (
        res?.live && (
          <button type="button" className={btnGhostCls} disabled={state.kind === 'saving'} onClick={() => void addBlock('see_it')}>
            + Add worked example
          </button>
        )
      )}

      {textBlocks.map((b) => (
        <BlockBodyEditor key={String(b.id)} block={b} heading="Text block" onChanged={reload} />
      ))}

      {otherBlocks.length > 0 && (
        <div className="rounded-lg border border-border/70 p-3">
          <p className="text-[12px] font-bold uppercase tracking-wider text-muted-foreground">Other blocks on this lesson</p>
          <ul className="mt-1.5 space-y-1 text-[12.5px] text-muted-foreground">
            {otherBlocks.map((b) => (
              <li key={String(b.id)}>
                {str(b.block_type).replace(/_/g, ' ')} — {str(b.title) || 'untitled'} (managed in the Curriculum bench: video, resources, media)
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        className="space-y-2 rounded-lg border border-dashed border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void addBlock('text');
        }}
      >
        <p className="text-[12.5px] font-semibold text-foreground">Add a text block</p>
        <label className="block">
          <FieldLabel>Heading (optional)</FieldLabel>
          <input className={inputCls} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Reading the body language" />
        </label>
        <label className="block">
          <FieldLabel>Text</FieldLabel>
          <textarea className={inputCls} rows={4} value={newBody} onChange={(e) => setNewBody(e.target.value)} placeholder="The block's material." />
        </label>
        <SaveStateNote state={state} />
        <button type="submit" className={btnGhostCls} disabled={state.kind === 'saving' || !res?.live}>
          + Add text block
        </button>
      </form>
    </div>
  );
}

// ============================================================================
// QUICK CHECKS — quizzes on the lesson + their questions
// ============================================================================

const QUESTION_TYPES = [
  'multiple_choice',
  'multiple_select',
  'true_false',
  'fill_blank',
  'short_answer',
  'essay',
] as const;

interface BankOption {
  id: string;
  text: string;
}

function questionOptions(q: Row): BankOption[] {
  const raw = q.answer_options;
  if (!Array.isArray(raw)) return [];
  return raw.map((o: any, i: number) =>
    typeof o === 'string'
      ? { id: o, text: o }
      : { id: str(o?.id) || `opt-${i + 1}`, text: str(o?.text) },
  );
}

function correctIds(q: Row): string[] {
  const ca = q.correct_answer;
  if (typeof ca === 'string') return ca ? [ca] : [];
  if (Array.isArray(ca)) return ca.map((x: any) => (typeof x === 'string' ? x : str(x?.id))).filter(Boolean);
  if (ca && typeof ca === 'object') return ca.id ? [String(ca.id)] : ca.text ? [String(ca.text)] : [];
  return [];
}

function QuestionForm({
  quiz,
  course,
  editing,
  onDone,
}: {
  quiz: Row;
  course: Row;
  /** question_bank row being edited, or null for a new question. */
  editing: Row | null;
  onDone: () => void;
}) {
  const [qType, setQType] = useState<string>(str(editing?.question_type) || 'multiple_choice');
  const [qText, setQText] = useState(str(editing?.question_text));
  const [options, setOptions] = useState<string[]>(() => {
    if (editing) {
      const opts = questionOptions(editing);
      if (opts.length) return opts.map((o) => o.text);
    }
    return ['', ''];
  });
  const [correctSingle, setCorrectSingle] = useState<number>(() => {
    if (!editing) return 0;
    const opts = questionOptions(editing);
    const idx = opts.findIndex((o) => correctIds(editing).includes(o.id));
    return idx >= 0 ? idx : 0;
  });
  const [correctMulti, setCorrectMulti] = useState<number[]>(() => {
    if (!editing) return [];
    const ids = correctIds(editing);
    return questionOptions(editing)
      .map((o, i) => (ids.includes(o.id) ? i : -1))
      .filter((i) => i >= 0);
  });
  const [correctText, setCorrectText] = useState<string>(() => {
    if (!editing) return '';
    const ca = editing.correct_answer;
    return typeof ca === 'string' ? ca : ca && typeof ca === 'object' && typeof ca.text === 'string' ? ca.text : '';
  });
  const [explanation, setExplanation] = useState(str(editing?.explanation));
  const [points, setPoints] = useState(editing?.points_possible == null ? '1' : String(editing.points_possible));
  const [state, setState] = useState<SaveState>(IDLE);

  const usesOptions = qType === 'multiple_choice' || qType === 'multiple_select' || qType === 'true_false';
  const effectiveOptions = qType === 'true_false' ? ['True', 'False'] : options;

  const save = async () => {
    if (!qText.trim()) {
      setState({ kind: 'error', message: 'Write the question.' });
      return;
    }
    const letter = (i: number) => String.fromCharCode(97 + i);
    let answerOptions: BankOption[] = [];
    let correctAnswer: unknown = undefined;
    if (qType === 'multiple_choice' || qType === 'multiple_select') {
      const texts = effectiveOptions.map((t) => t.trim());
      if (texts.some((t) => !t) || texts.length < 2) {
        setState({ kind: 'error', message: 'Give at least two options, none blank.' });
        return;
      }
      answerOptions = texts.map((text, i) => ({ id: letter(i), text }));
      correctAnswer =
        qType === 'multiple_choice'
          ? letter(correctSingle)
          : correctMulti.length
            ? correctMulti.slice().sort((a, b) => a - b).map(letter)
            : undefined;
      if (correctAnswer === undefined) {
        setState({ kind: 'error', message: 'Mark at least one correct option.' });
        return;
      }
    } else if (qType === 'true_false') {
      answerOptions = [
        { id: 'true', text: 'True' },
        { id: 'false', text: 'False' },
      ];
      correctAnswer = correctSingle === 0 ? 'true' : 'false';
    } else if (qType === 'fill_blank') {
      if (!correctText.trim()) {
        setState({ kind: 'error', message: 'Fill-in-the-blank needs the accepted answer.' });
        return;
      }
      correctAnswer = correctText.trim();
    }
    // short_answer / essay: no correct_answer — the learner reads grade
    // text answers by hand (learning-loop convention); nothing is faked.

    setState({ kind: 'saving' });
    const bankBody: Record<string, unknown> = {
      question_type: qType,
      question_text: qText.trim(),
      answer_options: answerOptions,
      explanation: explanation.trim() || null,
      points_possible: points.trim() && Number.isFinite(Number(points)) ? Number(points) : 1,
      // Always written explicitly: switching a question's type must not
      // leave a stale correct answer behind ({} = none, the schema
      // default — text-answer types grade by hand).
      correct_answer: correctAnswer !== undefined ? correctAnswer : {},
    };
    try {
      if (editing) {
        await patchRow(QBANK_API, String(editing.id), bankBody);
      } else {
        const bank = await postRow(QBANK_API, { ...bankBody, course_id: String(course.id) });
        const links = await fetchList(`${QQUESTIONS_API}?quiz_id=${String(quiz.id)}&limit=200`);
        await postRow(QQUESTIONS_API, {
          quiz_id: String(quiz.id),
          question_id: String(bank.id),
          sort_order: nextSortOrder(links.rows),
          points_possible: bankBody.points_possible,
        });
      }
      onDone();
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-border/70 p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block">
          <FieldLabel>Question type</FieldLabel>
          <select className={inputCls} value={qType} onChange={(e) => setQType(e.target.value)}>
            {QUESTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <FieldLabel>Points</FieldLabel>
          <input className={inputCls} value={points} onChange={(e) => setPoints(e.target.value)} inputMode="decimal" />
        </label>
      </div>
      <label className="block">
        <FieldLabel>Question *</FieldLabel>
        <textarea className={inputCls} rows={2} value={qText} onChange={(e) => setQText(e.target.value)} placeholder="Ask the check question." />
      </label>

      {usesOptions && (
        <div className="space-y-1.5">
          <FieldLabel>{qType === 'multiple_select' ? 'Options — tick every correct one' : 'Options — pick the correct one'}</FieldLabel>
          {effectiveOptions.map((opt, i) => (
            <div key={i} className="flex items-center gap-2">
              {qType === 'multiple_select' ? (
                <input
                  type="checkbox"
                  aria-label={`Option ${i + 1} is correct`}
                  checked={correctMulti.includes(i)}
                  onChange={(e) =>
                    setCorrectMulti((prev) => (e.target.checked ? [...prev, i] : prev.filter((x) => x !== i)))
                  }
                />
              ) : (
                <input
                  type="radio"
                  name={`correct-${String(quiz.id)}-${editing ? String(editing.id) : 'new'}`}
                  aria-label={`Option ${i + 1} is correct`}
                  checked={correctSingle === i}
                  onChange={() => setCorrectSingle(i)}
                />
              )}
              {qType === 'true_false' ? (
                <span className="text-[13px] text-foreground">{opt}</span>
              ) : (
                <>
                  <input
                    className={inputCls}
                    value={opt}
                    onChange={(e) => setOptions((prev) => prev.map((o, j) => (j === i ? e.target.value : o)))}
                    placeholder={`Option ${i + 1}`}
                  />
                  {options.length > 2 && (
                    <button
                      type="button"
                      className={btnSmallCls}
                      onClick={() => setOptions((prev) => prev.filter((_, j) => j !== i))}
                    >
                      Remove
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
          {qType !== 'true_false' && options.length < 6 && (
            <button type="button" className={btnSmallCls} onClick={() => setOptions((prev) => [...prev, ''])}>
              + Add option
            </button>
          )}
        </div>
      )}

      {qType === 'fill_blank' && (
        <label className="block">
          <FieldLabel>Accepted answer (auto-graded, exact text)</FieldLabel>
          <input className={inputCls} value={correctText} onChange={(e) => setCorrectText(e.target.value)} />
        </label>
      )}
      {(qType === 'short_answer' || qType === 'essay') && (
        <p className="text-[12px] text-muted-foreground">
          Text answers aren&apos;t auto-graded — they&apos;re stored for a human to grade, exactly as the learner side handles them.
        </p>
      )}

      <label className="block">
        <FieldLabel>Explanation (shown to the learner after answering, when the check allows it)</FieldLabel>
        <input className={inputCls} value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Why the correct answer is correct." />
      </label>
      <SaveStateNote state={state} />
      <div className="flex gap-2">
        <button type="button" className={btnSmallCls} disabled={state.kind === 'saving'} onClick={() => void save()}>
          {state.kind === 'saving' ? 'Saving…' : editing ? 'Save question' : 'Add question to this check'}
        </button>
        <button type="button" className={btnSmallCls} onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function QuizCard({ quiz, course }: { quiz: Row; course: Row }) {
  const [links, setLinks] = useState<Row[] | null>(null);
  const [questions, setQuestions] = useState<Record<string, Row>>({});
  const [live, setLive] = useState(false);
  const [tick, setTick] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editingQ, setEditingQ] = useState<Row | null>(null);
  const [note, setNote] = useState<SaveState>(IDLE);
  const [published, setPublished] = useState(!!quiz.is_published);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const r = await fetchList(`${QQUESTIONS_API}?quiz_id=${String(quiz.id)}&limit=200&order=sort_order.asc`);
      if (cancelled) return;
      setLinks(r.rows);
      setLive(r.live);
      const fetched: Record<string, Row> = {};
      await Promise.all(
        r.rows.map(async (link) => {
          const q = await fetchRow(QBANK_API, String(link.question_id));
          if (q) fetched[String(link.question_id)] = q;
        }),
      );
      if (!cancelled) setQuestions(fetched);
    })();
    return () => {
      cancelled = true;
    };
  }, [quiz.id, tick]);

  const togglePublish = async () => {
    setNote(IDLE);
    try {
      await patchRow(QUIZZES_API, String(quiz.id), { is_published: !published });
      setPublished(!published);
    } catch (e) {
      setNote({ kind: 'error', message: (e as Error).message });
    }
  };

  const removeLink = async (link: Row) => {
    setNote(IDLE);
    try {
      await deleteRow(QQUESTIONS_API, String(link.id));
      reload();
    } catch (e) {
      setNote({ kind: 'error', message: (e as Error).message });
    }
  };

  const sortedLinks = useMemo(() => [...(links ?? [])].sort(bySortOrder), [links]);

  return (
    <div className="rounded-lg border border-border/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13.5px] font-semibold text-foreground">
          {s(quiz.title)}
          <span className="ml-2 text-[11px] font-normal text-muted-foreground">
            {str(quiz.quiz_type).includes('practice') ? 'Practice' : 'Quick check'} · passing {s(quiz.passing_score)}%
          </span>
        </p>
        <span className="flex items-center gap-2">
          <PublishedBadge published={published} />
          <button type="button" className={btnSmallCls} onClick={() => void togglePublish()}>
            {published ? 'Unpublish' : 'Publish check'}
          </button>
        </span>
      </div>

      {!live && links !== null && (
        <p className="mt-2 text-[12.5px] text-amber-700 dark:text-amber-400">Questions couldn&apos;t be read — the database didn&apos;t answer.</p>
      )}
      {live && sortedLinks.length === 0 && (
        <p className="mt-2 text-[12.5px] text-muted-foreground">No questions in this check yet — learners would see an empty check.</p>
      )}

      <div className="mt-2 space-y-2">
        {sortedLinks.map((link, i) => {
          const q = questions[String(link.question_id)];
          if (!q) {
            return (
              <p key={String(link.id)} className="text-[12.5px] text-muted-foreground">
                {i + 1}. (question row couldn&apos;t be read)
              </p>
            );
          }
          const opts = questionOptions(q);
          const correct = correctIds(q);
          return (
            <div key={String(link.id)} className="rounded-md bg-muted/30 px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[13px] text-foreground">
                  <span className="mr-1.5 text-muted-foreground">{i + 1}.</span>
                  {s(q.question_text)}
                  <span className="ml-2 text-[11px] text-muted-foreground">
                    {str(q.question_type).replace(/_/g, ' ')} · {s(link.points_possible ?? q.points_possible)} pt
                  </span>
                </p>
                <span className="flex shrink-0 gap-1">
                  <button type="button" className={btnSmallCls} onClick={() => { setEditingQ(q); setFormOpen(true); }}>
                    Edit
                  </button>
                  <button type="button" className={btnSmallCls} onClick={() => void removeLink(link)}>
                    Remove
                  </button>
                </span>
              </div>
              {opts.length > 0 && (
                <ul className="mt-1 space-y-0.5 pl-5 text-[12.5px] text-muted-foreground">
                  {opts.map((o) => (
                    <li key={o.id} className={correct.includes(o.id) ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''}>
                      {o.text}
                      {correct.includes(o.id) ? ' ✓' : ''}
                    </li>
                  ))}
                </ul>
              )}
              {str(q.explanation) && (
                <p className="mt-1 pl-5 text-[12px] text-muted-foreground">Explanation: {str(q.explanation)}</p>
              )}
            </div>
          );
        })}
      </div>

      <SaveStateNote state={note} />
      <div className="mt-2">
        {formOpen ? (
          <QuestionForm
            key={editingQ ? String(editingQ.id) : 'new-question'}
            quiz={quiz}
            course={course}
            editing={editingQ}
            onDone={() => {
              setFormOpen(false);
              setEditingQ(null);
              reload();
            }}
          />
        ) : (
          <button
            type="button"
            className={btnSmallCls}
            onClick={() => {
              setEditingQ(null);
              setFormOpen(true);
            }}
          >
            + Add question
          </button>
        )}
      </div>
      <p className="mt-2 text-[11.5px] text-muted-foreground">
        Removing a question detaches it from this check; the question itself stays in the course question bank.
      </p>
    </div>
  );
}

function QuickChecksEditor({ course, lesson }: { course: Row; lesson: Row }) {
  const [res, setRes] = useState<{ live: boolean; rows: Row[] } | null>(null);
  const [tick, setTick] = useState(0);
  const [title, setTitle] = useState('');
  const [quizType, setQuizType] = useState('quiz');
  const [passing, setPassing] = useState('70');
  const [state, setState] = useState<SaveState>(IDLE);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const r = await fetchList(`${QUIZZES_API}?lesson_id=${String(lesson.id)}&limit=100`);
      if (!cancelled) setRes(r);
    })();
    return () => {
      cancelled = true;
    };
  }, [lesson.id, tick]);

  const addQuiz = async () => {
    if (!title.trim()) {
      setState({ kind: 'error', message: 'Give the check a title.' });
      return;
    }
    setState({ kind: 'saving' });
    try {
      await postRow(QUIZZES_API, {
        course_id: String(course.id),
        lesson_id: String(lesson.id),
        title: title.trim(),
        quiz_type: quizType,
        passing_score: passing.trim() && Number.isFinite(Number(passing)) ? Number(passing) : 70,
      });
      setState({ kind: 'done', message: 'Check created as a draft — add its questions, then publish the check.' });
      setTitle('');
      reload();
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h5 className="text-[13.5px] font-semibold text-foreground">Quick checks</h5>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
          The checks the learner sees on this lesson (the viewer groups “practice”
          checks separately). Questions live in the course question bank and are
          attached to a check in order; checks publish on their own switch —
          course publishing doesn&apos;t open them.
        </p>
      </div>

      {res && !res.live && (
        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-700 dark:text-amber-400">
          Quick checks couldn&apos;t be read — the database didn&apos;t answer.
        </p>
      )}
      {res?.live && res.rows.length === 0 && (
        <p className="text-[13px] text-muted-foreground">No quick checks on this lesson yet.</p>
      )}

      {(res?.rows ?? []).map((q) => (
        <QuizCard key={String(q.id)} quiz={q} course={course} />
      ))}

      <form
        className="space-y-2 rounded-lg border border-dashed border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void addQuiz();
        }}
      >
        <p className="text-[12.5px] font-semibold text-foreground">New quick check on this lesson</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block sm:col-span-1">
            <FieldLabel>Title</FieldLabel>
            <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Check: leash handling" />
          </label>
          <label className="block">
            <FieldLabel>Kind</FieldLabel>
            <select className={inputCls} value={quizType} onChange={(e) => setQuizType(e.target.value)}>
              <option value="quiz">Quick check</option>
              <option value="practice_test">Practice</option>
            </select>
          </label>
          <label className="block">
            <FieldLabel>Passing score %</FieldLabel>
            <input className={inputCls} value={passing} onChange={(e) => setPassing(e.target.value)} inputMode="numeric" />
          </label>
        </div>
        <SaveStateNote state={state} />
        <button type="submit" className={btnGhostCls} disabled={state.kind === 'saving' || !res?.live}>
          + Add quick check
        </button>
      </form>
    </div>
  );
}
