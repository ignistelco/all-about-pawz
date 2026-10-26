'use client';

// "My Website" (S6) — the signed-in tenant's own website surface: brand
// identity (its tenants columns), site settings (its cms_global_content
// rows), template choice (among the master-approved registry), and its
// own banners / galleries / navigation rows. Everything saves through
// /api/admin/my-website, which binds the tenant from the session — this
// page never sends a tenant id.

import { useCallback, useEffect, useState } from 'react';
import { Globe, Plus, Trash2 } from 'lucide-react';
import WordPressConnect from './wordpress-connect';

type SiteTemplate = {
  key: string; name: string; description: string; surfaces: string[];
  pages?: { slug: string; title: string }[];
};
type Banner = {
  id: string; name: string; banner_type: string; headline: string | null; subheadline: string | null;
  body: string | null; image_url: string | null; cta_label: string | null; cta_url: string | null;
  placement: string; sort_order: number; is_active: boolean; dismissible: boolean;
};
type Gallery = {
  id: string; name: string; slug: string; description: string | null; gallery_type: string;
  is_published: boolean; sort_order: number; item_count: number;
};
type NavRow = {
  id: string; menu_key: string; label: string; url: string | null; sort_order: number;
  opens_new_tab: boolean; icon: string | null; visibility: string; is_active: boolean;
};
type MyWebsiteData = {
  tenant: { id: string; name: string; slug: string; tenant_type: string | null };
  brand: Record<string, any>;
  templateKey: string | null;
  templates: SiteTemplate[];
  settings: Record<string, string>;
  banners: Banner[];
  galleries: Gallery[];
  navigation: NavRow[];
};

const BRAND_FIELDS: { key: string; label: string; placeholder?: string }[] = [
  { key: 'logo_url', label: 'Logo URL' },
  { key: 'logo_dark_url', label: 'Logo URL (dark)' },
  { key: 'favicon_url', label: 'Favicon URL' },
  { key: 'primary_color', label: 'Primary color', placeholder: '#1a7f4b' },
  { key: 'secondary_color', label: 'Secondary color' },
  { key: 'accent_color', label: 'Accent color' },
  { key: 'brand_font', label: 'Brand font' },
  { key: 'support_email', label: 'Support email' },
  { key: 'support_phone', label: 'Support phone' },
  { key: 'website_url', label: 'Website URL' },
  { key: 'custom_domain', label: 'Custom domain' },
  { key: 'primary_domain', label: 'Primary domain' },
];

const STANDARD_SETTING_KEYS = [
  'phone', 'email', 'addressLine1', 'addressLine2', 'city', 'state', 'postalCode',
  'facebook', 'instagram', 'twitter', 'youtube', 'tiktok',
];

const inputCls = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px]';
const labelCls = 'block text-[12px] font-medium text-muted-foreground mb-1';
const saveBtnCls = 'px-4 py-2 border border-border bg-card text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 rounded-lg text-[13px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer';

export default function MyWebsitePage() {
  const [data, setData] = useState<MyWebsiteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  const [brand, setBrand] = useState<Record<string, string>>({});
  const [socialLinks, setSocialLinks] = useState('');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [newKey, setNewKey] = useState('');
  const [newKeyValue, setNewKeyValue] = useState('');

  const [bannerDraft, setBannerDraft] = useState<Record<string, string>>({ name: '', headline: '', placement: 'home', cta_label: '', cta_url: '', image_url: '' });
  const [galleryDraft, setGalleryDraft] = useState<Record<string, string>>({ name: '', slug: '', description: '', gallery_type: 'general' });
  const [navDraft, setNavDraft] = useState<Record<string, string>>({ label: '', url: '', menu_key: 'primary' });
  const [bannerEditId, setBannerEditId] = useState<string | null>(null);
  const [galleryEditId, setGalleryEditId] = useState<string | null>(null);
  const [navEditId, setNavEditId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/my-website');
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
      setData(j);
      const b: Record<string, string> = {};
      for (const f of BRAND_FIELDS) b[f.key] = j.brand?.[f.key] ?? '';
      setBrand(b);
      setSocialLinks(JSON.stringify(j.brand?.social_links || {}, null, 2));
      setSettings(j.settings || {});
      setError('');
    } catch (e: any) {
      setError(e.message || 'Failed to load My Website');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const patch = async (section: string, payload: Record<string, any>, okMsg: string) => {
    setBusy(section);
    setError('');
    setNotice('');
    try {
      const r = await fetch('/api/admin/my-website', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Save failed (${r.status})`);
      setNotice(okMsg);
      await load();
    } catch (e: any) {
      setError(e.message || 'Save failed');
    } finally {
      setBusy('');
    }
  };

  const saveBrand = () => {
    let social: any;
    try {
      social = socialLinks.trim() ? JSON.parse(socialLinks) : {};
    } catch {
      setError('Social links must be valid JSON (an object of network → URL).');
      return;
    }
    const out: Record<string, string | null> = {};
    for (const f of BRAND_FIELDS) out[f.key] = brand[f.key]?.trim() ? brand[f.key].trim() : null;
    patch('brand', { brand: { ...out, social_links: social } }, 'Brand identity saved — it applies to your site only.');
  };

  const saveSettings = () => {
    const out: Record<string, string> = { ...settings };
    if (newKey.trim()) out[newKey.trim()] = newKeyValue;
    patch('settings', { settings: out }, 'Site settings saved for your tenant.');
  };

  if (loading) return <div className="p-6 text-[13px] text-muted-foreground">Loading My Website…</div>;
  if (!data) return <div className="p-6"><div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error || 'My Website could not be loaded.'}</div></div>;

  const currentTemplateKey = data.templateKey || 'house';
  const settingKeys = [...new Set([...Object.keys(settings), ...STANDARD_SETTING_KEYS])].sort();

  return (
    <div className="p-6 space-y-8 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Globe className="size-6" /> My Website
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          {data.tenant.name} ({data.tenant.slug}) — everything here edits your tenant&rsquo;s site only.
        </p>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">{notice}</div>}

      {/* ── Brand identity ─────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Brand identity</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {BRAND_FIELDS.map((f) => (
            <div key={f.key}>
              <label className={labelCls}>{f.label}</label>
              <input className={inputCls} placeholder={f.placeholder || ''} value={brand[f.key] ?? ''}
                onChange={(e) => setBrand((p) => ({ ...p, [f.key]: e.target.value }))} />
            </div>
          ))}
        </div>
        <div>
          <label className={labelCls}>Social links (JSON object: network → URL)</label>
          <textarea className={inputCls} rows={3} value={socialLinks} onChange={(e) => setSocialLinks(e.target.value)} />
        </div>
        <button className={saveBtnCls} disabled={busy === 'brand'} onClick={saveBrand}>
          {busy === 'brand' ? 'Saving…' : 'Save brand identity'}
        </button>
      </section>

      {/* ── Template ───────────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Website template</h2>
        <p className="text-[13px] text-muted-foreground">Choose among the master-approved templates.</p>
        <div className="grid gap-4 md:grid-cols-2">
          {data.templates.map((t) => {
            const isCurrent = t.key === currentTemplateKey;
            return (
              <button key={t.key} type="button" disabled={isCurrent || busy === 'template'}
                onClick={() => patch('template', { templateKey: t.key }, `Template set to “${t.name}”.`)}
                className={`text-left rounded-xl border p-4 space-y-2 ${isCurrent ? 'border-emerald-500 bg-emerald-50/50' : 'border-border bg-card hover:bg-muted/40 cursor-pointer'}`}>
                <span className="flex items-center justify-between">
                  <span className="text-[15px] font-semibold text-foreground">{t.name}</span>
                  {isCurrent
                    ? <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white">Current</span>
                    : <span className="text-[11px] font-mono text-muted-foreground">{t.key}</span>}
                </span>
                <span className="block text-[13px] text-muted-foreground">{t.description}</span>
                <span className="block text-[11px] text-muted-foreground">Surfaces: {t.surfaces.join(', ')}</span>
                {t.pages && t.pages.length > 0 && (
                  <span className="block border-t border-border/60 pt-2 text-[12px] text-muted-foreground">
                    <span className="font-medium text-foreground">{isCurrent ? 'Your pages on your site:' : 'Pages in this template:'}</span>
                    {t.pages.map((p) => (
                      <span key={p.slug} className="mt-1 flex items-baseline justify-between gap-2">
                        <span className="text-foreground">{p.title}</span>
                        <span className="font-mono text-[11px]">{p.slug === 'home' ? '/' : `/${p.slug}`}</span>
                      </span>
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Website source: template or WordPress ─────────────────── */}
      <WordPressConnect />

      {/* ── Site settings ──────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Site settings, hours, contact &amp; social</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {settingKeys.map((k) => (
            <div key={k}>
              <label className={labelCls}>{k}</label>
              <input className={inputCls} value={settings[k] ?? ''}
                onChange={(e) => setSettings((p) => ({ ...p, [k]: e.target.value }))} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-56">
            <label className={labelCls}>Add a setting key (e.g. hoursMonday)</label>
            <input className={inputCls} value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="hoursMonday" />
          </div>
          <div className="w-56">
            <label className={labelCls}>Value</label>
            <input className={inputCls} value={newKeyValue} onChange={(e) => setNewKeyValue(e.target.value)} placeholder="9am – 5pm" />
          </div>
        </div>
        <button className={saveBtnCls} disabled={busy === 'settings'} onClick={saveSettings}>
          {busy === 'settings' ? 'Saving…' : 'Save site settings'}
        </button>
      </section>

      {/* ── Banners ────────────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Banners ({data.banners.length})</h2>
        {data.banners.length === 0 && <p className="text-[13px] text-muted-foreground">No banners yet for your tenant.</p>}
        <div className="space-y-2">
          {data.banners.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-3">
              <span className="text-[13px] font-medium text-foreground">{b.name}</span>
              <span className="text-[12px] text-muted-foreground">{b.headline || '—'} · {b.placement} · {b.is_active ? 'active' : 'inactive'}</span>
              <span className="ml-auto flex gap-2">
                <button type="button" className="text-[12px] font-semibold text-foreground underline"
                  onClick={() => { setBannerEditId(b.id); setBannerDraft({ name: b.name, headline: b.headline || '', placement: b.placement, cta_label: b.cta_label || '', cta_url: b.cta_url || '', image_url: b.image_url || '' }); }}>
                  Edit
                </button>
                <button type="button" className="text-[12px] font-semibold text-foreground underline"
                  onClick={() => patch('banners', { banners: { action: 'update', id: b.id, row: { ...b, is_active: !b.is_active } } }, b.is_active ? 'Banner deactivated.' : 'Banner activated.')}>
                  {b.is_active ? 'Deactivate' : 'Activate'}
                </button>
                <button type="button" className="text-[12px] font-semibold text-red-600 flex items-center gap-1"
                  onClick={() => { if (window.confirm(`Delete banner “${b.name}”?`)) patch('banners', { banners: { action: 'delete', id: b.id } }, 'Banner deleted.'); }}>
                  <Trash2 className="size-3.5" /> Delete
                </button>
              </span>
            </div>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-3 rounded-xl border border-dashed border-border p-4">
          {(['name', 'headline', 'image_url', 'cta_label', 'cta_url'] as const).map((k) => (
            <div key={k}>
              <label className={labelCls}>{k.replace(/_/g, ' ')}</label>
              <input className={inputCls} value={bannerDraft[k]} onChange={(e) => setBannerDraft((p) => ({ ...p, [k]: e.target.value }))} />
            </div>
          ))}
          <div>
            <label className={labelCls}>placement</label>
            <select className={inputCls} value={bannerDraft.placement} onChange={(e) => setBannerDraft((p) => ({ ...p, placement: e.target.value }))}>
              {['home', 'all_pages', 'services', 'booking', 'portal', 'custom'].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button type="button" className={saveBtnCls} disabled={busy === 'banners' || !bannerDraft.name.trim()}
              onClick={() => {
                if (bannerEditId) {
                  patch('banners', { banners: { action: 'update', id: bannerEditId, row: { ...bannerDraft, banner_type: 'promo_bar' } } }, 'Banner updated.');
                  setBannerEditId(null);
                } else {
                  patch('banners', { banners: { action: 'create', row: { ...bannerDraft, banner_type: 'promo_bar' } } }, 'Banner created.');
                }
              }}>
              <Plus className="size-4 inline" /> {bannerEditId ? 'Save banner changes' : 'Add banner'}
            </button>
            {bannerEditId && (
              <button type="button" className="text-[12px] font-semibold underline" onClick={() => { setBannerEditId(null); setBannerDraft({ name: '', headline: '', placement: 'home', cta_label: '', cta_url: '', image_url: '' }); }}>Cancel edit</button>
            )}
          </div>
        </div>
      </section>

      {/* ── Galleries ──────────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Galleries ({data.galleries.length})</h2>
        {data.galleries.length === 0 && <p className="text-[13px] text-muted-foreground">No galleries yet for your tenant.</p>}
        <div className="space-y-2">
          {data.galleries.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-3">
              <span className="text-[13px] font-medium text-foreground">{g.name}</span>
              <span className="text-[12px] text-muted-foreground">{g.slug} · {g.gallery_type} · {g.item_count} items · {g.is_published ? 'published' : 'draft'}</span>
              <span className="ml-auto flex gap-2">
                <button type="button" className="text-[12px] font-semibold text-foreground underline"
                  onClick={() => { setGalleryEditId(g.id); setGalleryDraft({ name: g.name, slug: g.slug, description: g.description || '', gallery_type: g.gallery_type }); }}>
                  Edit
                </button>
                <button type="button" className="text-[12px] font-semibold text-foreground underline"
                  onClick={() => patch('galleries', { galleries: { action: 'update', id: g.id, row: { ...g, is_published: !g.is_published } } }, g.is_published ? 'Gallery unpublished.' : 'Gallery published.')}>
                  {g.is_published ? 'Unpublish' : 'Publish'}
                </button>
                <button type="button" className="text-[12px] font-semibold text-red-600 flex items-center gap-1"
                  onClick={() => { if (window.confirm(`Delete gallery “${g.name}”?`)) patch('galleries', { galleries: { action: 'delete', id: g.id } }, 'Gallery deleted.'); }}>
                  <Trash2 className="size-3.5" /> Delete
                </button>
              </span>
            </div>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-3 rounded-xl border border-dashed border-border p-4">
          {(['name', 'slug', 'description'] as const).map((k) => (
            <div key={k}>
              <label className={labelCls}>{k}</label>
              <input className={inputCls} value={galleryDraft[k]} onChange={(e) => setGalleryDraft((p) => ({ ...p, [k]: e.target.value }))} />
            </div>
          ))}
          <div>
            <label className={labelCls}>gallery type</label>
            <select className={inputCls} value={galleryDraft.gallery_type} onChange={(e) => setGalleryDraft((p) => ({ ...p, gallery_type: e.target.value }))}>
              {['before_after', 'portfolio', 'facility', 'team', 'general'].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button type="button" className={saveBtnCls} disabled={busy === 'galleries' || !galleryDraft.name.trim()}
              onClick={() => {
                if (galleryEditId) {
                  patch('galleries', { galleries: { action: 'update', id: galleryEditId, row: galleryDraft } }, 'Gallery updated.');
                  setGalleryEditId(null);
                } else {
                  patch('galleries', { galleries: { action: 'create', row: galleryDraft } }, 'Gallery created.');
                }
              }}>
              <Plus className="size-4 inline" /> {galleryEditId ? 'Save gallery changes' : 'Add gallery'}
            </button>
            {galleryEditId && (
              <button type="button" className="text-[12px] font-semibold underline" onClick={() => { setGalleryEditId(null); setGalleryDraft({ name: '', slug: '', description: '', gallery_type: 'general' }); }}>Cancel edit</button>
            )}
          </div>
        </div>
      </section>

      {/* ── Navigation ─────────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Navigation ({data.navigation.length})</h2>
        {data.navigation.length === 0 && <p className="text-[13px] text-muted-foreground">No navigation rows yet for your tenant — the site uses its built-in navigation.</p>}
        <div className="space-y-2">
          {data.navigation.map((n) => (
            <div key={n.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-4 py-3">
              <span className="text-[13px] font-medium text-foreground">{n.label}</span>
              <span className="text-[12px] text-muted-foreground">{n.menu_key} · {n.url || '—'} · {n.is_active ? 'active' : 'inactive'}</span>
              <span className="ml-auto flex gap-2">
                <button type="button" className="text-[12px] font-semibold text-foreground underline"
                  onClick={() => { setNavEditId(n.id); setNavDraft({ label: n.label, url: n.url || '', menu_key: n.menu_key }); }}>
                  Edit
                </button>
                <button type="button" className="text-[12px] font-semibold text-red-600 flex items-center gap-1"
                  onClick={() => { if (window.confirm(`Delete navigation link “${n.label}”?`)) patch('navigation', { navigation: { action: 'delete', id: n.id } }, 'Navigation link deleted.'); }}>
                  <Trash2 className="size-3.5" /> Delete
                </button>
              </span>
            </div>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-3 rounded-xl border border-dashed border-border p-4">
          {(['label', 'url'] as const).map((k) => (
            <div key={k}>
              <label className={labelCls}>{k}</label>
              <input className={inputCls} value={navDraft[k]} onChange={(e) => setNavDraft((p) => ({ ...p, [k]: e.target.value }))} />
            </div>
          ))}
          <div>
            <label className={labelCls}>menu</label>
            <select className={inputCls} value={navDraft.menu_key} onChange={(e) => setNavDraft((p) => ({ ...p, menu_key: e.target.value }))}>
              {['primary', 'footer', 'mobile', 'utility', 'portal'].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button type="button" className={saveBtnCls} disabled={busy === 'navigation' || !navDraft.label.trim() || !navDraft.url.trim()}
              onClick={() => {
                if (navEditId) {
                  patch('navigation', { navigation: { action: 'update', id: navEditId, row: navDraft } }, 'Navigation link updated.');
                  setNavEditId(null);
                } else {
                  patch('navigation', { navigation: { action: 'create', row: navDraft } }, 'Navigation link added.');
                }
              }}>
              <Plus className="size-4 inline" /> {navEditId ? 'Save link changes' : 'Add link'}
            </button>
            {navEditId && (
              <button type="button" className="text-[12px] font-semibold underline" onClick={() => { setNavEditId(null); setNavDraft({ label: '', url: '', menu_key: 'primary' }); }}>Cancel edit</button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
