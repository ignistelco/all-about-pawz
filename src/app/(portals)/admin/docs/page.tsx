'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen, Plus, Pencil, History, Search, ChevronDown, ChevronRight,
  Rocket, Eye, X, RotateCcw, FolderPlus,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';

// ---------------------------------------------------------------------------
// Admin → Document Center (/admin/docs).
// Tree: domains → sections → articles. Badges for status (draft/published)
// and content type (article/tooltip). Full editor with markdown preview,
// draft → publish flow (writes doc_article_versions), version history with
// restore-to-draft, and section creation.
// ---------------------------------------------------------------------------

type Article = {
  id: string; section_id: string | null; number: string | null; title: string; slug: string;
  audience_slug: string; content_type: 'article' | 'tooltip'; status: string;
  body: string | null; keywords: string | null; portal_link: string | null; sort: number;
  published_at: string | null; updated_at: string;
  section_number?: string | null; section_title?: string | null; section_slug?: string | null;
  domain_slug?: string | null; domain_title?: string | null; domain_number?: string | null;
};
type Section = {
  id: string; domain_id: string | null; parent_id: string | null; number: string; title: string; slug: string;
  description: string | null; sort: number;
  domain_slug?: string | null; domain_title?: string | null; domain_number?: string | null;
  article_count?: number;
};
type Domain = { id: string; number: string; title: string; slug: string; sort: number };
type Audience = { id: string; slug: string; label: string; sort: number };
type Version = {
  id: string; article_id: string; version_number: number; title: string; body: string | null;
  change_note: string | null; published_by: string | null; published_at: string;
  article_title?: string; article_status?: string;
};

const md: Record<string, any> = {
  h1: ({ node, ...p }: any) => <h1 className="mb-2 mt-4 text-xl font-bold" {...p} />,
  h2: ({ node, ...p }: any) => <h2 className="mb-2 mt-4 text-lg font-bold" {...p} />,
  h3: ({ node, ...p }: any) => <h3 className="mb-1 mt-3 text-base font-semibold" {...p} />,
  p: ({ node, ...p }: any) => <p className="my-2 text-[13.5px] leading-relaxed text-muted-foreground" {...p} />,
  ul: ({ node, ...p }: any) => <ul className="my-2 list-disc space-y-1 pl-5 text-[13.5px] text-muted-foreground" {...p} />,
  ol: ({ node, ...p }: any) => <ol className="my-2 list-decimal space-y-1 pl-5 text-[13.5px] text-muted-foreground" {...p} />,
  a: ({ node, ...p }: any) => <a className="text-orange-600 underline" {...p} />,
  code: ({ node, inline, ...p }: any) =>
    inline ? <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]" {...p} /> : <code className="font-mono text-[12px]" {...p} />,
  pre: ({ node, ...p }: any) => <pre className="my-2 overflow-x-auto rounded-lg bg-stone-900 p-3 text-stone-100" {...p} />,
};

async function api(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}

function slugify(s: string) {
  return s.toLowerCase().trim().replace(/['']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
}

function StatusBadge({ status }: { status: string }) {
  return status === 'published'
    ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-800">Published</span>
    : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Draft</span>;
}
function TypeBadge({ t }: { t: string }) {
  return t === 'tooltip'
    ? <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-semibold text-purple-800">Tooltip</span>
    : <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">Article</span>;
}

const EMPTY_FORM = {
  title: '', slug: '', number: '', section_id: '', audience_slug: 'buyer',
  content_type: 'article' as 'article' | 'tooltip', body: '', keywords: '', portal_link: '', sort: '0',
};

export default function AdminDocsPage() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [audiences, setAudiences] = useState<Audience[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Article | 'new' | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [publishFor, setPublishFor] = useState<Article | null>(null);
  const [changeNote, setChangeNote] = useState('');
  const [versionsFor, setVersionsFor] = useState<Article | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [sectionModal, setSectionModal] = useState(false);
  const [sectionForm, setSectionForm] = useState({ domain_id: '', parent_id: '', number: '', title: '', slug: '', description: '' });

  const load = useCallback(async () => {
    setLoading(true); setError(''); setMissing('');
    try {
      const [a, s, m] = await Promise.all([
        api('/api/admin/docs/articles'),
        api('/api/admin/docs/sections'),
        api('/api/admin/docs/meta'),
      ]);
      setArticles(a.articles || []);
      setSections(s.sections || []);
      setDomains(m.domains || []);
      setAudiences(m.audiences || []);
      if ((m.domains || []).length) {
        setExpanded((prev) => prev.size ? prev : new Set((m.domains || []).map((d: Domain) => `d:${d.id}`)));
      }
    } catch (e: any) {
      const msg = e.message || 'Failed to load.';
      if (/missing/i.test(msg)) setMissing(msg);
      else setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openNew = () => {
    setForm({ ...EMPTY_FORM, section_id: sections[0]?.id || '' });
    setEditing('new'); setPreview(false); setFormError('');
  };
  const openEdit = (a: Article) => {
    setForm({
      title: a.title, slug: a.slug, number: a.number || '', section_id: a.section_id || '',
      audience_slug: a.audience_slug || 'buyer', content_type: a.content_type,
      body: a.body || '', keywords: a.keywords || '', portal_link: a.portal_link || '',
      sort: String(a.sort ?? 0),
    });
    setEditing(a); setPreview(false); setFormError('');
  };

  const save = async () => {
    setSaving(true); setFormError('');
    try {
      if (editing === 'new') {
        await api('/api/admin/docs/articles', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...form, sort: Number(form.sort) || 0 }),
        });
      } else if (editing) {
        await api(`/api/admin/docs/articles/${editing.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...form, sort: Number(form.sort) || 0 }),
        });
      }
      setEditing(null);
      await load();
    } catch (e: any) {
      setFormError(e.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    if (!publishFor) return;
    setSaving(true); setFormError('');
    try {
      await api('/api/admin/docs/publish', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ article_id: publishFor.id, change_note: changeNote }),
      });
      setPublishFor(null); setChangeNote('');
      await load();
    } catch (e: any) {
      setFormError(e.message || 'Publish failed.');
    } finally {
      setSaving(false);
    }
  };

  const openVersions = async (a: Article) => {
    setVersionsFor(a); setVersions([]); setVersionsLoading(true);
    try {
      const j = await api(`/api/admin/docs/versions?article_id=${a.id}`);
      setVersions(j.versions || []);
    } catch (e: any) {
      setVersions([]);
    } finally {
      setVersionsLoading(false);
    }
  };

  const restore = async (v: Version) => {
    if (!versionsFor) return;
    if (!confirm(`Restore v${v.version_number} (“${v.title}”) as a new draft? The current published content stays in history.`)) return;
    try {
      await api('/api/admin/docs/restore', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ article_id: versionsFor.id, version_id: v.id }),
      });
      await openVersions(versionsFor);
      await load();
    } catch (e: any) {
      alert(e.message || 'Restore failed.');
    }
  };

  const saveSection = async () => {
    setSaving(true); setFormError('');
    try {
      await api('/api/admin/docs/sections', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sectionForm),
      });
      setSectionModal(false);
      setSectionForm({ domain_id: '', parent_id: '', number: '', title: '', slug: '', description: '' });
      await load();
    } catch (e: any) {
      setFormError(e.message || 'Could not create section.');
    } finally {
      setSaving(false);
    }
  };

  const toggle = (key: string) => {
    setExpanded((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  };

  const q = query.trim().toLowerCase();
  const filteredArticles = useMemo(
    () => q ? articles.filter((a) => `${a.title} ${a.number || ''} ${a.keywords || ''} ${a.slug}`.toLowerCase().includes(q)) : articles,
    [articles, q],
  );

  // Recursive section forest per domain (parent_id nesting, no depth limit).
  interface AdminNode { section: Section; children: AdminNode[]; articles: Article[] }
  const tree = useMemo(() => {
    const byId = new Map<string, AdminNode>();
    for (const s of sections) {
      byId.set(s.id, {
        section: s,
        children: [],
        articles: filteredArticles
          .filter((a) => a.section_id === s.id)
          .sort((x, y) => (x.number || '').localeCompare(y.number || '', undefined, { numeric: true }) || x.sort - y.sort),
      });
    }
    const sortNodes = (ns: AdminNode[]) => {
      ns.sort((a, b) => a.section.sort - b.section.sort || a.section.number.localeCompare(b.section.number, undefined, { numeric: true }));
      ns.forEach((n) => sortNodes(n.children));
    };
    const rootsByDomain = new Map<string, AdminNode[]>();
    for (const d of domains) rootsByDomain.set(d.id, []);
    for (const node of byId.values()) {
      const parent = node.section.parent_id ? byId.get(node.section.parent_id) : undefined;
      if (parent) parent.children.push(node);
      else {
        const list = rootsByDomain.get(node.section.domain_id || '');
        if (list) list.push(node);
        else rootsByDomain.set(node.section.domain_id || '', [node]);
      }
    }
    for (const list of rootsByDomain.values()) sortNodes(list);
    return domains.map((domain) => ({ domain, roots: rootsByDomain.get(domain.id) || [] }));
  }, [domains, sections, filteredArticles]);

  // Flat section list with depth, for the editor dropdowns (indented labels).
  const sectionsFlat = useMemo(() => {
    const out: { section: Section; depth: number }[] = [];
    const byId = new Map(sections.map((s) => [s.id, s]));
    const visit = (id: string, depth: number) => {
      const s = byId.get(id);
      if (!s) return;
      out.push({ section: s, depth });
      sections
        .filter((x) => x.parent_id === id)
        .sort((a, b) => a.sort - b.sort || a.number.localeCompare(b.number, undefined, { numeric: true }))
        .forEach((c) => visit(c.id, depth + 1));
    };
    for (const { roots } of tree) roots.forEach((r) => visit(r.section.id, 0));
    // Orphan sections whose domain didn't match (shouldn't happen, but keep them visible).
    for (const s of sections) if (!out.some((o) => o.section.id === s.id)) out.push({ section: s, depth: 0 });
    return out;
  }, [sections, tree]);

  const previewUrl = (a: Article) =>
    a.domain_slug && a.section_slug ? `/docs/${a.domain_slug}/${a.section_slug}/${a.slug}` : null;

  if (loading) return <div className="p-6 text-[13px] text-muted-foreground">Loading Document Center…</div>;

  if (missing) {
    return (
      <div className="p-6 space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2"><BookOpen className="size-6" /> Document Center</h1>
        <div className="bg-card border border-border rounded-xl p-10 text-center max-w-xl">
          <BookOpen className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[15px] font-semibold mt-3">Schema not run yet</p>
          <p className="text-[13px] text-muted-foreground mt-1">{missing}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <BookOpen className="size-6" /> Document Center
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Publish help, legal, API, and operations documentation. {articles.length} article{articles.length === 1 ? '' : 's'} · {sections.length} sections.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setSectionModal(true)}
            className="px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted flex items-center gap-1.5 cursor-pointer">
            <FolderPlus className="size-4" /> New Section
          </button>
          <button onClick={openNew}
            className="px-4 py-2 bg-orange-600 text-white rounded-lg text-[13px] font-semibold hover:bg-orange-700 flex items-center gap-1.5 cursor-pointer">
            <Plus className="size-4" /> New Article
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-[13px] text-red-800">{error}</div>
      )}

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search articles…"
          className="w-full rounded-lg border border-border bg-card pl-9 pr-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-orange-200" />
      </div>

      {/* Tree */}
      <div className="space-y-4">
        {tree.map(({ domain, roots }) => (
          <div key={domain.id} className="bg-card border border-border rounded-xl overflow-hidden">
            <button onClick={() => toggle(`d:${domain.id}`)}
              className="flex w-full items-center gap-2 px-5 py-3.5 hover:bg-muted/50 text-left cursor-pointer">
              {expanded.has(`d:${domain.id}`) ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
              <span className="text-[11px] font-bold text-orange-600">{domain.number}</span>
              <span className="text-[15px] font-bold">{domain.title}</span>
              <span className="ml-auto text-[12px] text-muted-foreground">
                {roots.reduce((n, r) => n + countNodeArticles(r), 0)} articles
              </span>
            </button>
            {expanded.has(`d:${domain.id}`) && (
              <div className="border-t border-border divide-y divide-border">
                {roots.length === 0 && (
                  <p className="px-5 py-4 text-[13px] text-muted-foreground">No sections yet.</p>
                )}
                {roots.map((r) => (
                  <AdminSectionNode
                    key={r.section.id}
                    node={r}
                    depth={0}
                    expanded={expanded}
                    toggle={toggle}
                    audiences={audiences}
                    previewUrl={previewUrl}
                    onPublish={setPublishFor}
                    onVersions={openVersions}
                    onEdit={openEdit}
                  />
                ))}
              </div>
            )}
          </div>
        ))}
        {tree.length === 0 && (
          <div className="bg-card border border-border rounded-xl p-10 text-center">
            <p className="text-[14px] font-medium">No domains found</p>
            <p className="text-[13px] text-muted-foreground mt-1">Run the Document Center schema to seed the domains and sections.</p>
          </div>
        )}
      </div>

      {/* Editor modal */}
      {editing && (
        <Modal onClose={() => setEditing(null)} wide>
          <h2 className="text-lg font-bold">{editing === 'new' ? 'New Article' : 'Edit Article'}</h2>
          {formError && <p className="mt-2 text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{formError}</p>}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2 block">
              <span className="text-[12px] font-semibold">Title *</span>
              <input value={form.title} onChange={(e) => {
                const t = e.target.value;
                setForm((f) => ({ ...f, title: t, slug: editing === 'new' ? slugify(t) : f.slug }));
              }} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]" />
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold">Slug *</span>
              <input value={form.slug} onChange={(e) => setForm((f) => ({ ...f, slug: slugify(e.target.value) }))} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px] font-mono" />
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold">Number <span className="font-normal text-muted-foreground">(e.g. 3.8.9.1)</span></span>
              <input value={form.number} onChange={(e) => setForm((f) => ({ ...f, number: e.target.value.trim() }))} placeholder="3.8.9.1" className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px] font-mono" />
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold">Section</span>
              <select value={form.section_id} onChange={(e) => setForm((f) => ({ ...f, section_id: e.target.value }))} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]">
                <option value="">— Unassigned —</option>
                {domains.map((d) => (
                  <optgroup key={d.id} label={`${d.number} · ${d.title}`}>
                    {sectionsFlat.filter(({ section }) => section.domain_id === d.id).map(({ section, depth }) => (
                      <option key={section.id} value={section.id}>
                        {'\u00A0\u00A0'.repeat(depth)}{section.number} · {section.title}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold">Audience</span>
              <select value={form.audience_slug} onChange={(e) => setForm((f) => ({ ...f, audience_slug: e.target.value }))} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]">
                {audiences.map((a) => <option key={a.slug} value={a.slug}>{a.label}</option>)}
              </select>
            </label>
            <div>
              <span className="text-[12px] font-semibold">Type</span>
              <div className="mt-1 flex gap-2">
                {(['article', 'tooltip'] as const).map((t) => (
                  <button key={t} onClick={() => setForm((f) => ({ ...f, content_type: t }))}
                    className={`flex-1 rounded-lg border px-3 py-2 text-[13px] font-semibold cursor-pointer ${form.content_type === t ? 'border-orange-600 bg-orange-50 text-orange-700' : 'border-border text-muted-foreground'}`}>
                    {t === 'article' ? 'Article' : 'Tooltip (inline helper)'}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="text-[12px] font-semibold">Sort</span>
              <input value={form.sort} onChange={(e) => setForm((f) => ({ ...f, sort: e.target.value }))} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]" />
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold">Keywords <span className="font-normal text-muted-foreground">(comma-separated, for search)</span></span>
              <input value={form.keywords} onChange={(e) => setForm((f) => ({ ...f, keywords: e.target.value }))} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]" />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-[12px] font-semibold">Portal link <span className="font-normal text-muted-foreground">(deep link, e.g. /admin/franchise/signup)</span></span>
              <input value={form.portal_link} onChange={(e) => setForm((f) => ({ ...f, portal_link: e.target.value.trim() }))} placeholder="/admin/…" className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px] font-mono" />
            </label>
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold">Body (markdown)</span>
                <button onClick={() => setPreview((p) => !p)} className="text-[12px] font-semibold text-orange-600 cursor-pointer">
                  {preview ? 'Edit' : 'Preview'}
                </button>
              </div>
              {preview ? (
                <div className="mt-1 min-h-[220px] rounded-lg border border-border bg-white p-4">
                  {form.body ? <ReactMarkdown components={md}>{form.body}</ReactMarkdown>
                    : <p className="text-[13px] italic text-muted-foreground">Nothing to preview.</p>}
                </div>
              ) : (
                <textarea value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} rows={12}
                  placeholder="# Heading&#10;&#10;Write the article in markdown…"
                  className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px] font-mono leading-relaxed" />
              )}
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => setEditing(null)} className="px-4 py-2 border border-border rounded-lg text-[13px] font-semibold cursor-pointer">Cancel</button>
            <button onClick={save} disabled={saving} className="px-5 py-2 bg-orange-600 text-white rounded-lg text-[13px] font-semibold hover:bg-orange-700 disabled:opacity-50 cursor-pointer">
              {saving ? 'Saving…' : editing === 'new' ? 'Create Draft' : 'Save Draft'}
            </button>
          </div>
        </Modal>
      )}

      {/* Publish modal */}
      {publishFor && (
        <Modal onClose={() => { setPublishFor(null); setChangeNote(''); setFormError(''); }}>
          <h2 className="text-lg font-bold flex items-center gap-2"><Rocket className="size-5 text-green-700" /> Publish “{publishFor.title}”</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Publishing makes this article live on the public Document Center and records a new version in history.
          </p>
          {formError && <p className="mt-2 text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{formError}</p>}
          <label className="block mt-4">
            <span className="text-[12px] font-semibold">Change note <span className="font-normal text-muted-foreground">(stored with the version)</span></span>
            <textarea value={changeNote} onChange={(e) => setChangeNote(e.target.value)} rows={3}
              placeholder="What changed in this version?"
              className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]" />
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => { setPublishFor(null); setChangeNote(''); }} className="px-4 py-2 border border-border rounded-lg text-[13px] font-semibold cursor-pointer">Cancel</button>
            <button onClick={publish} disabled={saving} className="px-5 py-2 bg-green-700 text-white rounded-lg text-[13px] font-semibold hover:bg-green-800 disabled:opacity-50 cursor-pointer">
              {saving ? 'Publishing…' : 'Publish'}
            </button>
          </div>
        </Modal>
      )}

      {/* Versions drawer */}
      {versionsFor && (
        <Modal onClose={() => setVersionsFor(null)} wide>
          <h2 className="text-lg font-bold flex items-center gap-2"><History className="size-5" /> Version history — {versionsFor.title}</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Current status: <StatusBadge status={versionsFor.status} /> Restoring a version creates a <b>new draft</b> — history is never rewritten.
          </p>
          {versionsLoading ? (
            <p className="mt-4 text-[13px] text-muted-foreground">Loading versions…</p>
          ) : versions.length === 0 ? (
            <p className="mt-4 text-[13px] text-muted-foreground">No published versions yet. Publish this article to create v1.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {versions.map((v) => (
                <div key={v.id} className="border border-border rounded-xl p-4">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-bold">v{v.version_number}</span>
                    <span className="text-[13px] font-semibold">{v.title}</span>
                    <span className="ml-auto text-[12px] text-muted-foreground">
                      {new Date(v.published_at).toLocaleString()}{v.published_by ? ` · ${v.published_by}` : ''}
                    </span>
                    <button onClick={() => restore(v)} title="Restore as new draft"
                      className="flex items-center gap-1 px-3 py-1.5 border border-border rounded-lg text-[12px] font-semibold hover:bg-muted cursor-pointer">
                      <RotateCcw className="size-3.5" /> Restore as draft
                    </button>
                  </div>
                  {v.change_note && <p className="mt-1.5 text-[12.5px] italic text-muted-foreground">“{v.change_note}”</p>}
                  {v.body && (
                    <details className="mt-2">
                      <summary className="text-[12px] font-semibold text-orange-600 cursor-pointer">View body</summary>
                      <div className="mt-1 rounded-lg bg-muted/40 p-3 max-h-64 overflow-y-auto">
                        <ReactMarkdown components={md}>{v.body}</ReactMarkdown>
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="mt-5 flex justify-end">
            <button onClick={() => setVersionsFor(null)} className="px-4 py-2 border border-border rounded-lg text-[13px] font-semibold cursor-pointer">Close</button>
          </div>
        </Modal>
      )}

      {/* New section modal */}
      {sectionModal && (
        <Modal onClose={() => { setSectionModal(false); setFormError(''); }}>
          <h2 className="text-lg font-bold flex items-center gap-2"><FolderPlus className="size-5" /> New Section</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">Add a section under a domain — optionally nested under a parent section.</p>
          {formError && <p className="mt-2 text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{formError}</p>}
          <div className="mt-4 grid gap-4">
            <label className="block">
              <span className="text-[12px] font-semibold">Domain *</span>
              <select value={sectionForm.domain_id} onChange={(e) => setSectionForm((f) => ({ ...f, domain_id: e.target.value, parent_id: '' }))} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]">
                <option value="">— Select —</option>
                {domains.map((d) => <option key={d.id} value={d.id}>{d.number} · {d.title}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold">Parent section <span className="font-normal text-muted-foreground">(leave empty for a top-level section)</span></span>
              <select value={sectionForm.parent_id} onChange={(e) => setSectionForm((f) => ({ ...f, parent_id: e.target.value }))} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]">
                <option value="">— Top-level —</option>
                {sectionsFlat.filter(({ section }) => !sectionForm.domain_id || section.domain_id === sectionForm.domain_id).map(({ section, depth }) => (
                  <option key={section.id} value={section.id}>
                    {'\u00A0\u00A0'.repeat(depth)}{section.number} · {section.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="block">
                <span className="text-[12px] font-semibold">Number *</span>
                <input value={sectionForm.number} onChange={(e) => setSectionForm((f) => ({ ...f, number: e.target.value.trim() }))} placeholder="3.8.14" className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px] font-mono" />
              </label>
              <label className="block">
                <span className="text-[12px] font-semibold">Slug</span>
                <input value={sectionForm.slug} onChange={(e) => setSectionForm((f) => ({ ...f, slug: slugify(e.target.value) }))} placeholder="auto from title" className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px] font-mono" />
              </label>
            </div>
            <label className="block">
              <span className="text-[12px] font-semibold">Title *</span>
              <input value={sectionForm.title} onChange={(e) => {
                const t = e.target.value;
                setSectionForm((f) => ({ ...f, title: t, slug: f.slug || slugify(t) }));
              }} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]" />
            </label>
            <label className="block">
              <span className="text-[12px] font-semibold">Description</span>
              <textarea value={sectionForm.description} onChange={(e) => setSectionForm((f) => ({ ...f, description: e.target.value }))} rows={2} className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-[13px]" />
            </label>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => { setSectionModal(false); setFormError(''); }} className="px-4 py-2 border border-border rounded-lg text-[13px] font-semibold cursor-pointer">Cancel</button>
            <button onClick={saveSection} disabled={saving} className="px-5 py-2 bg-orange-600 text-white rounded-lg text-[13px] font-semibold hover:bg-orange-700 disabled:opacity-50 cursor-pointer">
              {saving ? 'Creating…' : 'Create Section'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function countNodeArticles(node: { articles: Article[]; children: any[] }): number {
  return node.articles.length + node.children.reduce((n: number, c: any) => n + countNodeArticles(c), 0);
}

// Recursive admin tree row: section → child sections → articles.
function AdminSectionNode({ node, depth, expanded, toggle, audiences, previewUrl, onPublish, onVersions, onEdit }: {
  node: { section: Section; children: any[]; articles: Article[] };
  depth: number;
  expanded: Set<string>;
  toggle: (key: string) => void;
  audiences: Audience[];
  previewUrl: (a: Article) => string | null;
  onPublish: (a: Article) => void;
  onVersions: (a: Article) => void;
  onEdit: (a: Article) => void;
}) {
  const { section, children, articles } = node;
  const open = expanded.has(`s:${section.id}`);
  const pad = 36 + depth * 18;
  return (
    <div>
      <button onClick={() => toggle(`s:${section.id}`)}
        className="flex w-full items-center gap-2 px-5 py-2.5 hover:bg-muted/50 text-left cursor-pointer"
        style={{ paddingLeft: pad }}>
        {open ? <ChevronDown className="size-3.5 text-muted-foreground" /> : <ChevronRight className="size-3.5 text-muted-foreground" />}
        <span className="text-[12px] text-muted-foreground">{section.number}</span>
        <span className="text-[13.5px] font-semibold">{section.title}</span>
        <span className="ml-auto text-[12px] text-muted-foreground">{countNodeArticles(node)}</span>
      </button>
      {open && (
        <div className="bg-muted/30">
          {children.map((c: any) => (
            <AdminSectionNode key={c.section.id} node={c} depth={depth + 1} expanded={expanded}
              toggle={toggle} audiences={audiences} previewUrl={previewUrl}
              onPublish={onPublish} onVersions={onVersions} onEdit={onEdit} />
          ))}
          {articles.length === 0 && children.length === 0 && (
            <p className="px-5 py-3 text-[12.5px] text-muted-foreground" style={{ paddingLeft: pad + 24 }}>
              No articles in this section yet.
            </p>
          )}
          {articles.map((a) => {
            const url = previewUrl(a);
            return (
              <div key={a.id} className="flex items-center gap-2 px-5 py-2 border-t border-border/60 hover:bg-muted/50"
                style={{ paddingLeft: pad + 24 }}>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium truncate">
                    {a.number && <span className="text-muted-foreground mr-1.5">{a.number}</span>}{a.title}
                  </p>
                  <p className="text-[11.5px] text-muted-foreground truncate">
                    /{a.slug} · {audiences.find((x) => x.slug === a.audience_slug)?.label || a.audience_slug}
                  </p>
                </div>
                <StatusBadge status={a.status} />
                <TypeBadge t={a.content_type} />
                <div className="flex items-center gap-1 ml-1">
                  {a.status === 'draft' && (
                    <button onClick={() => onPublish(a)} title="Publish"
                      className="p-1.5 rounded-md hover:bg-green-100 text-green-700 cursor-pointer"><Rocket className="size-4" /></button>
                  )}
                  {url && a.status === 'published' && (
                    <Link href={url} target="_blank" title="View live"
                      className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"><Eye className="size-4" /></Link>
                  )}
                  <button onClick={() => onVersions(a)} title="Version history"
                    className="p-1.5 rounded-md hover:bg-muted text-muted-foreground cursor-pointer"><History className="size-4" /></button>
                  <button onClick={() => onEdit(a)} title="Edit"
                    className="p-1.5 rounded-md hover:bg-muted text-muted-foreground cursor-pointer"><Pencil className="size-4" /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Modal({ children, onClose, wide }: { children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div
        className={`my-8 w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-xl bg-card border border-border p-6 shadow-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-end -mt-2 -mr-2">
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-muted text-muted-foreground cursor-pointer" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
