'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Scale, ScrollText } from 'lucide-react';

// F4 · Policy Management + H1 · Policy Authoring + H3 · Acceptance Tracking
// — marketplace seller policies. These are the governance rules sellers
// read and accept (seller_policies + versions + acceptances), NOT the
// site legal pages (edited at /admin/policies) and NOT Document Center
// articles (/admin/docs). Publish here is what makes a policy acceptable
// in the seller portal; the acceptance registry below is the admin read
// of the acceptances sellers record.

type Policy = {
  id: string;
  slug: string;
  title: string;
  category: string;
  scope: string;
  precedence: number;
  status: string;
  current_version: number;
  requires_acceptance: boolean;
  effective_at: string | null;
  acceptance_count: number;
  has_draft: boolean;
  updated_at: string;
};

type PolicyVersion = {
  id: string;
  version: number;
  body: string;
  change_notes: string | null;
  published_by: string | null;
  published_at: string | null;
  created_at: string;
};

type PrecedenceRule = {
  id: string;
  rule_key: string;
  winner_scope: string;
  notes: string | null;
  updated_at: string;
};

type Acceptance = {
  id: string;
  policy_id: string;
  policy_title: string;
  version: number;
  audience: string;
  seller_id: string | null;
  seller_display_name: string | null;
  accepted_at: string;
};

const SCOPES = ['platform', 'tenant', 'seller'];

function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function StatusBadge({ policy }: { policy: Policy }) {
  if (policy.status === 'published') {
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 px-2.5 py-0.5 text-[11px] font-semibold">
        Published v{policy.current_version}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 px-2.5 py-0.5 text-[11px] font-semibold">
      Draft{policy.has_draft ? ` · v${policy.current_version + 1} in draft` : ''}
    </span>
  );
}

export default function MarketplacePoliciesPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [precedence, setPrecedence] = useState<PrecedenceRule[]>([]);
  const [acceptances, setAcceptances] = useState<Acceptance[]>([]);
  const [versions, setVersions] = useState<PolicyVersion[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Editor form (create when editingId is null)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fTitle, setFTitle] = useState('');
  const [fSlug, setFSlug] = useState('');
  const [fCategory, setFCategory] = useState('');
  const [fScope, setFScope] = useState('platform');
  const [fPrecedence, setFPrecedence] = useState('100');
  const [fRequires, setFRequires] = useState(true);
  const [fBody, setFBody] = useState('');
  const [fNotes, setFNotes] = useState('');

  // Precedence form
  const [pRuleKey, setPRuleKey] = useState('');
  const [pWinner, setPWinner] = useState('platform');
  const [pNotes, setPNotes] = useState('');

  const load = useCallback(async (detailId?: string | null) => {
    const qs = detailId ? `?id=${encodeURIComponent(detailId)}` : '';
    const r = await fetch(`/api/admin/policies/marketplace${qs}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
    setPolicies(j.policies || []);
    setPrecedence(j.precedence || []);
    setAcceptances(j.acceptances || []);
    if (detailId) setVersions(j.versions || []);
  }, []);

  useEffect(() => {
    load()
      .catch((e) => setError(e.message || 'Failed to load marketplace policies'))
      .finally(() => setLoading(false));
  }, [load]);

  async function post(payload: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await fetch('/api/admin/policies/marketplace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function startCreate() {
    setEditingId(null);
    setSelectedId(null);
    setVersions([]);
    setFTitle('');
    setFSlug('');
    setFCategory('');
    setFScope('platform');
    setFPrecedence('100');
    setFRequires(true);
    setFBody('');
    setFNotes('');
  }

  async function startEdit(p: Policy) {
    setEditingId(p.id);
    setSelectedId(p.id);
    setFTitle(p.title);
    setFSlug(p.slug);
    setFCategory(p.category);
    setFScope(p.scope);
    setFPrecedence(String(p.precedence));
    setFRequires(p.requires_acceptance);
    setFNotes('');
    try {
      const r = await fetch(`/api/admin/policies/marketplace?id=${encodeURIComponent(p.id)}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
      setVersions(j.versions || []);
      const draft = (j.versions || []).find(
        (v: PolicyVersion) => v.version === p.current_version + 1 && !v.published_at,
      );
      const current = (j.versions || []).find((v: PolicyVersion) => v.version === p.current_version);
      setFBody(draft ? draft.body : current ? current.body : '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load policy');
    }
  }

  async function savePolicy() {
    const payload: Record<string, unknown> = {
      title: fTitle,
      category: fCategory,
      scope: fScope,
      precedence: Number(fPrecedence),
      requires_acceptance: fRequires,
      body: fBody,
      change_notes: fNotes,
    };
    if (editingId) {
      payload.action = 'update_policy';
      payload.id = editingId;
    } else {
      payload.action = 'create_policy';
      payload.slug = fSlug;
    }
    if (await post(payload)) {
      setNotice(editingId ? 'Draft saved.' : 'Policy created as a draft.');
      await load(selectedId);
      if (!editingId) startCreate();
    }
  }

  async function publish(p: Policy) {
    if (await post({ action: 'publish_policy', id: p.id })) {
      setNotice(`Published "${p.title}". Sellers can now read and accept it.`);
      await load(selectedId);
    }
  }

  async function unpublish(p: Policy) {
    if (await post({ action: 'unpublish_policy', id: p.id })) {
      setNotice(`Unpublished "${p.title}" — it no longer appears in the seller portal.`);
      await load(selectedId);
    }
  }

  async function saveRule() {
    if (
      await post({
        action: 'set_precedence',
        rule_key: pRuleKey,
        winner_scope: pWinner,
        notes: pNotes,
      })
    ) {
      setNotice(`Precedence rule "${pRuleKey}" set — ${pWinner} wins.`);
      setPRuleKey('');
      setPNotes('');
      await load(selectedId);
    }
  }

  async function removeRule(rule: PrecedenceRule) {
    if (await post({ action: 'delete_precedence', rule_key: rule.rule_key })) {
      setNotice(`Precedence rule "${rule.rule_key}" removed.`);
      await load(selectedId);
    }
  }

  const inputCls =
    'w-full rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground';
  const labelCls =
    'block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1';

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Scale className="size-6" /> Marketplace Policies
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1 max-w-2xl">
            The governance policies sellers read and accept. Publishing here is what puts a policy in
            the seller portal. These are not the site legal pages (edited under Policies) and not
            Document Center articles.
          </p>
        </div>
        <Link
          href="/admin/policies"
          className="px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer flex items-center gap-2"
        >
          <ArrowLeft className="size-4" /> Back to Policies
        </Link>
      </div>

      {error ? (
        <div className="bg-card border border-border rounded-xl p-4 text-[13px] text-red-600 dark:text-red-400">{error}</div>
      ) : null}
      {notice ? (
        <div className="bg-card border border-border rounded-xl p-4 text-[13px] text-emerald-700 dark:text-emerald-400">{notice}</div>
      ) : null}

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : (
        <>
          {/* ── Policy registry ─────────────────────────────────────────── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-foreground">Policies</h2>
              <button
                onClick={startCreate}
                className="px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold cursor-pointer"
              >
                New policy
              </button>
            </div>
            {policies.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-8 text-center">
                <ScrollText className="size-8 mx-auto text-muted-foreground/40" />
                <p className="text-[14px] font-medium text-foreground mt-3">No marketplace policies yet</p>
                <p className="text-[13px] text-muted-foreground mt-1">
                  Author the first one below — it stays a draft until you publish it.
                </p>
              </div>
            ) : (
              <div className="border border-border rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted">
                    <tr>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Policy</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Category</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Scope</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Precedence</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Acceptances</th>
                      <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {policies.map((p) => (
                      <tr key={p.id} className="border-t border-border hover:bg-muted/50">
                        <td className="p-3">
                          <div className="font-medium">{p.title}</div>
                          <div className="text-[12px] text-muted-foreground">{p.slug}</div>
                        </td>
                        <td className="p-3 text-muted-foreground">{p.category}</td>
                        <td className="p-3 text-muted-foreground capitalize">{p.scope}</td>
                        <td className="p-3 text-muted-foreground">{p.precedence}</td>
                        <td className="p-3">
                          <StatusBadge policy={p} />
                        </td>
                        <td className="p-3 text-muted-foreground">{p.acceptance_count}</td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <button
                            onClick={() => startEdit(p)}
                            disabled={busy}
                            className="text-primary hover:underline text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Edit
                          </button>
                          {p.status === 'published' ? (
                            <button
                              onClick={() => unpublish(p)}
                              disabled={busy}
                              className="ml-3 text-amber-700 dark:text-amber-400 hover:underline text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Unpublish
                            </button>
                          ) : (
                            <button
                              onClick={() => publish(p)}
                              disabled={busy}
                              className="ml-3 text-emerald-700 dark:text-emerald-400 hover:underline text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Publish
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* ── Authoring ───────────────────────────────────────────────── */}
          <div className="bg-card border border-border rounded-xl p-5 space-y-4">
            <h2 className="text-[15px] font-semibold text-foreground">
              {editingId ? 'Edit policy' : 'Author a policy'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Title</label>
                <input className={inputCls} value={fTitle} onChange={(e) => setFTitle(e.target.value)} placeholder="Marketplace Seller Code of Conduct" />
              </div>
              <div>
                <label className={labelCls}>Slug {editingId ? '(fixed after creation)' : ''}</label>
                <input className={inputCls} value={fSlug} disabled={!!editingId} onChange={(e) => setFSlug(e.target.value)} placeholder="seller-code-of-conduct" />
              </div>
              <div>
                <label className={labelCls}>Category</label>
                <input className={inputCls} value={fCategory} onChange={(e) => setFCategory(e.target.value)} placeholder="Account" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>Scope</label>
                  <select className={inputCls} value={fScope} onChange={(e) => setFScope(e.target.value)}>
                    {SCOPES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Precedence</label>
                  <input className={inputCls} type="number" value={fPrecedence} onChange={(e) => setFPrecedence(e.target.value)} />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-[13px] text-foreground cursor-pointer">
                    <input type="checkbox" checked={fRequires} onChange={(e) => setFRequires(e.target.checked)} />
                    Requires acceptance
                  </label>
                </div>
              </div>
            </div>
            <div>
              <label className={labelCls}>
                Body {editingId ? '— edits the working draft version; publishing makes it current' : ''}
              </label>
              <textarea className={`${inputCls} min-h-[160px] font-mono`} value={fBody} onChange={(e) => setFBody(e.target.value)} placeholder="The full policy text sellers will read…" />
            </div>
            <div>
              <label className={labelCls}>Change notes (for this version)</label>
              <input className={inputCls} value={fNotes} onChange={(e) => setFNotes(e.target.value)} placeholder="What changed and why" />
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={savePolicy}
                disabled={busy}
                className="px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {editingId ? 'Save draft' : 'Create draft'}
              </button>
              {editingId ? (
                <button onClick={startCreate} className="text-[13px] text-muted-foreground hover:underline cursor-pointer">
                  Cancel editing
                </button>
              ) : null}
            </div>

            {editingId && versions.length > 0 ? (
              <div className="pt-2">
                <h3 className="text-[13px] font-semibold text-foreground mb-2">Version history</h3>
                <div className="border border-border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted">
                      <tr>
                        <th className="p-2.5 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Version</th>
                        <th className="p-2.5 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Change notes</th>
                        <th className="p-2.5 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Published</th>
                        <th className="p-2.5 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Published by</th>
                      </tr>
                    </thead>
                    <tbody>
                      {versions.map((v) => (
                        <tr key={v.id} className="border-t border-border">
                          <td className="p-2.5 font-medium">
                            v{v.version}
                            {policies.find((p) => p.id === editingId)?.current_version === v.version && v.published_at
                              ? ' (current)'
                              : !v.published_at
                                ? ' (draft)'
                                : ''}
                          </td>
                          <td className="p-2.5 text-muted-foreground">{v.change_notes || '—'}</td>
                          <td className="p-2.5 text-muted-foreground">{v.published_at ? fmtDate(v.published_at) : 'Not published'}</td>
                          <td className="p-2.5 text-muted-foreground">{v.published_by ? `${v.published_by.slice(0, 8)}…` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>

          {/* ── Precedence matrix (F4) ──────────────────────────────────── */}
          <div className="bg-card border border-border rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">Precedence matrix</h2>
              <p className="text-[13px] text-muted-foreground mt-1">
                When policies at different scopes speak to the same rule, the winning scope decides.
                Each policy also carries its own precedence number (lower applies first in the list above).
              </p>
            </div>
            {precedence.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No precedence rules defined yet — set the first one below.</p>
            ) : (
              <div className="border border-border rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted">
                    <tr>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Rule</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Winning scope</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Notes</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Updated</th>
                      <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {precedence.map((r) => (
                      <tr key={r.id} className="border-t border-border hover:bg-muted/50">
                        <td className="p-3 font-medium">{r.rule_key}</td>
                        <td className="p-3 text-muted-foreground capitalize">{r.winner_scope}</td>
                        <td className="p-3 text-muted-foreground">{r.notes || '—'}</td>
                        <td className="p-3 text-muted-foreground">{fmtDate(r.updated_at)}</td>
                        <td className="p-3 text-right">
                          <button
                            onClick={() => removeRule(r)}
                            disabled={busy}
                            className="text-red-600 dark:text-red-400 hover:underline text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label className={labelCls}>Rule key</label>
                <input className={inputCls} value={pRuleKey} onChange={(e) => setPRuleKey(e.target.value)} placeholder="returns_window" />
              </div>
              <div>
                <label className={labelCls}>Winner scope</label>
                <select className={inputCls} value={pWinner} onChange={(e) => setPWinner(e.target.value)}>
                  {SCOPES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Notes</label>
                <input className={inputCls} value={pNotes} onChange={(e) => setPNotes(e.target.value)} placeholder="Why this scope wins" />
              </div>
              <button
                onClick={saveRule}
                disabled={busy || !pRuleKey.trim()}
                className="px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              >
                Set rule
              </button>
            </div>
          </div>

          {/* ── Acceptance registry (F4 / H3) ───────────────────────────── */}
          <div className="space-y-3">
            <h2 className="text-[15px] font-semibold text-foreground">Acceptance registry</h2>
            {acceptances.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-8 text-center">
                <p className="text-[14px] font-medium text-foreground">No acceptances recorded yet</p>
                <p className="text-[13px] text-muted-foreground mt-1">
                  When a seller accepts a published policy, the acceptance lands here — policy, version, and time.
                </p>
              </div>
            ) : (
              <div className="border border-border rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted">
                    <tr>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Policy</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Version</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Seller</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Audience</th>
                      <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Accepted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {acceptances.map((a) => (
                      <tr key={a.id} className="border-t border-border hover:bg-muted/50">
                        <td className="p-3 font-medium">{a.policy_title}</td>
                        <td className="p-3 text-muted-foreground">v{a.version}</td>
                        <td className="p-3 text-muted-foreground">{a.seller_display_name || '—'}</td>
                        <td className="p-3 text-muted-foreground capitalize">{a.audience}</td>
                        <td className="p-3 text-muted-foreground">{fmtDate(a.accepted_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
