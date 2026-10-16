'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Row,
  SaveState,
  IDLE,
  SaveStateNote,
  PublishedBadge,
  FieldLabel,
  inputCls,
  btnCls,
  btnGhostCls,
  btnSmallCls,
  s,
  str,
  dDate,
  idShort,
  slugify,
  fetchList,
  patchRow,
  postRow,
} from './LmsAuthoringShared';
import { CourseStructureEditor } from './LmsLessonEditor';

// ============================================================================
// LMS AUTHORING TOOL (/admin/lms-authoring) — the owner-facing authoring
// surface Sunny ordered, distinct from the generic /admin/lms-curriculum
// bench: a category tree, a unified course → module → lesson editor flow,
// explicit Move Up / Move Down ordering (persisted sort_order, steps of
// 10), and the one-action publish bridge.
//
// DATA: rides the existing pg-native routes only —
//   /api/admin/lms/{courses,modules,lessons,content_blocks,quizzes,
//                   question_bank,quiz_questions,course_versions}
//   POST /api/admin/lms/publish
// Real data or honest empty states; when the DB doesn't answer, every
// panel says so and shows nothing invented.
//
// CATEGORY MECHANISM (grounded, not invented): there is NO lms category
// table in the schema (checked supabase/schema.sql + the admin-tables
// allowlist — the only "categories" table in lms is grade_book_categories,
// which grades, not courses). The category registry IS the distinct set
// of lms.courses.category values, read live. A category exists once a
// course carries it; renaming a category rewrites it on every course
// that carries it; the panel states this plainly wherever it matters.
// ============================================================================

const COURSES_API = '/api/admin/lms/courses';
export const UNCATEGORIZED = '';

// ============================================================================
// CATEGORY TREE PANEL
// ============================================================================

export function CategoryTreePanel({
  courses,
  live,
  pendingCategories,
  selectedCourseId,
  onSelectCourse,
  onCreateCategory,
  onDropPendingCategory,
  onChanged,
}: {
  courses: Row[];
  live: boolean;
  /** Categories created this session that no course carries yet (UI-only
   *  until assigned — the panel labels them as such; nothing is faked
   *  into the registry). */
  pendingCategories: string[];
  selectedCourseId: string | null;
  onSelectCourse: (id: string) => void;
  onCreateCategory: (name: string) => void;
  onDropPendingCategory: (name: string) => void;
  onChanged: () => void;
}) {
  const [newName, setNewName] = useState('');
  const [assignTo, setAssignTo] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState('');
  const [state, setState] = useState<SaveState>(IDLE);
  const [busy, setBusy] = useState(false);

  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const c of courses) {
      const key = str(c.category).trim();
      const list = map.get(key) ?? [];
      list.push(c);
      map.set(key, list);
    }
    return map;
  }, [courses]);

  const categoryNames = useMemo(() => {
    const names = new Set<string>();
    for (const key of groups.keys()) if (key) names.add(key);
    for (const p of pendingCategories) names.add(p);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [groups, pendingCategories]);

  const createCategory = async () => {
    const name = newName.trim();
    if (!name) {
      setState({ kind: 'error', message: 'Give the category a name.' });
      return;
    }
    if (categoryNames.some((c) => c.toLowerCase() === name.toLowerCase())) {
      setState({ kind: 'error', message: `“${name}” is already in the tree.` });
      return;
    }
    setState(IDLE);
    if (assignTo) {
      // Creating = assigning: the category exists the moment a course
      // carries it, so this PATCH is the creation.
      setBusy(true);
      try {
        await patchRow(COURSES_API, assignTo, { category: name });
        setState({ kind: 'done', message: `Category “${name}” created — the course now carries it.` });
        setNewName('');
        setAssignTo('');
        onChanged();
      } catch (e) {
        setState({ kind: 'error', message: (e as Error).message });
      } finally {
        setBusy(false);
      }
    } else {
      onCreateCategory(name);
      setState({
        kind: 'done',
        message: `“${name}” is ready — it joins the tree for real as soon as a course carries it (assign it below or in the course editor).`,
      });
      setNewName('');
    }
  };

  const renameCategory = async (oldName: string) => {
    const next = renameTo.trim();
    if (!next || next === oldName) {
      setRenaming(null);
      return;
    }
    if (categoryNames.some((c) => c !== oldName && c.toLowerCase() === next.toLowerCase())) {
      setState({ kind: 'error', message: `“${next}” already exists — renaming into it would merge the two.` });
      return;
    }
    const carriers = (groups.get(oldName) ?? []).filter((c) => str(c.id));
    setBusy(true);
    setState(IDLE);
    try {
      // Rename = rewrite the category value on every course carrying it.
      for (const c of carriers) {
        await patchRow(COURSES_API, String(c.id), { category: next });
      }
      if (carriers.length === 0) {
        // Pending-only rename: swap the prepared name, nothing in the DB.
        onDropPendingCategory(oldName);
        onCreateCategory(next);
      }
      setState({
        kind: 'done',
        message: `Category renamed to “${next}”${carriers.length ? ` on ${carriers.length} course${carriers.length === 1 ? '' : 's'}` : ''}.`,
      });
      setRenaming(null);
      setRenameTo('');
      onChanged();
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-4 shadow-sm">
        <h3 className="text-[15px] font-semibold text-foreground">Learning Center Categories</h3>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
          The category tree is the set of categories your courses actually carry
          (read live from <span className="font-mono text-[11.5px]">lms.courses.category</span>) —
          there is no separate category store, so a category exists once a course
          carries it, and renaming one rewrites it on every course that carries it.
        </p>

        {!live && (
          <p className="mt-3 rounded-md bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-700 dark:text-amber-400">
            The LMS database didn&apos;t answer, so no categories can be shown right
            now. Nothing here is cached or invented — the tree fills in from live
            course rows when the database is back.
          </p>
        )}
        {live && courses.length === 0 && (
          <p className="mt-3 text-[12.5px] text-muted-foreground">
            No courses yet — the tree is empty until the first course is authored.
          </p>
        )}

        <div className="mt-3 space-y-1.5">
          {categoryNames.map((name) => {
            const carriers = groups.get(name) ?? [];
            const isPendingOnly = carriers.length === 0;
            return (
              <div key={name} className="rounded-lg border border-border/70">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-foreground">{name}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {isPendingOnly
                        ? 'New — not on any course yet'
                        : `${carriers.length} course${carriers.length === 1 ? '' : 's'}`}
                    </span>
                  </span>
                  {renaming === name ? (
                    <span className="flex shrink-0 items-center gap-1">
                      <input
                        className="w-32 rounded-md border bg-background px-2 py-1 text-[12px]"
                        value={renameTo}
                        onChange={(e) => setRenameTo(e.target.value)}
                        placeholder="New name"
                        autoFocus
                      />
                      <button type="button" className={btnSmallCls} disabled={busy} onClick={() => void renameCategory(name)}>
                        Save
                      </button>
                      <button type="button" className={btnSmallCls} disabled={busy} onClick={() => setRenaming(null)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={btnSmallCls}
                      disabled={busy}
                      onClick={() => {
                        setRenaming(name);
                        setRenameTo(name);
                      }}
                    >
                      Rename
                    </button>
                  )}
                </div>
                {carriers.map((c) => (
                  <button
                    key={String(c.id)}
                    type="button"
                    onClick={() => onSelectCourse(String(c.id))}
                    className={`flex w-full items-center justify-between gap-2 border-t border-border/50 px-3 py-1.5 text-left text-[12.5px] hover:bg-muted/50 ${
                      selectedCourseId === String(c.id) ? 'bg-primary/5 font-semibold text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    <span className="min-w-0 truncate">{s(c.title)}</span>
                    <span className="shrink-0 text-[10.5px]">{c.is_published ? 'published' : 'draft'}</span>
                  </button>
                ))}
              </div>
            );
          })}

          {/* Uncategorized bucket — real courses whose category is empty */}
          {(groups.get(UNCATEGORIZED) ?? []).length > 0 && (
            <div className="rounded-lg border border-dashed border-border/70">
              <div className="px-3 py-2">
                <span className="block text-[13px] font-semibold text-foreground">No category</span>
                <span className="block text-[11px] text-muted-foreground">
                  {(groups.get(UNCATEGORIZED) ?? []).length} course(s) — assign one in the course editor
                </span>
              </div>
              {(groups.get(UNCATEGORIZED) ?? []).map((c) => (
                <button
                  key={String(c.id)}
                  type="button"
                  onClick={() => onSelectCourse(String(c.id))}
                  className={`flex w-full items-center justify-between gap-2 border-t border-border/50 px-3 py-1.5 text-left text-[12.5px] hover:bg-muted/50 ${
                    selectedCourseId === String(c.id) ? 'bg-primary/5 font-semibold text-foreground' : 'text-muted-foreground'
                  }`}
                >
                  <span className="min-w-0 truncate">{s(c.title)}</span>
                  <span className="shrink-0 text-[10.5px]">{c.is_published ? 'published' : 'draft'}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Create a category */}
        <form
          className="mt-4 space-y-2 border-t border-border/70 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void createCategory();
          }}
        >
          <h4 className="text-[13px] font-semibold text-foreground">New category</h4>
          <label className="block">
            <FieldLabel>Category name</FieldLabel>
            <input className={inputCls} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Puppy Foundations" />
          </label>
          <label className="block">
            <FieldLabel>Put a course in it now (optional — this is what creates it)</FieldLabel>
            <select className={inputCls} value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
              <option value="">Not yet — just prepare the name</option>
              {courses.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {s(c.title)}
                </option>
              ))}
            </select>
          </label>
          <SaveStateNote state={state} />
          <button type="submit" className={btnGhostCls} disabled={busy || !live}>
            {assignTo ? 'Create category & assign course' : 'Prepare category'}
          </button>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// COURSE EDITOR
// ============================================================================

const COURSE_TYPES = ['course', 'program', 'certification_prep', 'roleplay', 'lab'] as const;
const DIFFICULTIES = ['beginner', 'intermediate', 'advanced', 'expert'] as const;

export function CourseEditor({
  course,
  categories,
  currentVersion,
  onSaved,
  onCancelNew,
  onChanged,
}: {
  /** null = creating a new course. */
  course: Row | null;
  categories: string[];
  currentVersion: Row | null;
  onSaved: (row: Row) => void;
  onCancelNew: () => void;
  onChanged: () => void;
}) {
  const [title, setTitle] = useState(str(course?.title));
  const [code, setCode] = useState(str(course?.code));
  const [slug, setSlug] = useState(str(course?.slug));
  const [slugTouched, setSlugTouched] = useState(!!course);
  const [category, setCategory] = useState(str(course?.category));
  const [description, setDescription] = useState(str(course?.description));
  const [longDescription, setLongDescription] = useState(str(course?.long_description));
  const [courseType, setCourseType] = useState(str(course?.course_type) || 'course');
  const [difficulty, setDifficulty] = useState(str(course?.difficulty_level) || 'beginner');
  const [hours, setHours] = useState(course?.total_estimated_hours == null ? '' : String(course.total_estimated_hours));
  const [coverUrl, setCoverUrl] = useState(str(course?.cover_image_url));
  const [state, setState] = useState<SaveState>(IDLE);
  const [publishState, setPublishState] = useState<SaveState>(IDLE);
  const [publishing, setPublishing] = useState(false);

  const save = async () => {
    if (!title.trim()) {
      setState({ kind: 'error', message: 'A course needs a title.' });
      return;
    }
    const finalSlug = (slugTouched ? slug.trim() : slugify(title)) || slugify(title);
    if (!finalSlug) {
      setState({ kind: 'error', message: 'The course needs a URL slug — add letters or numbers to the title, or type a slug.' });
      return;
    }
    setState({ kind: 'saving' });
    const body: Record<string, unknown> = {
      title: title.trim(),
      slug: finalSlug,
      code: code.trim() || null,
      category: category.trim() || null,
      description: description.trim() || null,
      long_description: longDescription.trim() || null,
      course_type: courseType,
      difficulty_level: difficulty,
      total_estimated_hours: hours.trim() && Number.isFinite(Number(hours)) ? Number(hours) : null,
      cover_image_url: coverUrl.trim() || null,
    };
    try {
      const row = course
        ? await patchRow(COURSES_API, String(course.id), body)
        : await postRow(COURSES_API, body);
      setState({ kind: 'done', message: course ? 'Course saved.' : `Course “${str(row.title)}” created as a draft.` });
      onSaved(row);
      onChanged();
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };

  const publish = async () => {
    if (!course) return;
    setPublishing(true);
    setPublishState({ kind: 'saving' });
    try {
      const res = await fetch('/api/admin/lms/publish', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId: String(course.id) }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setPublishState({
          kind: 'done',
          message: `Published — version ${data.versionNumber} is now current (${data.modulesPublished} modules · ${data.lessonsPublished ?? 0} lessons published with it).`,
        });
        onChanged();
      } else {
        setPublishState({ kind: 'error', message: data?.error || 'Publish failed — try again.' });
      }
    } catch {
      setPublishState({ kind: 'error', message: 'Publish failed — the database may be unreachable.' });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">
            {course ? 'Course editor' : 'New course'}
          </h3>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            {course
              ? 'Title, code, category, summary and cover — the fields the learner catalog reads.'
              : 'Created unpublished. Add modules and lessons below, then publish.'}
          </p>
        </div>
        {course && (
          <div className="flex flex-col items-end gap-1">
            <PublishedBadge published={!!course.is_published} />
            <span className="text-[11px] text-muted-foreground">
              {course.is_published
                ? `Published ${dDate(course.published_at)}`
                : 'Not published yet'}
              {' · '}
              {currentVersion
                ? `Current version v${s(currentVersion.version_number)} (${s(currentVersion.status)}${currentVersion.published_at ? `, ${dDate(currentVersion.published_at)}` : ''})`
                : course.current_version_id
                  ? `Version ${idShort(course.current_version_id)}`
                  : 'No version snapshot yet'}
            </span>
          </div>
        )}
      </div>

      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <FieldLabel>Title *</FieldLabel>
            <input
              className={inputCls}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
              placeholder="Leashed Foundations"
            />
          </label>
          <label className="block">
            <FieldLabel>Code</FieldLabel>
            <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="LEASH-101" />
          </label>
          <label className="block">
            <FieldLabel>URL slug *</FieldLabel>
            <input
              className={inputCls}
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugTouched(true);
              }}
              placeholder="leashed-foundations"
            />
          </label>
          <label className="block">
            <FieldLabel>Category (from the category tree)</FieldLabel>
            <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              {category && !categories.includes(category) && <option value={category}>{category}</option>}
            </select>
          </label>
          <label className="block">
            <FieldLabel>Course type</FieldLabel>
            <select className={inputCls} value={courseType} onChange={(e) => setCourseType(e.target.value)}>
              {COURSE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <FieldLabel>Difficulty</FieldLabel>
            <select className={inputCls} value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <FieldLabel>Estimated hours (total)</FieldLabel>
            <input className={inputCls} value={hours} onChange={(e) => setHours(e.target.value)} inputMode="decimal" placeholder="6" />
          </label>
          <label className="block">
            <FieldLabel>Cover image URL</FieldLabel>
            <input className={inputCls} value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} placeholder="https://…" />
          </label>
        </div>
        <label className="block">
          <FieldLabel>Summary (the short description the catalog shows)</FieldLabel>
          <textarea className={inputCls} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One or two sentences a learner sees in the catalog." />
        </label>
        <label className="block">
          <FieldLabel>Full description</FieldLabel>
          <textarea className={inputCls} rows={4} value={longDescription} onChange={(e) => setLongDescription(e.target.value)} placeholder="The longer course description." />
        </label>
        <SaveStateNote state={state} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={btnCls} disabled={state.kind === 'saving'}>
            {state.kind === 'saving' ? 'Saving…' : course ? 'Save course' : 'Create course'}
          </button>
          {!course && (
            <button type="button" className={btnGhostCls} onClick={onCancelNew}>
              Cancel
            </button>
          )}
        </div>
      </form>

      {course && (
        <div className="mt-5 border-t border-border/70 pt-4">
          <h4 className="text-[13.5px] font-semibold text-foreground">Publish</h4>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
            Publishing snapshots the course, its modules and their lessons into a new
            published curriculum version and makes the course visible (and enrollable)
            in the customer Learning Center. Republishing mints the next version.
            Quizzes keep their own publish switch in the lesson editor.
          </p>
          <SaveStateNote state={publishState} />
          <button type="button" className={btnCls} disabled={publishing} onClick={() => void publish()}>
            {publishing
              ? 'Publishing…'
              : course.is_published
                ? 'Republish (new version)'
                : 'Publish to the Learning Center'}
          </button>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// THE TOOL
// ============================================================================

export function LmsAuthoringToolSurface() {
  const [coursesRes, setCoursesRes] = useState<{ live: boolean; rows: Row[] } | null>(null);
  const [modules, setModules] = useState<Row[]>([]);
  const [modulesLive, setModulesLive] = useState(false);
  const [lessons, setLessons] = useState<Row[]>([]);
  const [lessonsLive, setLessonsLive] = useState(false);
  const [versions, setVersions] = useState<Row[]>([]);
  const [pendingCategories, setPendingCategories] = useState<string[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [creatingCourse, setCreatingCourse] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const reload = useCallback(() => setReloadTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [c, m, l, v] = await Promise.all([
        fetchList('/api/admin/lms/courses?limit=200&order=sort_order.asc'),
        fetchList('/api/admin/lms/modules?limit=500&order=sort_order.asc'),
        fetchList('/api/admin/lms/lessons?limit=500&order=sort_order.asc'),
        fetchList('/api/admin/lms/course_versions?limit=200'),
      ]);
      if (cancelled) return;
      setCoursesRes(c);
      setModules(m.rows);
      setModulesLive(m.live);
      setLessons(l.rows);
      setLessonsLive(l.live);
      setVersions(v.rows);
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const courses = coursesRes?.rows ?? [];
  const coursesLive = coursesRes?.live ?? false;
  const loading = coursesRes === null;

  const registryCategories = useMemo(() => {
    const names = new Set<string>();
    for (const c of courses) {
      const cat = str(c.category).trim();
      if (cat) names.add(cat);
    }
    for (const p of pendingCategories) names.add(p);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [courses, pendingCategories]);

  const selectedCourse = useMemo(
    () => courses.find((c) => String(c.id) === selectedCourseId) ?? null,
    [courses, selectedCourseId],
  );

  const currentVersion = useMemo(() => {
    if (!selectedCourse?.current_version_id) return null;
    return versions.find((v) => String(v.id) === String(selectedCourse.current_version_id)) ?? null;
  }, [versions, selectedCourse]);

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
        One place to author the Learning Center: shape the category tree, write the
        course, order its modules and lessons with the Move controls (learners read
        exactly this order), write the lessons, and publish — the publish bridge
        snapshots a version and lands the course in the customer portal.
      </p>

      {loading && <p className="text-[13px] text-muted-foreground">Loading the catalog…</p>}
      {!loading && !coursesLive && (
        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-[13px] text-amber-700 dark:text-amber-400">
          The LMS database didn&apos;t answer, so the authoring tool is standing by with
          nothing shown rather than stale or invented content. It reads live the
          moment the database is back.
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[340px_1fr]">
        <CategoryTreePanel
          courses={courses}
          live={coursesLive}
          pendingCategories={pendingCategories}
          selectedCourseId={selectedCourseId}
          onSelectCourse={(id) => {
            setSelectedCourseId(id);
            setCreatingCourse(false);
          }}
          onCreateCategory={(name) =>
            setPendingCategories((prev) =>
              prev.some((p) => p.toLowerCase() === name.toLowerCase()) ? prev : [...prev, name],
            )
          }
          onDropPendingCategory={(name) =>
            setPendingCategories((prev) =>
              prev.filter((p) => p.toLowerCase() !== name.toLowerCase()),
            )
          }
          onChanged={reload}
        />

        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <label className="block min-w-56 flex-1">
              <FieldLabel>Course being authored</FieldLabel>
              <select
                className={inputCls}
                value={creatingCourse ? '' : (selectedCourseId ?? '')}
                onChange={(e) => {
                  setSelectedCourseId(e.target.value || null);
                  setCreatingCourse(false);
                }}
              >
                <option value="">Choose a course…</option>
                {courses.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {s(c.title)}{str(c.category).trim() ? ` · ${str(c.category).trim()}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <div className="pt-5">
              <button
                type="button"
                className={btnGhostCls}
                disabled={!coursesLive}
                onClick={() => {
                  setCreatingCourse(true);
                  setSelectedCourseId(null);
                }}
              >
                + New course
              </button>
            </div>
          </div>

          {creatingCourse && (
            <CourseEditor
              key="new-course"
              course={null}
              categories={registryCategories}
              currentVersion={null}
              onSaved={(row) => {
                setCreatingCourse(false);
                setSelectedCourseId(String(row.id));
              }}
              onCancelNew={() => setCreatingCourse(false)}
              onChanged={reload}
            />
          )}

          {!creatingCourse && selectedCourse && (
            <CourseEditor
              key={String(selectedCourse.id)}
              course={selectedCourse}
              categories={registryCategories}
              currentVersion={currentVersion}
              onSaved={() => undefined}
              onCancelNew={() => undefined}
              onChanged={reload}
            />
          )}

          {!creatingCourse && !selectedCourse && coursesLive && (
            <div className="rounded-xl border border-dashed bg-card p-6 text-center shadow-sm">
              <p className="text-[13.5px] text-muted-foreground">
                Pick a course from the category tree or the selector above — or start a
                new one — and its editor, modules and lessons open here.
              </p>
            </div>
          )}

          {!creatingCourse && selectedCourse && (
            <CourseStructureEditor
              key={`structure-${String(selectedCourse.id)}`}
              course={selectedCourse}
              modules={modules.filter((m) => String(m.course_id) === String(selectedCourse.id))}
              modulesLive={modulesLive}
              lessons={lessons}
              lessonsLive={lessonsLive}
              onChanged={reload}
            />
          )}
        </div>
      </div>
    </div>
  );
}
