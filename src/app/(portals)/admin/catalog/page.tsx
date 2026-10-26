'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderTree, ShieldCheck, ArrowLeftRight, Scale, Database, Barcode } from 'lucide-react';

// ============================================================================
// G · Catalog Admin — Categories (B3) + D3 return windows / legal minimums.
//
// The canonical category face over public.taxonomy_nodes — the ONE
// category store (Sunny's Working Table Order duplicate map). Counts are
// computed live from the real linkages: items via
// commerce_catalog_items.metadata.taxonomy_node_ids (the storefront's
// own grain), product links via product_taxonomy_nodes, listings via
// seller_listings.category_id. The nodes' stored product_count column
// diverges from every computed count and is never served here.
//
// The parallel category stores (pet_product_categories, categories,
// seller_catalog_categories, commerce_categories) are named below with
// their live counts — they consolidate into taxonomy_nodes under the
// cleanup program; this face never writes them.
// ============================================================================

type NodeRow = {
  id: string;
  parent_id: string | null;
  node_type: string;
  name: string;
  display_name: string | null;
  slug: string;
  path: string;
  depth: number;
  status: string;
  is_gated: boolean;
  counts: { items: number; product_links: number; product_links_primary: number; listings: number };
};

type Approval = {
  seller_id: string;
  seller_name: string;
  node_id: string;
  node_name: string;
  node_path: string;
  status: string;
};

type ConfigEntry = { node_id: string; window_days: number | null; legal_minimum_days: number | null };

type Payload = {
  nodes: NodeRow[];
  totals: { nodes: number; published: number; gated: number };
  approvals: Approval[];
  returns_config: { default_window_days: number | null; categories: ConfigEntry[] };
  sources: { canonical: string; duplicates: Record<string, number>; note: string };
  attributes: { filters: number; values: number; managed_at: string };
  gtin: { skus: number; skus_with_barcode: number; note: string };
};

export default function CatalogCategoriesPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Reassignment panel state
  const [mode, setMode] = useState<'item' | 'listing'>('item');
  const [recordId, setRecordId] = useState('');
  const [toNode, setToNode] = useState('');
  const [reason, setReason] = useState('');

  // D3 config state
  const [defaultWindow, setDefaultWindow] = useState('');
  const [cfgNode, setCfgNode] = useState('');
  const [cfgWindow, setCfgWindow] = useState('');
  const [cfgMinimum, setCfgMinimum] = useState('');

  // G1 GTIN registry state (store: catalog_gtins, API /api/admin/catalog/gtin)
  type GtinItem = { id: string; sku: string; name: string; brand: string | null; gtins: { id: string; gtin: string; gtin_type: string; is_primary: boolean }[] };
  const [gtinItems, setGtinItems] = useState<GtinItem[]>([]);
  const [gtinCounts, setGtinCounts] = useState<{ items: number; assigned: number; unassigned: number; gtins: number } | null>(null);
  const [gtinQ, setGtinQ] = useState('');
  const [gtinFilter, setGtinFilter] = useState<'unassigned' | 'assigned' | 'all'>('unassigned');
  const [gtinInputs, setGtinInputs] = useState<Record<string, string>>({});
  const loadGtins = useCallback(async (q: string, f: string) => {
    try {
      const res = await fetch(`/api/admin/catalog/gtin?q=${encodeURIComponent(q)}&filter=${f}`, { cache: 'no-store' });
      if (res.ok) { const j = await res.json(); setGtinItems(j.items || []); setGtinCounts(j.counts || null); }
    } catch { /* registry unavailable until migration 20261088 is applied */ }
  }, []);
  useEffect(() => { loadGtins(gtinQ, gtinFilter); }, [loadGtins, gtinQ, gtinFilter]);
  async function gtinPost(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/catalog/gtin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Request failed (${res.status})`);
      flash('GTIN saved.'); await loadGtins(gtinQ, gtinFilter);
    } catch (e) { flash(e instanceof Error ? e.message : 'GTIN action failed'); } finally { setBusy(false); }
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/catalog/categories', { cache: 'no-store' });
      if (res.ok) setData(await res.json());
    } catch (e) {
      console.error('Failed to load catalog categories', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/catalog/categories', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Request failed (${res.status})`);
      flash('Saved.');
      await load();
      return j;
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Action failed');
      return null;
    } finally {
      setBusy(false);
    }
  }

  const nodeName = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of data?.nodes ?? []) m.set(n.id, n.name);
    return m;
  }, [data]);

  if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading category tree…</div>;
  if (!data) return <div className="p-6 text-sm text-muted-foreground">Catalog categories unavailable.</div>;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <FolderTree className="h-5 w-5" /> Catalog — Categories
        </h1>
        <p className="text-[13px] mt-1">
          <a href="/admin/media" className="underline underline-offset-2 font-medium">Media library</a>
          <span className="text-muted-foreground"> — browse, copy, and delete the images every editor uploads.</span>
          {' · '}
          <a href="/admin/catalog/bundles" className="underline underline-offset-2 font-medium">Bundles &amp; variant groups</a>
          <span className="text-muted-foreground"> — bundle definitions and the variants&rsquo; international layer.</span>
        </p>
        <p className="text-sm text-muted-foreground mt-1 max-w-3xl">
          The canonical category tree is <strong>taxonomy_nodes</strong> ({data.totals.nodes} nodes,{' '}
          {data.totals.published} published, {data.totals.gated} gated). Counts are computed live from the
          real linkages — items via their recorded taxonomy node ids, product links via
          product_taxonomy_nodes, listings via seller_listings.category_id.
        </p>
      </div>

      {toast && (
        <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm">{toast}</div>
      )}

      {/* Category tree */}
      <section className="rounded-lg border border-border bg-card">
        <div className="px-4 py-3 border-b border-border font-medium">Category tree</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground border-b border-border">
                <th className="px-4 py-2 font-medium">Category</th>
                <th className="px-4 py-2 font-medium">Type</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Gated</th>
                <th className="px-4 py-2 font-medium text-right">Items</th>
                <th className="px-4 py-2 font-medium text-right">Product links</th>
                <th className="px-4 py-2 font-medium text-right">Listings</th>
              </tr>
            </thead>
            <tbody>
              {data.nodes.map((n) => (
                <tr key={n.id} className="border-b border-border/50">
                  <td className="px-4 py-2">
                    <span style={{ paddingLeft: `${Math.max(0, n.depth - 1) * 18}px` }}>
                      {n.display_name || n.name}
                    </span>
                    <span className="block text-xs text-muted-foreground" style={{ paddingLeft: `${Math.max(0, n.depth - 1) * 18}px` }}>
                      {n.path}
                    </span>
                  </td>
                  <td className="px-4 py-2">{n.node_type}</td>
                  <td className="px-4 py-2">{n.status}</td>
                  <td className="px-4 py-2">
                    <button
                      disabled={busy}
                      onClick={() => post({ action: 'set_gated', node_id: n.id, is_gated: !n.is_gated })}
                      className="rounded border border-border px-2 py-0.5 text-xs hover:bg-muted"
                      title="Toggle category gating (sellers need an approved category request to sell here)"
                    >
                      {n.is_gated ? 'Gated — lift' : 'Open — gate'}
                    </button>
                  </td>
                  <td className="px-4 py-2 text-right">{n.counts.items}</td>
                  <td className="px-4 py-2 text-right">
                    {n.counts.product_links}
                    <span className="text-muted-foreground"> ({n.counts.product_links_primary} primary)</span>
                  </td>
                  <td className="px-4 py-2 text-right">{n.counts.listings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Category gating desk */}
      <section className="rounded-lg border border-border bg-card">
        <div className="px-4 py-3 border-b border-border font-medium flex items-center gap-2">
          <ShieldCheck className="h-4 w-4" /> Category gating — seller requests
        </div>
        <div className="p-4">
          {data.approvals.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pending category requests. Requests are recorded in seller_category_approvals and decided
              here; a decision notifies the seller.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2 font-medium">Seller</th>
                  <th className="py-2 font-medium">Category</th>
                  <th className="py-2 font-medium text-right">Decision</th>
                </tr>
              </thead>
              <tbody>
                {data.approvals.map((a) => (
                  <tr key={`${a.seller_id}:${a.node_id}`} className="border-b border-border/50">
                    <td className="py-2">{a.seller_name}</td>
                    <td className="py-2">{a.node_name} <span className="text-xs text-muted-foreground">{a.node_path}</span></td>
                    <td className="py-2 text-right space-x-2">
                      <button
                        disabled={busy}
                        className="rounded border border-border px-2 py-0.5 text-xs hover:bg-muted"
                        onClick={() => post({ action: 'decide_category_approval', seller_id: a.seller_id, node_id: a.node_id, decision: 'approve' })}
                      >Approve</button>
                      <button
                        disabled={busy}
                        className="rounded border border-border px-2 py-0.5 text-xs hover:bg-muted"
                        onClick={() => post({ action: 'decide_category_approval', seller_id: a.seller_id, node_id: a.node_id, decision: 'reject' })}
                      >Reject</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Reassignment */}
      <section className="rounded-lg border border-border bg-card">
        <div className="px-4 py-3 border-b border-border font-medium flex items-center gap-2">
          <ArrowLeftRight className="h-4 w-4" /> Category reassignment
        </div>
        <div className="p-4 space-y-3 text-sm">
          <p className="text-muted-foreground">
            Move a catalog item or a seller listing to another category. The move is guarded, audited,
            and a seller whose listing moves is notified with the reason. For an item, both live records
            move together — the product&apos;s primary taxonomy link and the item&apos;s recorded node ids.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <select value={mode} onChange={(e) => setMode(e.target.value as 'item' | 'listing')} className="rounded border border-border bg-background px-2 py-1.5">
              <option value="item">Catalog item</option>
              <option value="listing">Seller listing</option>
            </select>
            <input
              value={recordId}
              onChange={(e) => setRecordId(e.target.value)}
              placeholder={mode === 'item' ? 'Catalog item id (uuid)' : 'Listing id (uuid)'}
              className="rounded border border-border bg-background px-2 py-1.5 w-80"
            />
            <select value={toNode} onChange={(e) => setToNode(e.target.value)} className="rounded border border-border bg-background px-2 py-1.5 max-w-xs">
              <option value="">Move to category…</option>
              {data.nodes.map((n) => (
                <option key={n.id} value={n.id}>{n.path}</option>
              ))}
            </select>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (required)"
              className="rounded border border-border bg-background px-2 py-1.5 w-64"
            />
            <button
              disabled={busy || !recordId || !toNode || !reason.trim()}
              className="rounded bg-primary text-primary-foreground px-3 py-1.5 disabled:opacity-50"
              onClick={async () => {
                const j = await post({
                  action: mode === 'item' ? 'reassign_item' : 'reassign_listing',
                  ...(mode === 'item' ? { item_id: recordId.trim() } : { listing_id: recordId.trim() }),
                  to_node_id: toNode,
                  reason: reason.trim(),
                });
                if (j) { setRecordId(''); setReason(''); }
              }}
            >Reassign</button>
          </div>
        </div>
      </section>

      {/* D3 — return windows + legal minimums */}
      <section className="rounded-lg border border-border bg-card">
        <div className="px-4 py-3 border-b border-border font-medium flex items-center gap-2">
          <Scale className="h-4 w-4" /> Return rules — category windows &amp; legal minimums (D3)
        </div>
        <div className="p-4 space-y-4 text-sm">
          <p className="text-muted-foreground">
            Recorded configuration (policy_settings, scope &ldquo;returns&rdquo;). Empty until real values
            are entered — no statutory figure is pre-filled. The default window applies where a category
            has no window of its own.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-muted-foreground">Default window (days)</label>
            <input
              value={defaultWindow}
              onChange={(e) => setDefaultWindow(e.target.value)}
              placeholder={data.returns_config.default_window_days === null ? 'not set' : String(data.returns_config.default_window_days)}
              className="rounded border border-border bg-background px-2 py-1.5 w-28"
              inputMode="numeric"
            />
            <button
              disabled={busy}
              className="rounded border border-border px-2 py-1 hover:bg-muted"
              onClick={() => post({ action: 'set_return_window', node_id: null, window_days: defaultWindow === '' ? null : Number(defaultWindow) })}
            >Save default</button>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <select value={cfgNode} onChange={(e) => setCfgNode(e.target.value)} className="rounded border border-border bg-background px-2 py-1.5 max-w-xs">
              <option value="">Category…</option>
              {data.nodes.map((n) => (
                <option key={n.id} value={n.id}>{n.path}</option>
              ))}
            </select>
            <input
              value={cfgWindow}
              onChange={(e) => setCfgWindow(e.target.value)}
              placeholder="Window (days)"
              className="rounded border border-border bg-background px-2 py-1.5 w-32"
              inputMode="numeric"
            />
            <button
              disabled={busy || !cfgNode}
              className="rounded border border-border px-2 py-1 hover:bg-muted"
              onClick={() => post({ action: 'set_return_window', node_id: cfgNode, window_days: cfgWindow === '' ? null : Number(cfgWindow) })}
            >Save window</button>
            <input
              value={cfgMinimum}
              onChange={(e) => setCfgMinimum(e.target.value)}
              placeholder="Legal minimum (days)"
              className="rounded border border-border bg-background px-2 py-1.5 w-40"
              inputMode="numeric"
            />
            <button
              disabled={busy || !cfgNode}
              className="rounded border border-border px-2 py-1 hover:bg-muted"
              onClick={() => post({ action: 'set_legal_minimum', node_id: cfgNode, minimum_days: cfgMinimum === '' ? null : Number(cfgMinimum) })}
            >Save legal minimum</button>
          </div>
          {data.returns_config.categories.length > 0 && (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2 font-medium">Category</th>
                  <th className="py-2 font-medium">Window (days)</th>
                  <th className="py-2 font-medium">Legal minimum (days)</th>
                </tr>
              </thead>
              <tbody>
                {data.returns_config.categories.map((e) => (
                  <tr key={e.node_id} className="border-b border-border/50">
                    <td className="py-2">{nodeName.get(e.node_id) ?? e.node_id}</td>
                    <td className="py-2">{e.window_days ?? '—'}</td>
                    <td className="py-2">{e.legal_minimum_days ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* G1 — GTIN registry (catalog_gtins) */}
      <section className="rounded-lg border border-border bg-card">
        <div className="px-4 py-3 border-b border-border font-medium flex items-center gap-2">
          <Barcode className="h-4 w-4" /> GTIN registry
          {gtinCounts && <span className="text-xs text-muted-foreground font-normal">{gtinCounts.assigned} of {gtinCounts.items} products assigned · {gtinCounts.gtins} GTINs · {gtinCounts.unassigned} unassigned</span>}
        </div>
        <div className="p-4 space-y-3 text-sm">
          <div className="flex flex-wrap gap-2 items-center">
            <input value={gtinQ} onChange={(e) => setGtinQ(e.target.value)} placeholder="Search product name, SKU, or GTIN…" className="rounded border border-border bg-background px-2 py-1.5 w-72" />
            {(['unassigned', 'assigned', 'all'] as const).map((f) => (
              <button key={f} onClick={() => setGtinFilter(f)} className={`rounded border px-2 py-1 text-xs ${gtinFilter === f ? 'bg-primary text-primary-foreground' : 'border-border hover:bg-muted'}`}>{f}</button>
            ))}
            <a href="/admin/catalog/media" className="text-xs underline underline-offset-2 ml-auto">Open media library →</a>
          </div>
          {gtinItems.length === 0 ? (
            <p className="text-muted-foreground">No products match. Unassigned products appear here until a GTIN is recorded in catalog_gtins (migration 20261088).</p>
          ) : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted-foreground border-b border-border"><th className="py-2 font-medium">Product</th><th className="py-2 font-medium">GTIN(s)</th><th className="py-2 font-medium">Assign GTIN</th></tr></thead>
              <tbody>
                {gtinItems.map((it) => (
                  <tr key={it.id} className="border-b border-border/50 align-top">
                    <td className="py-2 pr-3">{it.name}<span className="block text-xs text-muted-foreground">{it.sku}{it.brand ? ` · ${it.brand}` : ''}</span></td>
                    <td className="py-2 pr-3">
                      {it.gtins.length === 0 ? <span className="text-muted-foreground">— unassigned</span> : it.gtins.map((g) => (
                        <span key={g.id} className="inline-flex items-center gap-1 mr-2 rounded bg-muted px-1.5 py-0.5 text-xs font-mono">{g.gtin} <span className="text-muted-foreground">{g.gtin_type}{g.is_primary ? ' · primary' : ''}</span>
                          <button disabled={busy} title="Remove GTIN" className="hover:text-destructive" onClick={() => gtinPost({ action: 'remove', gtin_id: g.id })}>×</button></span>
                      ))}
                    </td>
                    <td className="py-2">
                      <div className="flex gap-1">
                        <input value={gtinInputs[it.id] || ''} onChange={(e) => setGtinInputs((s) => ({ ...s, [it.id]: e.target.value }))} placeholder="8/12/13/14-digit GTIN" className="rounded border border-border bg-background px-2 py-1 w-44 font-mono text-xs" inputMode="numeric" />
                        <button disabled={busy || !(gtinInputs[it.id] || '').trim()} className="rounded bg-primary text-primary-foreground px-2 py-1 text-xs disabled:opacity-50" onClick={async () => { await gtinPost({ action: 'assign', item_id: it.id, gtin: (gtinInputs[it.id] || '').trim() }); setGtinInputs((s) => ({ ...s, [it.id]: '' })); }}>Assign</button>
                      </div>
                      <span className="text-[11px] text-muted-foreground">GS1 check digit is validated before saving.</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Sources */}
      <section className="rounded-lg border border-border bg-card">
        <div className="px-4 py-3 border-b border-border font-medium flex items-center gap-2">
          <Database className="h-4 w-4" /> Category data sources
        </div>
        <div className="p-4 text-sm space-y-2 text-muted-foreground">
          <p>{data.sources.note}</p>
          <ul className="list-disc pl-5">
            <li>pet_product_categories — consolidated under BL-13: the /admin/categories editor now writes taxonomy_nodes; the twin&apos;s rows remain only as the legacy shop-nav id space until that layer retires</li>
            <li>categories — {data.sources.duplicates.categories} rows (landing/name map, no code path)</li>
            <li>seller_catalog_categories — {data.sources.duplicates.seller_catalog_categories} rows</li>
            <li>commerce_categories — {data.sources.duplicates.commerce_categories} rows</li>
          </ul>
          <p>
            Attribute schemas: {data.attributes.filters} node filters / {data.attributes.values} values on
            taxonomy nodes — managed at {data.attributes.managed_at}.
          </p>
          <p>GTIN registry: maintained in catalog_gtins (see the registry above). For reference, {data.gtin.skus_with_barcode} of {data.gtin.skus} ERP SKUs carry a barcode in erp_product_skus. {data.gtin.note}</p>
        </div>
      </section>
    </div>
  );
}
