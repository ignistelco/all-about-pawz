'use client';

// Template Builder (Franchise Management Portal, 2026-10-17) — the
// admin authors website templates here. A template is a small WEBSITE:
// an ordered set of pages (6–10 for a franchise site), each page an
// ordered list of content blocks from the site's section vocabulary
// (multi-page model: migration 20261145). Templates are data
// (public.site_templates via /api/admin/website/templates/custom),
// rendered on tenant sites by the generic composition renderer: the
// 'home' page at the tenant's root, the 'book' page as their booking
// landing, every other page at /<slug> on their domain. Only PUBLISHED
// templates can be assigned (master assignment above, or a franchise
// owner's own My Website picker); drafts are the workbench.

import { useCallback, useEffect, useState } from 'react';
import { Hammer, Plus, Trash2, ArrowUp, ArrowDown, FilePlus2 } from 'lucide-react';

type Block = { block: string; eyebrow?: string; heading?: string; body?: string };
type Page = { slug: string; title: string; blocks: Block[] };
type CustomTemplate = {
  id: string; key: string; name: string; description: string | null;
  blocks: Block[]; pages?: Page[] | null; status: 'draft' | 'published';
};

const BLOCK_LABELS: Record<string, string> = {
  hero: 'Hero',
  services: 'Services band',
  difference: 'Pawzitive Difference',
  testimonial: 'Testimonial',
  pawzsly: 'Pawzsly tele-triage banner',
  gallery: 'Gallery',
  booking: 'Booking entries',
  contact: 'Contact',
  cta: 'Call to action',
};
const BLOCK_TYPES = Object.keys(BLOCK_LABELS);

const inputCls = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px]';
const labelCls = 'block text-[11px] font-medium uppercase tracking-wide text-muted-foreground';

/** The starter website for a new template — six pages a grooming
 *  franchise can launch with; the admin renames, reorders, extends. */
function starterPages(): Page[] {
  return [
    { slug: 'home', title: 'Home', blocks: [{ block: 'hero' }, { block: 'services' }, { block: 'booking' }, { block: 'contact' }] },
    { slug: 'book', title: 'Book', blocks: [{ block: 'hero' }, { block: 'booking' }, { block: 'contact' }] },
    { slug: 'meet-the-team', title: 'Meet the Team', blocks: [{ block: 'hero' }, { block: 'difference' }, { block: 'testimonial' }] },
    { slug: 'reviews', title: 'Reviews', blocks: [{ block: 'hero' }, { block: 'testimonial' }, { block: 'gallery' }] },
    { slug: 'visit-us', title: 'Visit Us', blocks: [{ block: 'hero' }, { block: 'contact' }, { block: 'cta' }] },
    { slug: 'questions', title: 'Questions', blocks: [{ block: 'hero' }, { block: 'difference' }, { block: 'cta' }] },
  ];
}

export default function TemplateBuilder() {
  const [templates, setTemplates] = useState<CustomTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  // Editor state (id null = creating)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [pages, setPages] = useState<Page[]>([]);
  const [activePage, setActivePage] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/website/templates/custom');
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
      setTemplates(j.data || []);
      setError('');
    } catch (e: any) {
      setError(e.message || 'Failed to load custom templates');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const startNew = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setStatus('draft');
    setPages(starterPages());
    setActivePage(0);
    setEditorOpen(true);
  };

  const startEdit = (t: CustomTemplate) => {
    setEditingId(t.id);
    setName(t.name);
    setDescription(t.description || '');
    setStatus(t.status);
    // A legacy single-composition template opens as its home page; the
    // other surfaces keep the mirrored composition until the admin
    // authors them as pages of their own.
    setPages(
      Array.isArray(t.pages) && t.pages.length > 0
        ? t.pages
        : [{ slug: 'home', title: 'Home', blocks: Array.isArray(t.blocks) ? t.blocks : [] }],
    );
    setActivePage(0);
    setEditorOpen(true);
  };

  const save = async () => {
    setBusy('save');
    setError('');
    try {
      const payload = { name, description: description || null, pages, status };
      const r = editingId
        ? await fetch('/api/admin/website/templates/custom', {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: editingId, ...payload }),
          })
        : await fetch('/api/admin/website/templates/custom', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Save failed (${r.status})`);
      setNotice(editingId ? `Template “${j.data.name}” saved.` : `Template “${j.data.name}” created (key: ${j.data.key}).`);
      setEditorOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message || 'Save failed');
    } finally {
      setBusy('');
    }
  };

  const remove = async (t: CustomTemplate) => {
    if (!window.confirm(`Delete template “${t.name}”? Tenants using it fall back to the House template.`)) return;
    setBusy(t.id);
    try {
      const r = await fetch('/api/admin/website/templates/custom', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: t.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Delete failed (${r.status})`);
      setNotice(`Template “${t.name}” deleted.`);
      await load();
    } catch (e: any) {
      setError(e.message || 'Delete failed');
    } finally {
      setBusy('');
    }
  };

  // ── Page operations ──────────────────────────────────────────────
  const setPageField = (i: number, field: 'slug' | 'title', v: string) => {
    const next = [...pages];
    next[i] = { ...next[i], [field]: v };
    setPages(next);
  };
  const movePage = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= pages.length) return;
    const next = [...pages];
    [next[i], next[j]] = [next[j], next[i]];
    setPages(next);
    setActivePage(j);
  };
  const addPage = () => {
    if (pages.length >= 12) return;
    let slug = 'new-page';
    let n = 2;
    while (pages.some((p) => p.slug === slug)) slug = `new-page-${n++}`;
    setPages([...pages, { slug, title: 'New page', blocks: [{ block: 'hero' }, { block: 'cta' }] }]);
    setActivePage(pages.length);
  };
  const removePage = (i: number) => {
    if (pages.length <= 1) return;
    setPages(pages.filter((_, x) => x !== i));
    setActivePage(Math.max(0, i - 1));
  };

  // ── Block operations (on the active page) ────────────────────────
  const pageBlocks = pages[activePage]?.blocks ?? [];
  const setPageBlocks = (blocks: Block[]) => {
    const next = [...pages];
    if (!next[activePage]) return;
    next[activePage] = { ...next[activePage], blocks };
    setPages(next);
  };
  const moveBlock = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= pageBlocks.length) return;
    const next = [...pageBlocks];
    [next[i], next[j]] = [next[j], next[i]];
    setPageBlocks(next);
  };
  const setBlockField = (i: number, field: 'eyebrow' | 'heading' | 'body', v: string) => {
    const next = [...pageBlocks];
    next[i] = { ...next[i], [field]: v };
    setPageBlocks(next);
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Hammer className="size-4" /> Template Builder — custom templates ({templates.length})
        </h2>
        <button type="button" onClick={startNew}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[13px] font-medium text-primary-foreground hover:bg-primary/90">
          <Plus className="size-4" /> New template
        </button>
      </div>
      <p className="text-[13px] text-muted-foreground">
        A template is a small website: an ordered set of pages, each composed from the site&rsquo;s section
        blocks and rendered from the tenant&rsquo;s own brand settings. The <span className="font-mono">home</span> page
        is the site&rsquo;s front page and <span className="font-mono">book</span> its booking landing; every other page
        lives at its slug on the tenant&rsquo;s domain. Publish a template to make it assignable — here, and in a
        franchise owner&rsquo;s My Website picker. Commerce blocks do not exist in the vocabulary: the
        shop is a master-tenant offering.
      </p>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">{notice}</div>}

      {loading ? (
        <p className="text-[13px] text-muted-foreground">Loading custom templates…</p>
      ) : templates.length === 0 && !editorOpen ? (
        <p className="text-[13px] text-muted-foreground">No custom templates yet — the library above is the built-in code templates.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {templates.map((t) => (
            <div key={t.id} className="rounded-xl border border-border bg-card p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-semibold text-foreground">{t.name}</span>
                <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${t.status === 'published' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-muted text-muted-foreground'}`}>
                  {t.status}
                </span>
              </div>
              <p className="text-[13px] text-muted-foreground">{t.description || 'No description.'}</p>
              <p className="text-[12px] text-muted-foreground">
                Key <span className="font-mono">{t.key}</span> ·{' '}
                {Array.isArray(t.pages) && t.pages.length > 0
                  ? `${t.pages.length} pages: ${t.pages.map((p) => p.title).join(' · ')}`
                  : (t.blocks || []).map((b) => BLOCK_LABELS[b.block] || b.block).join(' → ') || 'no blocks'}
              </p>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => startEdit(t)}
                  className="rounded-lg border border-border px-3 py-1.5 text-[12px] font-medium text-foreground hover:bg-muted/50">
                  Edit
                </button>
                <button type="button" disabled={busy === t.id} onClick={() => remove(t)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-[12px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
                  <Trash2 className="size-3.5" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editorOpen && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <h3 className="text-sm font-semibold text-foreground">{editingId ? 'Edit template' : 'New template'}</h3>
          <div className="grid gap-4 md:grid-cols-3">
            <div><label className={labelCls}>Name</label><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Boutique Groomer" /></div>
            <div><label className={labelCls}>Description</label><input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who this template is for" /></div>
            <div>
              <label className={labelCls}>Status</label>
              <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as 'draft' | 'published')}>
                <option value="draft">Draft (not assignable)</option>
                <option value="published">Published (assignable)</option>
              </select>
            </div>
          </div>

          {/* Pages */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className={labelCls}>Pages, in order ({pages.length})</label>
              <button type="button" onClick={addPage} disabled={pages.length >= 12}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[12px] font-medium text-foreground hover:bg-muted/50 disabled:opacity-50">
                <FilePlus2 className="size-3.5" /> Add page
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {pages.map((p, i) => (
                <span key={i} className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 ${i === activePage ? 'border-primary bg-primary/5' : 'border-border'}`}>
                  <button type="button" onClick={() => setActivePage(i)} className="text-[12px] font-medium text-foreground">
                    {i + 1}. {p.title || p.slug} <span className="font-mono text-muted-foreground">/{p.slug === 'home' ? '' : p.slug}</span>
                  </button>
                  <button type="button" aria-label="Move page earlier" onClick={() => movePage(i, -1)} className="rounded p-0.5 hover:bg-muted/60"><ArrowUp className="size-3" /></button>
                  <button type="button" aria-label="Move page later" onClick={() => movePage(i, 1)} className="rounded p-0.5 hover:bg-muted/60"><ArrowDown className="size-3" /></button>
                  <button type="button" aria-label="Remove page" disabled={pages.length <= 1} onClick={() => removePage(i)} className="rounded p-0.5 text-red-700 hover:bg-red-50 disabled:opacity-40"><Trash2 className="size-3" /></button>
                </span>
              ))}
            </div>
            {pages[activePage] && (
              <div className="grid gap-3 md:grid-cols-2 rounded-lg border border-border p-3">
                <div>
                  <label className={labelCls}>Page title</label>
                  <input className={inputCls} value={pages[activePage].title} onChange={(e) => setPageField(activePage, 'title', e.target.value)} placeholder="e.g. Meet the Team" />
                </div>
                <div>
                  <label className={labelCls}>Page slug (lowercase, hyphens; home + book are the structural pages)</label>
                  <input className={inputCls} value={pages[activePage].slug} onChange={(e) => setPageField(activePage, 'slug', e.target.value)} placeholder="e.g. meet-the-team" />
                </div>
              </div>
            )}
          </div>

          {/* Blocks of the active page */}
          <div className="space-y-2">
            <label className={labelCls}>Blocks of “{pages[activePage]?.title || 'page'}”, in order</label>
            {pageBlocks.map((b, i) => (
              <div key={i} className="rounded-lg border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-foreground">{i + 1}. {BLOCK_LABELS[b.block] || b.block}</span>
                  <span className="flex gap-1">
                    <button type="button" aria-label="Move up" onClick={() => moveBlock(i, -1)} className="rounded border border-border p-1 hover:bg-muted/50"><ArrowUp className="size-3.5" /></button>
                    <button type="button" aria-label="Move down" onClick={() => moveBlock(i, 1)} className="rounded border border-border p-1 hover:bg-muted/50"><ArrowDown className="size-3.5" /></button>
                    <button type="button" aria-label="Remove block" onClick={() => setPageBlocks(pageBlocks.filter((_, x) => x !== i))} className="rounded border border-red-200 p-1 text-red-700 hover:bg-red-50"><Trash2 className="size-3.5" /></button>
                  </span>
                </div>
                <div className="grid gap-2 md:grid-cols-3">
                  <input className={inputCls} placeholder="Eyebrow (optional)" value={b.eyebrow || ''} onChange={(e) => setBlockField(i, 'eyebrow', e.target.value)} />
                  <input className={inputCls} placeholder="Heading (optional)" value={b.heading || ''} onChange={(e) => setBlockField(i, 'heading', e.target.value)} />
                  <input className={inputCls} placeholder="Body copy (optional)" value={b.body || ''} onChange={(e) => setBlockField(i, 'body', e.target.value)} />
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <select id="add-block-type" className="rounded-lg border border-border bg-background px-2 py-2 text-[13px]" defaultValue="hero">
                {BLOCK_TYPES.map((bt) => <option key={bt} value={bt}>{BLOCK_LABELS[bt]}</option>)}
              </select>
              <button type="button"
                onClick={() => {
                  const sel = document.getElementById('add-block-type') as HTMLSelectElement | null;
                  if (sel) setPageBlocks([...pageBlocks, { block: sel.value }]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-[13px] font-medium text-foreground hover:bg-muted/50">
                <Plus className="size-4" /> Add block
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <button type="button" disabled={busy === 'save' || !name.trim()} onClick={save}
              className="rounded-lg bg-primary px-3 py-2 text-[13px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              {busy === 'save' ? 'Saving…' : editingId ? 'Save template' : 'Create template'}
            </button>
            <button type="button" onClick={() => setEditorOpen(false)}
              className="rounded-lg border border-border px-3 py-2 text-[13px] font-medium text-foreground hover:bg-muted/50">
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
