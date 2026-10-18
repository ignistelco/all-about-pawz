'use client';

// Template Builder (Franchise Management Portal, 2026-10-17) — the
// admin authors website templates here: a name, a description, and an
// ordered list of content blocks from the site's section vocabulary.
// Templates are data (public.site_templates via
// /api/admin/website/templates/custom), rendered on tenant sites by
// the generic composition renderer. Only PUBLISHED templates can be
// assigned (master assignment above, or a franchise owner's own
// My Website picker); drafts are the workbench.

import { useCallback, useEffect, useState } from 'react';
import { Hammer, Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';

type Block = { block: string; eyebrow?: string; heading?: string; body?: string };
type CustomTemplate = {
  id: string; key: string; name: string; description: string | null;
  blocks: Block[]; status: 'draft' | 'published';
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
  const [blocks, setBlocks] = useState<Block[]>([]);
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
    setBlocks([{ block: 'hero' }, { block: 'services' }, { block: 'booking' }, { block: 'contact' }]);
    setEditorOpen(true);
  };

  const startEdit = (t: CustomTemplate) => {
    setEditingId(t.id);
    setName(t.name);
    setDescription(t.description || '');
    setStatus(t.status);
    setBlocks(Array.isArray(t.blocks) ? t.blocks : []);
    setEditorOpen(true);
  };

  const save = async () => {
    setBusy('save');
    setError('');
    try {
      const payload = { name, description: description || null, blocks, status };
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

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    setBlocks(next);
  };

  const setBlockField = (i: number, field: 'eyebrow' | 'heading' | 'body', v: string) => {
    const next = [...blocks];
    next[i] = { ...next[i], [field]: v };
    setBlocks(next);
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
        Templates you build here are composed from the site&rsquo;s section blocks and rendered from the
        tenant&rsquo;s own brand settings. Publish a template to make it assignable — here, and in a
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
                Key <span className="font-mono">{t.key}</span> · {(t.blocks || []).map((b) => BLOCK_LABELS[b.block] || b.block).join(' → ') || 'no blocks'}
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

          <div className="space-y-2">
            <label className={labelCls}>Blocks, in order</label>
            {blocks.map((b, i) => (
              <div key={i} className="rounded-lg border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-foreground">{i + 1}. {BLOCK_LABELS[b.block] || b.block}</span>
                  <span className="flex gap-1">
                    <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="rounded border border-border p-1 hover:bg-muted/50"><ArrowUp className="size-3.5" /></button>
                    <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="rounded border border-border p-1 hover:bg-muted/50"><ArrowDown className="size-3.5" /></button>
                    <button type="button" aria-label="Remove block" onClick={() => setBlocks(blocks.filter((_, x) => x !== i))} className="rounded border border-red-200 p-1 text-red-700 hover:bg-red-50"><Trash2 className="size-3.5" /></button>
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
                  if (sel) setBlocks([...blocks, { block: sel.value }]);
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
