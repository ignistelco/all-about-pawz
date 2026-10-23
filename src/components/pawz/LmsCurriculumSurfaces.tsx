'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 1 — Curriculum Authoring & Media (Master Tree B.14 territory).
//
// Component-coverage doctrine (Sunny, 2026-10-13): every lms table gets
// its component, shaped to the real lms.* columns (verified live against
// information_schema), standing in the shell now; hooks/APIs spin up fast
// later (after courses are authored). A component standing ready with an
// honest state is COMPLETE — it never shows demo data.
//
// Read status today:
//   LIVE reads ride the /api/admin/lms/* routes that already exist
//   (pathways, courses, modules, lessons, content_blocks, course_versions,
//   media_assets). Everything else renders its real column structure with
//   a standing-ready state until its read API lands.
// ============================================================================

type Row = Record<string, any>;

interface ColDef {
  label: string;
  get: (r: Row) => string;
  right?: boolean;
}

// ------------------------------------------------------------------ helpers

const dash = '—';

function s(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  return String(v);
}

function idShort(v: any): string {
  const t = s(v);
  return t === dash ? dash : t.length > 13 ? `${t.slice(0, 8)}…` : t;
}

function dDate(v: any): string {
  if (!v) return dash;
  const dt = new Date(v);
  return Number.isNaN(dt.getTime()) ? s(v) : dt.toLocaleDateString();
}

function dDateTime(v: any): string {
  if (!v) return dash;
  const dt = new Date(v);
  return Number.isNaN(dt.getTime())
    ? s(v)
    : `${dt.toLocaleDateString()} ${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function boolYN(v: any): string {
  if (v === null || v === undefined) return dash;
  return v ? 'Yes' : 'No';
}

function trunc(v: any, max = 90): string {
  const t = s(v);
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function durSeconds(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const sec = Number(v);
  if (Number.isNaN(sec)) return s(v);
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  return `${(sec / 3600).toFixed(1)}h`;
}

function pair(a: any, b: any): string {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return dash;
  return `${s(a)} / ${s(b)}`;
}

function fileSize(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const b = Number(v);
  if (Number.isNaN(b)) return s(v);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

function tags(v: any): string {
  if (!Array.isArray(v) || v.length === 0) return dash;
  return v.map(String).join(', ');
}

// ------------------------------------------------------------- data loading

interface ListState {
  rows: Row[] | null; // null = still loading (live sections only)
  live: boolean; // true only when the API actually returned rows data
}

function useLmsList(path: string): ListState {
  const [state, setState] = useState<ListState>({ rows: null, live: false });
  useEffect(() => {
    let cancelled = false;
    fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (d && Array.isArray(d.data) && !d._empty) {
          setState({ rows: d.data as Row[], live: true });
        } else {
          // Route exists but the lms schema read is not exposed yet — the
          // component stands ready rather than claiming an empty table.
          setState({ rows: [], live: false });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ rows: [], live: false });
      });
    return () => {
      cancelled = true;
    };
  }, [path]);
  return state;
}

function useCourseTitles(): Record<string, string> {
  const courses = useLmsList('/api/admin/lms/courses?limit=200');
  const map: Record<string, string> = {};
  if (courses.live && courses.rows) {
    for (const c of courses.rows) {
      if (c.id && c.title) map[String(c.id)] = String(c.title);
    }
  }
  return map;
}

function usePathwayNames(): Record<string, string> {
  const pathways = useLmsList('/api/admin/lms/pathways?limit=200');
  const map: Record<string, string> = {};
  if (pathways.live && pathways.rows) {
    for (const p of pathways.rows) {
      if (p.id && p.name) map[String(p.id)] = String(p.name);
    }
  }
  return map;
}

// ------------------------------------------------------------ shell pieces

function StatGrid({ stats }: { stats: { label: string; value: string; sub: string }[] }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {stats.map((c) => (
        <div key={c.label} className="border border-border bg-card rounded-xl p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{c.label}</p>
          <p className="text-3xl font-bold text-foreground mt-2">{c.value}</p>
          <p className="text-[11px] text-muted-foreground mt-1">{c.sub}</p>
        </div>
      ))}
    </div>
  );
}

function LmsTableSection({
  title,
  description,
  table,
  columns,
  rows,
  live,
  panelOf,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  rows?: Row[] | null;
  live: boolean;
  panelOf?: string;
}) {
  return (
    <div className={`space-y-3 ${panelOf ? 'pl-4 border-l-2 border-muted' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          <p className="text-[13px] text-muted-foreground mt-0.5">{description}</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-muted/60 text-muted-foreground">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
          {live ? ' · live read' : ' · API pending'}
        </span>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/20">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.label}
                  className={`px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground ${col.right ? 'text-right' : 'text-left'}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {live && rows === null && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Loading…
                </td>
              </tr>
            )}
            {live && rows !== null && rows !== undefined && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t border-border">
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={`px-4 py-2 text-[13px] text-foreground ${col.right ? 'text-right' : 'text-left'}`}
                    >
                      {col.get(r)}
                    </td>
                  ))}
                </tr>
              ))}
            {live && rows !== null && rows !== undefined && rows.length === 0 && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  No records in lms.{table} yet.
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Surface ready — shaped to lms.{table}. Its read API spins up after courses are authored; no records are shown until then.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SurfaceIntro({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-muted-foreground max-w-3xl">{children}</p>;
}

// ============================================================================
// PATHWAYS — pathways + pathway_courses (panel)
// ============================================================================

export function PathwaysSurface() {
  const pathwayCoursesList = useLmsList('/api/admin/lms/pathway_courses?limit=200');
  const pathways = useLmsList('/api/admin/lms/pathways?limit=200');
  const courseTitles = useCourseTitles();

  const pRows = pathways.live ? pathways.rows ?? [] : [];
  const publishedCount = pRows.filter((r) => r.is_published).length;

  const stats = pathways.live
    ? [
        { label: 'Pathways', value: String(pRows.length), sub: 'lms.pathways · live read' },
        { label: 'Published', value: String(publishedCount), sub: 'is_published = true' },
        { label: 'Course links', value: dash, sub: 'lms.pathway_courses · API pending' },
        { label: 'Clock hours', value: dash, sub: 'lms.pathways · total_clock_hours' },
      ]
    : [
        { label: 'Pathways', value: dash, sub: 'lms.pathways · API pending' },
        { label: 'Published', value: dash, sub: 'lms.pathways · API pending' },
        { label: 'Course links', value: dash, sub: 'lms.pathway_courses · API pending' },
        { label: 'Clock hours', value: dash, sub: 'lms.pathways · API pending' },
      ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Career pathways group courses into programs. Pathways read live from the existing LMS API; the
        course-assignment panel below stands ready for its read API.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Pathways"
        description="Career pathways with type, delivery mode, and publish state."
        table="pathways"
        live={pathways.live}
        rows={pathways.rows}
        columns={[
          { label: 'Code', get: (r) => s(r.code) },
          { label: 'Pathway', get: (r) => s(r.name) },
          { label: 'Type', get: (r) => s(r.pathway_type) },
          { label: 'Delivery', get: (r) => s(r.delivery_mode) },
          { label: 'Clock hours', get: (r) => s(r.total_clock_hours), right: true },
          { label: 'Est. hours', get: (r) => s(r.total_estimated_hours), right: true },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Pathway Courses"
        description="Which courses belong to each pathway, in order — required vs elective."
        table="pathway_courses"
        panelOf="pathways"
        live={pathwayCoursesList.live}
        rows={pathwayCoursesList.rows}
        columns={[
          { label: 'Pathway', get: (r) => idShort(r.pathway_id) },
          { label: 'Course', get: (r) => courseTitles[String(r.course_id)] || idShort(r.course_id) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'Elective', get: (r) => boolYN(r.is_elective) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// CREATE FORMS — the authoring write leg (2026-10-16). The bench read
// live for a long time with no way to create the content it lists; the
// pg-native /api/admin/lms/* routes (lib/lms/admin-tables.ts) now take
// creates, and these forms are their callers. Every create posts real
// rows only — no local-only state, no sample content. A video block's
// file goes straight to Mux via /api/admin/lms/mux-upload and the
// block stores the asset-row reference the learner player resolves.
// ============================================================================

const authorInputCls =
  'w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

function CreateFormShell({
  title,
  children,
  onSubmit,
  submitLabel,
  state,
}: {
  title: string;
  children: React.ReactNode;
  onSubmit: () => Promise<void>;
  submitLabel: string;
  state: { kind: 'idle' | 'saving' | 'done' | 'error'; message?: string };
}) {
  return (
    <form
      className="space-y-3 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit();
      }}
    >
      <h4 className="text-[13.5px] font-semibold text-foreground">{title}</h4>
      {children}
      {state.kind === 'done' && (
        <p className="text-[13px] text-emerald-600">
          {state.message || 'Created.'}{' '}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => window.location.reload()}
          >
            Refresh the lists
          </button>
        </p>
      )}
      {state.kind === 'error' && (
        <p className="text-[13px] text-destructive">
          {state.message || 'Create failed — try again.'}
        </p>
      )}
      <button
        type="submit"
        disabled={state.kind === 'saving'}
        className="rounded-md bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
      >
        {state.kind === 'saving' ? 'Saving…' : submitLabel}
      </button>
    </form>
  );
}

async function postJson(path: string, body: Record<string, unknown>): Promise<Row> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.data) {
    throw new Error(data?.error || `Create failed (${res.status})`);
  }
  return data.data as Row;
}

type FormState = { kind: 'idle' | 'saving' | 'done' | 'error'; message?: string };
const IDLE: FormState = { kind: 'idle' };

export function NewCourseForm() {
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [state, setState] = useState<FormState>(IDLE);
  const submit = async () => {
    if (!title.trim()) {
      setState({ kind: 'error', message: 'A course needs a title.' });
      return;
    }
    setState({ kind: 'saving' });
    try {
      const row = await postJson('/api/admin/lms/courses', {
        title: title.trim(),
        ...(code.trim() ? { code: code.trim() } : {}),
      });
      setState({ kind: 'done', message: `Course “${s(row.title)}” created as a draft.` });
      setTitle('');
      setCode('');
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };
  return (
    <CreateFormShell title="New course" onSubmit={submit} submitLabel="Create course" state={state}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Title *</span>
          <input className={authorInputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Leashed Foundations" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Code</span>
          <input className={authorInputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="LEASH-101" />
        </label>
      </div>
      <p className="text-[12px] text-muted-foreground">
        Created unpublished. Add modules and lessons, then use Publish on the course to send it to learners.
      </p>
    </CreateFormShell>
  );
}

export function NewModuleForm({ courses }: { courses: Row[] }) {
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [state, setState] = useState<FormState>(IDLE);
  const submit = async () => {
    if (!courseId || !title.trim()) {
      setState({ kind: 'error', message: 'Pick the course and give the module a title.' });
      return;
    }
    setState({ kind: 'saving' });
    try {
      const row = await postJson('/api/admin/lms/modules', {
        course_id: courseId,
        title: title.trim(),
      });
      setState({ kind: 'done', message: `Module “${s(row.title)}” created as a draft.` });
      setTitle('');
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };
  return (
    <CreateFormShell title="New module" onSubmit={submit} submitLabel="Create module" state={state}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Course *</span>
          <select className={authorInputCls} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">Choose a course…</option>
            {courses.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {s(c.title)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Module title *</span>
          <input className={authorInputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Week 1 — Reading your dog" />
        </label>
      </div>
    </CreateFormShell>
  );
}

export function NewLessonForm({ modules, courses }: { modules: Row[]; courses: Row[] }) {
  const [moduleId, setModuleId] = useState('');
  const [title, setTitle] = useState('');
  const [lessonType, setLessonType] = useState('reading');
  const [minutes, setMinutes] = useState('');
  const [body, setBody] = useState('');
  const [state, setState] = useState<FormState>(IDLE);
  const courseTitle = (cid: any) => s(courses.find((c) => String(c.id) === String(cid))?.title);
  const submit = async () => {
    const mod = modules.find((m) => String(m.id) === moduleId);
    if (!mod || !title.trim()) {
      setState({ kind: 'error', message: 'Pick the module and give the lesson a title.' });
      return;
    }
    setState({ kind: 'saving' });
    try {
      const row = await postJson('/api/admin/lms/lessons', {
        module_id: moduleId,
        course_id: mod.course_id,
        title: title.trim(),
        lesson_type: lessonType,
        ...(minutes.trim() && Number.isFinite(Number(minutes))
          ? { estimated_minutes: Number(minutes) }
          : {}),
        ...(body.trim() ? { content_body: body } : {}),
      });
      setState({ kind: 'done', message: `Lesson “${s(row.title)}” created as a draft.` });
      setTitle('');
      setBody('');
      setMinutes('');
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };
  return (
    <CreateFormShell title="New lesson" onSubmit={submit} submitLabel="Create lesson" state={state}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Module *</span>
          <select className={authorInputCls} value={moduleId} onChange={(e) => setModuleId(e.target.value)}>
            <option value="">Choose a module…</option>
            {modules.map((m) => (
              <option key={String(m.id)} value={String(m.id)}>
                {courseTitle(m.course_id)} › {s(m.title)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Lesson title *</span>
          <input className={authorInputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Loose-leash basics" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Type</span>
          <select className={authorInputCls} value={lessonType} onChange={(e) => setLessonType(e.target.value)}>
            <option value="reading">Reading</option>
            <option value="video">Video</option>
            <option value="interactive">Interactive</option>
            <option value="assignment">Assignment</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Estimated minutes</span>
          <input className={authorInputCls} value={minutes} onChange={(e) => setMinutes(e.target.value)} inputMode="numeric" placeholder="10" />
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted-foreground">Lesson body (the reading material — content blocks can be added below)</span>
        <textarea className={authorInputCls} rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write the lesson material here. Real content only — drafts stay unpublished until the course is published." />
      </label>
    </CreateFormShell>
  );
}

export function NewBlockForm({ lessons }: { lessons: Row[] }) {
  const [lessonId, setLessonId] = useState('');
  const [blockType, setBlockType] = useState('text');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<FormState>(IDLE);
  const submit = async () => {
    if (!lessonId) {
      setState({ kind: 'error', message: 'Pick the lesson this block belongs to.' });
      return;
    }
    setState({ kind: 'saving' });
    try {
      let content: Record<string, unknown> | undefined;
      if (blockType === 'video') {
        if (!file) {
          setState({ kind: 'error', message: 'Choose the video file to upload.' });
          return;
        }
        // 1) start the Mux upload (creates the asset row), 2) send the
        // file straight to Mux, 3) the block stores the row reference.
        const startRes = await fetch('/api/admin/lms/mux-upload', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ lessonId }),
        });
        const start = await startRes.json().catch(() => null);
        if (!startRes.ok || !start?.uploadUrl || !start?.assetRowId) {
          throw new Error(start?.error || 'The video upload could not be started.');
        }
        const put = await fetch(start.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        });
        if (!put.ok) throw new Error('The video file upload failed — try again.');
        content = { muxAssetRowId: start.assetRowId };
      }
      const row = await postJson('/api/admin/lms/content_blocks', {
        lesson_id: lessonId,
        block_type: blockType,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(body.trim() ? { body } : {}),
        ...(content ? { content } : {}),
      });
      setState({
        kind: 'done',
        message:
          blockType === 'video'
            ? 'Video block created. Mux processes the file in the background — the learner player shows it once processing finishes.'
            : `Block “${s(row.title) || s(row.block_type)}” created.`,
      });
      setTitle('');
      setBody('');
      setFile(null);
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  };
  return (
    <CreateFormShell title="New content block" onSubmit={submit} submitLabel="Create block" state={state}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Lesson *</span>
          <select className={authorInputCls} value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
            <option value="">Choose a lesson…</option>
            {lessons.map((l) => (
              <option key={String(l.id)} value={String(l.id)}>
                {s(l.title)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Block type</span>
          <select className={authorInputCls} value={blockType} onChange={(e) => setBlockType(e.target.value)}>
            <option value="text">Text</option>
            <option value="video">Video (Mux)</option>
            <option value="resource">Resource link</option>
            <option value="callout">Callout</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Title</span>
          <input className={authorInputCls} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Watch: the first session" />
        </label>
        {blockType === 'video' ? (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Video file *</span>
            <input
              type="file"
              accept="video/*"
              className={authorInputCls}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <span className="mt-1 block text-[11px] text-muted-foreground">
              Uploads directly to Mux in one request — best for files under ~1 GB.
            </span>
          </label>
        ) : (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              {blockType === 'resource' ? 'Resource URL (in body)' : 'Body'}
            </span>
            <input className={authorInputCls} value={body} onChange={(e) => setBody(e.target.value)} placeholder={blockType === 'resource' ? 'https://…' : 'Block text'} />
          </label>
        )}
      </div>
      {blockType !== 'video' && blockType !== 'resource' && body.trim().length > 120 && (
        <p className="text-[12px] text-muted-foreground">Long text is fine — it renders as paragraphs in the lesson.</p>
      )}
    </CreateFormShell>
  );
}

// ============================================================================
// COURSE AUTHORING — courses, modules + their panels, authoring support
// ============================================================================

export function CourseAuthoringSurface() {
  const courseInstructorsList = useLmsList('/api/admin/lms/course_instructors?limit=200');
  const collaborativeAuthorsList = useLmsList('/api/admin/lms/collaborative_authors?limit=200');
  const courseLearningOutcomesList = useLmsList('/api/admin/lms/course_learning_outcomes?limit=200');
  const coursePrerequisitesList = useLmsList('/api/admin/lms/course_prerequisites?limit=200');
  const courseSkillTargetsList = useLmsList('/api/admin/lms/course_skill_targets?limit=200');
  const equipmentRequirementsList = useLmsList('/api/admin/lms/equipment_requirements?limit=200');
  const moduleCompletionRulesList = useLmsList('/api/admin/lms/module_completion_rules?limit=200');
  const modulePrerequisitesList = useLmsList('/api/admin/lms/module_prerequisites?limit=200');
  const courseTemplatesList = useLmsList('/api/admin/lms/course_templates?limit=200');
  const collaborativeToolsList = useLmsList('/api/admin/lms/collaborative_tools?limit=200');
  const completionRulesList = useLmsList('/api/admin/lms/completion_rules?limit=200');
  const prerequisitesList = useLmsList('/api/admin/lms/prerequisites?limit=200');
  const courses = useLmsList('/api/admin/lms/courses?limit=200');
  const modules = useLmsList('/api/admin/lms/modules?limit=500');
  const lessons = useLmsList('/api/admin/lms/lessons?limit=500');
  const pathwayNames = usePathwayNames();
  // One-action publish (POST /api/admin/lms/publish): publishes the
  // course + its modules and snapshots a published curriculum version —
  // the whole bridge the portal's enroll path requires. Local state
  // reflects a successful publish immediately; the lists themselves
  // re-read on the next mount.
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishedNow, setPublishedNow] = useState<Record<string, string>>({});
  const publishCourse = async (courseId: string) => {
    setPublishingId(courseId);
    try {
      const res = await fetch('/api/admin/lms/publish', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setPublishedNow((prev) => ({
          ...prev,
          [courseId]: `v${data.versionNumber} · ${data.modulesPublished} modules · ${data.lessonsPublished ?? 0} lessons`,
        }));
      } else {
        setPublishedNow((prev) => ({ ...prev, [courseId]: 'publish failed — try again' }));
      }
    } catch {
      setPublishedNow((prev) => ({ ...prev, [courseId]: 'publish failed — try again' }));
    } finally {
      setPublishingId(null);
    }
  };

  const cRows = courses.live ? courses.rows ?? [] : [];
  const mRows = modules.live ? modules.rows ?? [] : [];
  const lRows = lessons.live ? lessons.rows ?? [] : [];
  const publishedCourses = cRows.filter((r) => r.is_published).length;
  const publishedModules = mRows.filter((r) => r.is_published).length;

  const stats = courses.live
    ? [
        { label: 'Courses', value: String(cRows.length), sub: 'lms.courses · live read' },
        { label: 'Published', value: String(publishedCourses), sub: 'is_published = true' },
        { label: 'Modules', value: modules.live ? String(mRows.length) : dash, sub: 'lms.modules · live read' },
        { label: 'Lessons', value: lessons.live ? String(lRows.length) : dash, sub: 'lms.lessons · live read' },
      ]
    : [
        { label: 'Courses', value: dash, sub: 'lms.courses · API pending' },
        { label: 'Published', value: dash, sub: 'lms.courses · API pending' },
        { label: 'Modules', value: dash, sub: 'lms.modules · API pending' },
        { label: 'Lessons', value: dash, sub: 'lms.lessons · API pending' },
      ];

  const treeLive = courses.live && modules.live;

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The authoring bench: courses, the modules inside them, and the panels that hang off each course —
        instructors, co-authors, outcomes, prerequisites, skill targets, and equipment. Courses and modules
        read live; the panels stand ready for their read APIs.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      {courses.live && (
        <div className="grid gap-4 lg:grid-cols-2">
          <NewCourseForm />
          <NewModuleForm courses={cRows} />
        </div>
      )}

      {/* Curriculum tree — course → module → lesson, built from live rows only */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-[15px] font-semibold text-foreground">Curriculum Tree</h3>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              Every course with its modules and lessons, in authored order — the shape an author works in.
            </p>
          </div>
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-muted/60 text-muted-foreground">
            lms.courses → lms.modules → lms.lessons{treeLive ? ' · live read' : ' · API pending'}
          </span>
        </div>
        <div className="border border-border rounded-lg p-4">
          {!treeLive && (
            <p className="text-[13px] text-muted-foreground text-center py-6">
              Surface ready — the tree renders from live course, module, and lesson reads; no curriculum is shown until those reads land.
            </p>
          )}
          {treeLive && cRows.length === 0 && (
            <p className="text-[13px] text-muted-foreground text-center py-6">No courses authored yet.</p>
          )}
          {treeLive &&
            cRows.map((c) => {
              const cModules = mRows
                .filter((m) => String(m.course_id) === String(c.id))
                .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
              return (
                <div key={String(c.id)} className="py-2 border-b border-border last:border-0">
                  <p className="text-[13px] font-semibold text-foreground">
                    {s(c.title)}
                    <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                      {s(c.code)} · {c.is_published || publishedNow[String(c.id)] ? 'published' : 'draft'} · {cModules.length} modules
                    </span>
                    <button
                      type="button"
                      disabled={publishingId === String(c.id)}
                      onClick={() => publishCourse(String(c.id))}
                      className="ml-3 rounded border border-border px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50"
                    >
                      {publishingId === String(c.id)
                        ? 'Publishing…'
                        : c.is_published
                          ? 'Republish (new version)'
                          : 'Publish to portal'}
                    </button>
                    {publishedNow[String(c.id)] && (
                      <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                        {publishedNow[String(c.id)]}
                      </span>
                    )}
                  </p>
                  {cModules.length === 0 && (
                    <p className="text-[12px] text-muted-foreground pl-4 mt-1">No modules in this course yet.</p>
                  )}
                  {cModules.map((m) => {
                    const mLessons = lessons.live
                      ? lRows
                          .filter((l) => String(l.module_id) === String(m.id))
                          .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))
                      : [];
                    return (
                      <div key={String(m.id)} className="pl-4 mt-1.5">
                        <p className="text-[13px] text-foreground">
                          {s(m.title)}
                          <span className="ml-2 text-[11px] text-muted-foreground">
                            {m.is_published ? 'published' : 'draft'}
                            {lessons.live ? ` · ${mLessons.length} lessons` : ''}
                          </span>
                        </p>
                        {lessons.live && mLessons.length === 0 && (
                          <p className="text-[12px] text-muted-foreground pl-4">No lessons authored in this module yet.</p>
                        )}
                        {mLessons.map((l) => (
                          <p key={String(l.id)} className="text-[12px] text-muted-foreground pl-4">
                            {s(l.title)}
                            <span className="ml-2 text-[11px]">{l.is_published ? 'published' : 'draft'}</span>
                          </p>
                        ))}
                      </div>
                    );
                  })}
                </div>
              );
            })}
        </div>
      </div>

      <LmsTableSection
        title="Courses"
        description="The course catalog as authored: pathway, type, hours, and publish state."
        table="courses"
        live={courses.live}
        rows={courses.rows}
        columns={[
          { label: 'Code', get: (r) => s(r.code) },
          { label: 'Course', get: (r) => s(r.title) },
          { label: 'Pathway', get: (r) => pathwayNames[String(r.pathway_id)] || idShort(r.pathway_id) },
          { label: 'Type', get: (r) => s(r.course_type) },
          { label: 'Difficulty', get: (r) => s(r.difficulty_level) },
          { label: 'Clock hours', get: (r) => s(r.total_clock_hours), right: true },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Board approved', get: (r) => boolYN(r.state_board_approved) },
        ]}
      />

      <LmsTableSection
        title="Modules"
        description="Modules inside courses, in authored order, with clock hours and safety flags."
        table="modules"
        live={modules.live}
        rows={modules.rows}
        columns={[
          { label: 'Module', get: (r) => s(r.title) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Code', get: (r) => s(r.code) },
          { label: 'Clock hours', get: (r) => s(r.clock_hours), right: true },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Capstone', get: (r) => boolYN(r.is_capstone) },
          { label: 'Safety-critical', get: (r) => boolYN(r.is_safety_critical) },
        ]}
      />

      <LmsTableSection
        title="Course Instructors"
        description="Instructor assignments per course — primary and supporting."
        table="course_instructors"
        panelOf="courses"
        live={courseInstructorsList.live}
        rows={courseInstructorsList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Instructor', get: (r) => idShort(r.instructor_user_id) },
          { label: 'Role', get: (r) => s(r.role) },
          { label: 'Primary', get: (r) => boolYN(r.is_primary) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Assigned', get: (r) => dDate(r.assigned_at) },
        ]}
      />

      <LmsTableSection
        title="Collaborative Authors"
        description="Co-author invitations and their acceptance state per course."
        table="collaborative_authors"
        panelOf="courses"
        live={collaborativeAuthorsList.live}
        rows={collaborativeAuthorsList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Author', get: (r) => idShort(r.user_id) },
          { label: 'Role', get: (r) => s(r.role) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Invited', get: (r) => dDate(r.invited_at) },
          { label: 'Accepted', get: (r) => dDate(r.accepted_at) },
        ]}
      />

      <LmsTableSection
        title="Course Learning Outcomes"
        description="The stated outcomes each course is designed to produce, and how each is assessed."
        table="course_learning_outcomes"
        panelOf="courses"
        live={courseLearningOutcomesList.live}
        rows={courseLearningOutcomesList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Code', get: (r) => s(r.outcome_code) },
          { label: 'Outcome', get: (r) => trunc(r.outcome_text, 80) },
          { label: 'Assessment', get: (r) => s(r.assessment_method) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
        ]}
      />

      <LmsTableSection
        title="Course Prerequisites"
        description="Prerequisite courses a learner must clear before this course."
        table="course_prerequisites"
        panelOf="courses"
        live={coursePrerequisitesList.live}
        rows={coursePrerequisitesList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Prerequisite course', get: (r) => idShort(r.prerequisite_course_id) },
          { label: 'Type', get: (r) => s(r.prerequisite_type) },
          { label: 'Min score', get: (r) => s(r.min_score), right: true },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Course Skill Targets"
        description="Skills each course is designed to build, and the level it targets."
        table="course_skill_targets"
        panelOf="courses"
        live={courseSkillTargetsList.live}
        rows={courseSkillTargetsList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'Target level', get: (r) => s(r.target_level) },
          { label: 'Assessment required', get: (r) => boolYN(r.assessment_required) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Equipment Requirements"
        description="Equipment and materials a course or lesson requires the learner to have."
        table="equipment_requirements"
        panelOf="courses"
        live={equipmentRequirementsList.live}
        rows={equipmentRequirementsList.rows}
        columns={[
          { label: 'Scope', get: (r) => s(r.scope_type) },
          { label: 'Item', get: (r) => s(r.item_name) },
          { label: 'Category', get: (r) => s(r.item_category) },
          { label: 'Qty', get: (r) => s(r.quantity), right: true },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'Provided by', get: (r) => s(r.provided_by) },
          { label: 'Est. cost', get: (r) => s(r.estimated_cost), right: true },
        ]}
      />

      <LmsTableSection
        title="Module Completion Rules"
        description="What makes a module count as complete."
        table="module_completion_rules"
        panelOf="modules"
        live={moduleCompletionRulesList.live}
        rows={moduleCompletionRulesList.rows}
        columns={[
          { label: 'Module', get: (r) => idShort(r.module_id) },
          { label: 'Rule type', get: (r) => s(r.rule_type) },
          { label: 'Min lessons', get: (r) => s(r.min_lessons), right: true },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Module Prerequisites"
        description="Prerequisite modules and skills gating each module, hard gate or advisory."
        table="module_prerequisites"
        panelOf="modules"
        live={modulePrerequisitesList.live}
        rows={modulePrerequisitesList.rows}
        columns={[
          { label: 'Module', get: (r) => idShort(r.module_id) },
          { label: 'Prerequisite module', get: (r) => idShort(r.prerequisite_module_id) },
          { label: 'Prerequisite skill', get: (r) => idShort(r.prerequisite_skill_id) },
          { label: 'Required level', get: (r) => s(r.required_skill_level) },
          { label: 'Hard gate', get: (r) => boolYN(r.is_hard_gate) },
        ]}
      />

      <LmsTableSection
        title="Course Templates"
        description="Reusable course templates authors start from."
        table="course_templates"
        live={courseTemplatesList.live}
        rows={courseTemplatesList.rows}
        columns={[
          { label: 'Template', get: (r) => s(r.name) },
          { label: 'Category', get: (r) => s(r.category) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'System template', get: (r) => boolYN(r.is_system_template) },
          { label: 'Uses', get: (r) => s(r.usage_count), right: true },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Collaborative Tools"
        description="Collaborative authoring and tooling configuration attached to courses."
        table="collaborative_tools"
        live={collaborativeToolsList.live}
        rows={collaborativeToolsList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Tool type', get: (r) => s(r.tool_type) },
          { label: 'Title', get: (r) => s(r.title) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Completion Rules"
        description="Rules defining when a course counts as complete: score, attendance, clock hours."
        table="completion_rules"
        live={completionRulesList.live}
        rows={completionRulesList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Rule type', get: (r) => s(r.rule_type) },
          { label: 'Min %', get: (r) => s(r.min_percentage), right: true },
          { label: 'Min attendance %', get: (r) => s(r.min_attendance_percentage), right: true },
          { label: 'Required clock hours', get: (r) => s(r.required_clock_hours), right: true },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="Prerequisites"
        description="Standalone prerequisite definitions referenced across courses and modules."
        table="prerequisites"
        live={prerequisitesList.live}
        rows={prerequisitesList.rows}
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Prerequisite course', get: (r) => idShort(r.prerequisite_course_id) },
          { label: 'Type', get: (r) => s(r.prerequisite_type) },
          { label: 'Min score', get: (r) => s(r.min_score), right: true },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// LESSONS & CONTENT BLOCKS — lessons, blocks + their panels, exercises
// ============================================================================

export function LessonsContentSurface() {
  const lessonObjectivesList = useLmsList('/api/admin/lms/lesson_objectives?limit=200');
  const lessonResourcesList = useLmsList('/api/admin/lms/lesson_resources?limit=200');
  const contentBlockAssetsList = useLmsList('/api/admin/lms/content_block_assets?limit=200');
  const contentBlockVersionsList = useLmsList('/api/admin/lms/content_block_versions?limit=200');
  const contentBlockInteractionsList = useLmsList('/api/admin/lms/content_block_interactions?limit=200');
  const codingExercisesList = useLmsList('/api/admin/lms/coding_exercises?limit=200');
  const lessonReleasesList = useLmsList('/api/admin/lms/lesson_releases?limit=200');
  const contentLibraryItemsList = useLmsList('/api/admin/lms/content_library_items?limit=200');
  const lessons = useLmsList('/api/admin/lms/lessons?limit=500');
  const blocks = useLmsList('/api/admin/lms/content_blocks?limit=500');
  const modulesList = useLmsList('/api/admin/lms/modules?limit=500');
  const coursesList = useLmsList('/api/admin/lms/courses?limit=200');
  const courseTitles = useCourseTitles();

  const lRows = lessons.live ? lessons.rows ?? [] : [];
  const bRows = blocks.live ? blocks.rows ?? [] : [];
  const publishedLessons = lRows.filter((r) => r.is_published).length;

  const stats = lessons.live
    ? [
        { label: 'Lessons', value: String(lRows.length), sub: 'lms.lessons · live read' },
        { label: 'Published', value: String(publishedLessons), sub: 'is_published = true' },
        { label: 'Content blocks', value: blocks.live ? String(bRows.length) : dash, sub: 'lms.content_blocks · live read' },
        { label: 'Coding exercises', value: dash, sub: 'lms.coding_exercises · API pending' },
      ]
    : [
        { label: 'Lessons', value: dash, sub: 'lms.lessons · API pending' },
        { label: 'Published', value: dash, sub: 'lms.lessons · API pending' },
        { label: 'Content blocks', value: dash, sub: 'lms.content_blocks · API pending' },
        { label: 'Coding exercises', value: dash, sub: 'lms.coding_exercises · API pending' },
      ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Lessons and the reusable content blocks that compose them — connect, learn, see-it, do-it, check.
        Lessons and blocks read live; their panels (objectives, resources, block assets and versions) stand ready.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      {lessons.live && (
        <div className="grid gap-4 lg:grid-cols-2">
          <NewLessonForm
            modules={modulesList.live ? modulesList.rows ?? [] : []}
            courses={coursesList.live ? coursesList.rows ?? [] : []}
          />
          <NewBlockForm lessons={lRows} />
        </div>
      )}

      <LmsTableSection
        title="Lessons"
        description="Lessons inside modules: type, estimated time, and publish state."
        table="lessons"
        live={lessons.live}
        rows={lessons.rows}
        columns={[
          { label: 'Lesson', get: (r) => s(r.title) },
          { label: 'Course', get: (r) => courseTitles[String(r.course_id)] || idShort(r.course_id) },
          { label: 'Module', get: (r) => idShort(r.module_id) },
          { label: 'Type', get: (r) => s(r.lesson_type) },
          { label: 'Est. minutes', get: (r) => s(r.estimated_minutes), right: true },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'AI generated', get: (r) => boolYN(r.ai_generated) },
        ]}
      />

      <LmsTableSection
        title="Content Blocks"
        description="Reusable blocks that compose lessons, in authored order."
        table="content_blocks"
        live={blocks.live}
        rows={blocks.rows}
        columns={[
          { label: 'Block', get: (r) => s(r.title) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Type', get: (r) => s(r.block_type) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Lesson Objectives"
        description="Objectives attached to lessons, with Bloom level and linked skill."
        table="lesson_objectives"
        panelOf="lessons"
        live={lessonObjectivesList.live}
        rows={lessonObjectivesList.rows}
        columns={[
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Objective', get: (r) => trunc(r.objective_text, 80) },
          { label: 'Bloom level', get: (r) => s(r.bloom_level) },
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
        ]}
      />

      <LmsTableSection
        title="Lesson Resources"
        description="Resources attached to lessons: links, files, and media."
        table="lesson_resources"
        panelOf="lessons"
        live={lessonResourcesList.live}
        rows={lessonResourcesList.rows}
        columns={[
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Resource', get: (r) => s(r.title) },
          { label: 'Type', get: (r) => s(r.resource_type) },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'AI generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Content Block Assets"
        description="Media assets attached to content blocks, in order."
        table="content_block_assets"
        panelOf="content_blocks"
        live={contentBlockAssetsList.live}
        rows={contentBlockAssetsList.rows}
        columns={[
          { label: 'Block', get: (r) => idShort(r.content_block_id) },
          { label: 'Media asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
          { label: 'Caption', get: (r) => trunc(r.caption, 70) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Content Block Versions"
        description="Version history of content blocks: what changed, and when."
        table="content_block_versions"
        panelOf="content_blocks"
        live={contentBlockVersionsList.live}
        rows={contentBlockVersionsList.rows}
        columns={[
          { label: 'Block', get: (r) => idShort(r.content_block_id) },
          { label: 'Version', get: (r) => s(r.version_number), right: true },
          { label: 'Change summary', get: (r) => trunc(r.change_summary, 80) },
          { label: 'Created by', get: (r) => idShort(r.created_by) },
          { label: 'Created', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Content Block Interactions"
        description="Learner interaction records against content blocks — responses and checks."
        table="content_block_interactions"
        live={contentBlockInteractionsList.live}
        rows={contentBlockInteractionsList.rows}
        columns={[
          { label: 'Block', get: (r) => idShort(r.content_block_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Type', get: (r) => s(r.interaction_type) },
          { label: 'Duration', get: (r) => durSeconds(r.duration_seconds), right: true },
          { label: 'Recorded', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Coding Exercises"
        description="Coding and practical exercises authored into lessons, attempted by learners."
        table="coding_exercises"
        live={codingExercisesList.live}
        rows={codingExercisesList.rows}
        columns={[
          { label: 'Exercise', get: (r) => s(r.title) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Language', get: (r) => s(r.language) },
          { label: 'Time limit', get: (r) => durSeconds(r.time_limit_seconds), right: true },
          { label: 'AI generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'AI approved', get: (r) => boolYN(r.is_ai_approved) },
        ]}
      />

      <LmsTableSection
        title="Lesson Releases"
        description="Scheduled and conditional release of lessons to cohorts."
        table="lesson_releases"
        live={lessonReleasesList.live}
        rows={lessonReleasesList.rows}
        columns={[
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Release type', get: (r) => s(r.release_type) },
          { label: 'Release date', get: (r) => dDateTime(r.release_date) },
          { label: 'Drip delay', get: (r) => (r.drip_delay_days == null ? dash : `${r.drip_delay_days} days`), right: true },
          { label: 'Released', get: (r) => boolYN(r.is_released) },
        ]}
      />

      <LmsTableSection
        title="Content Library"
        description="Shared content library entries reusable across courses."
        table="content_library_items"
        live={contentLibraryItemsList.live}
        rows={contentLibraryItemsList.rows}
        columns={[
          { label: 'Item', get: (r) => s(r.title) },
          { label: 'Type', get: (r) => s(r.item_type) },
          { label: 'Tags', get: (r) => tags(r.tags) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Certification ready', get: (r) => boolYN(r.certification_ready) },
          { label: 'Source course', get: (r) => courseTitles[String(r.source_course_id)] || idShort(r.source_course_id) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// PUBLISHING & VERSIONS — course_versions (live) + publishing_workflows
// ============================================================================

export function PublishingSurface() {
  const publishingWorkflowsList = useLmsList('/api/admin/lms/publishing_workflows?limit=200');
  const versions = useLmsList('/api/admin/lms/course_versions?limit=200');
  const courseTitles = useCourseTitles();

  const vRows = versions.live ? versions.rows ?? [] : [];
  const currentCount = vRows.filter((r) => r.is_current).length;
  const publishedCount = vRows.filter((r) => String(r.status) === 'published').length;

  const stats = versions.live
    ? [
        { label: 'Versions', value: String(vRows.length), sub: 'lms.course_versions · live read' },
        { label: 'Current', value: String(currentCount), sub: 'is_current = true' },
        { label: 'Published', value: String(publishedCount), sub: 'status = published' },
        { label: 'In workflow', value: dash, sub: 'lms.publishing_workflows · API pending' },
      ]
    : [
        { label: 'Versions', value: dash, sub: 'lms.course_versions · API pending' },
        { label: 'Current', value: dash, sub: 'lms.course_versions · API pending' },
        { label: 'Published', value: dash, sub: 'lms.course_versions · API pending' },
        { label: 'In workflow', value: dash, sub: 'lms.publishing_workflows · API pending' },
      ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Curriculum versions are the pin enrollments hold — a published course lands in the portal with the
        classes of its current version. Versions read live; the review workflow stands ready.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Course Versions"
        description="Draft and published curriculum versions per course."
        table="course_versions"
        live={versions.live}
        rows={versions.rows}
        columns={[
          { label: 'Course', get: (r) => courseTitles[String(r.course_id)] || idShort(r.course_id) },
          { label: 'Version', get: (r) => s(r.version_label) || `v${s(r.version_number)}` },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Current', get: (r) => boolYN(r.is_current) },
          { label: 'Change summary', get: (r) => trunc(r.change_summary, 70) },
          { label: 'Published', get: (r) => dDateTime(r.published_at) },
        ]}
      />

      <LmsTableSection
        title="Publishing Workflows"
        description="Review state for curriculum versions: submitted, reviewed, published."
        table="publishing_workflows"
        live={publishingWorkflowsList.live}
        rows={publishingWorkflowsList.rows}
        columns={[
          { label: 'Entity type', get: (r) => s(r.entity_type) },
          { label: 'Entity', get: (r) => idShort(r.entity_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Submitted', get: (r) => dDateTime(r.submitted_at) },
          { label: 'Reviewed', get: (r) => dDateTime(r.reviewed_at) },
          { label: 'Published', get: (r) => dDateTime(r.published_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// MEDIA LIBRARY — media_assets (live), SCORM, transcription + media panels
// ============================================================================

export function MediaLibrarySurface() {
  const scormPackagesList = useLmsList('/api/admin/lms/scorm_packages?limit=200');
  const mediaTranscriptionJobsList = useLmsList('/api/admin/lms/media_transcription_jobs?limit=200');
  const accessibilityVariantsList = useLmsList('/api/admin/lms/accessibility_variants?limit=200');
  const captionsTranscriptsList = useLmsList('/api/admin/lms/captions_transcripts?limit=200');
  const mediaAccessibilityList = useLmsList('/api/admin/lms/media_accessibility?limit=200');
  const mediaCaptionsList = useLmsList('/api/admin/lms/media_captions?limit=200');
  const mediaThumbnailsList = useLmsList('/api/admin/lms/media_thumbnails?limit=200');
  const assets = useLmsList('/api/admin/lms/media_assets?limit=200');

  const aRows = assets.live ? assets.rows ?? [] : [];
  const publishedCount = aRows.filter((r) => r.is_published).length;
  const videoCount = aRows.filter((r) => String(r.media_type) === 'video').length;

  const stats = assets.live
    ? [
        { label: 'Media assets', value: String(aRows.length), sub: 'lms.media_assets · live read' },
        { label: 'Published', value: String(publishedCount), sub: 'is_published = true' },
        { label: 'Videos', value: String(videoCount), sub: 'media_type = video' },
        { label: 'SCORM packages', value: dash, sub: 'lms.scorm_packages · API pending' },
      ]
    : [
        { label: 'Media assets', value: dash, sub: 'lms.media_assets · API pending' },
        { label: 'Published', value: dash, sub: 'lms.media_assets · API pending' },
        { label: 'Videos', value: dash, sub: 'lms.media_assets · API pending' },
        { label: 'SCORM packages', value: dash, sub: 'lms.scorm_packages · API pending' },
      ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The media library: video, audio, documents, and SCORM packages, with their accessibility renditions —
        captions, transcripts, thumbnails, and transcription jobs. Assets read live; the panels stand ready.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Media Assets"
        description="Every file in the library with type, size, and publish state."
        table="media_assets"
        live={assets.live}
        rows={assets.rows}
        columns={[
          { label: 'Asset', get: (r) => s(r.title) },
          { label: 'Type', get: (r) => s(r.media_type) },
          { label: 'File', get: (r) => s(r.file_name) },
          { label: 'Size', get: (r) => fileSize(r.file_size_bytes), right: true },
          { label: 'Duration', get: (r) => durSeconds(r.duration_seconds), right: true },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Accessible', get: (r) => boolYN(r.is_accessible) },
        ]}
      />

      <LmsTableSection
        title="SCORM Packages"
        description="SCORM packages in the library: version, manifest, and tracking mode."
        table="scorm_packages"
        live={scormPackagesList.live}
        rows={scormPackagesList.rows}
        columns={[
          { label: 'Media asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'SCORM version', get: (r) => s(r.scorm_version) },
          { label: 'Manifest', get: (r) => trunc(r.manifest_path, 60) },
          { label: 'Launch path', get: (r) => trunc(r.launch_path, 60) },
          { label: 'Tracking mode', get: (r) => s(r.tracking_mode) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Transcription Jobs"
        description="Transcription runs over media assets, with confidence and completion state."
        table="media_transcription_jobs"
        live={mediaTranscriptionJobsList.live}
        rows={mediaTranscriptionJobsList.rows}
        columns={[
          { label: 'Media asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Language', get: (r) => s(r.transcript_language) },
          { label: 'Confidence', get: (r) => s(r.confidence_score), right: true },
          { label: 'Generated by', get: (r) => s(r.generated_by) },
          { label: 'Completed', get: (r) => dDateTime(r.completed_at) },
        ]}
      />

      <LmsTableSection
        title="Accessibility Variants"
        description="Alternate accessible renditions of media: audio-described, sign-language, large-print."
        table="accessibility_variants"
        panelOf="media_assets"
        live={accessibilityVariantsList.live}
        rows={accessibilityVariantsList.rows}
        columns={[
          { label: 'Media asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'Variant type', get: (r) => s(r.variant_type) },
          { label: 'AI generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'AI approved', get: (r) => boolYN(r.is_ai_approved) },
          { label: 'Approved', get: (r) => dDateTime(r.approved_at) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Captions & Transcripts"
        description="Caption and transcript files attached to media, by language."
        table="captions_transcripts"
        panelOf="media_assets"
        live={captionsTranscriptsList.live}
        rows={captionsTranscriptsList.rows}
        columns={[
          { label: 'Media asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'Language', get: (r) => s(r.language_code) },
          { label: 'Caption type', get: (r) => s(r.caption_type) },
          { label: 'Format', get: (r) => s(r.format) },
          { label: 'AI generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'AI approved', get: (r) => boolYN(r.is_ai_approved) },
        ]}
      />

      <LmsTableSection
        title="Media Accessibility"
        description="Accessibility features and settings recorded per media asset."
        table="media_accessibility"
        panelOf="media_assets"
        live={mediaAccessibilityList.live}
        rows={mediaAccessibilityList.rows}
        columns={[
          { label: 'Media asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'Feature', get: (r) => s(r.feature_type) },
          { label: 'Content URL', get: (r) => trunc(r.content_url, 60) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Media Captions"
        description="Caption tracks per media asset, with format and status."
        table="media_captions"
        panelOf="media_assets"
        live={mediaCaptionsList.live}
        rows={mediaCaptionsList.rows}
        columns={[
          { label: 'Media asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'Language', get: (r) => s(r.language_code) },
          { label: 'Format', get: (r) => s(r.caption_format) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Media Thumbnails"
        description="Thumbnail renditions generated per media asset."
        table="media_thumbnails"
        panelOf="media_assets"
        live={mediaThumbnailsList.live}
        rows={mediaThumbnailsList.rows}
        columns={[
          { label: 'Media asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'Size label', get: (r) => s(r.size_label) },
          { label: 'Dimensions', get: (r) => pair(r.width, r.height), right: true },
          { label: 'Thumbnail URL', get: (r) => trunc(r.thumbnail_url, 60) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// DELIVERY — delivery_modes, schedule templates, mode-change history (panel)
// ============================================================================

export function DeliveryModesSurface() {
  const deliveryModesList = useLmsList('/api/admin/lms/delivery_modes?limit=200');
  const deliveryScheduleTemplatesList = useLmsList('/api/admin/lms/delivery_schedule_templates?limit=200');
  const deliveryModeHistoryList = useLmsList('/api/admin/lms/delivery_mode_history?limit=200');
  const stats = [
    { label: 'Delivery modes', value: dash, sub: 'lms.delivery_modes · API pending' },
    { label: 'Active modes', value: dash, sub: 'lms.delivery_modes · API pending' },
    { label: 'Schedule templates', value: dash, sub: 'lms.delivery_schedule_templates · API pending' },
    { label: 'Mode changes', value: dash, sub: 'lms.delivery_mode_history · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        How courses are delivered — in-person, online, hybrid — the schedule templates that pace them, and
        the history of delivery-mode changes per enrollment. Every table below has its component, standing ready.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Delivery Modes"
        description="Delivery modes available to courses and cohorts."
        table="delivery_modes"
        live={deliveryModesList.live}
        rows={deliveryModesList.rows}
        columns={[
          { label: 'Mode', get: (r) => s(r.name) },
          { label: 'Type', get: (r) => s(r.mode_type) },
          { label: 'Description', get: (r) => trunc(r.description, 80) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Delivery Schedule Templates"
        description="Reusable delivery schedule templates."
        table="delivery_schedule_templates"
        live={deliveryScheduleTemplatesList.live}
        rows={deliveryScheduleTemplatesList.rows}
        columns={[
          { label: 'Template', get: (r) => s(r.name) },
          { label: 'Description', get: (r) => trunc(r.description, 80) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Delivery Mode History"
        description="Delivery-mode changes per enrollment: from, to, who, and why."
        table="delivery_mode_history"
        panelOf="delivery_modes"
        live={deliveryModeHistoryList.live}
        rows={deliveryModeHistoryList.rows}
        columns={[
          { label: 'Enrollment', get: (r) => idShort(r.enrollment_id) },
          { label: 'From → To', get: (r) => pair(r.from_mode, r.to_mode) },
          { label: 'Changed by', get: (r) => idShort(r.changed_by) },
          { label: 'Changed', get: (r) => dDateTime(r.changed_at) },
          { label: 'Reason', get: (r) => trunc(r.reason, 70) },
        ]}
      />
    </div>
  );
}
