'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { FileSearch, Search, Eye, ArrowLeft } from 'lucide-react';

// Status/priority vocabulary is the live seller_investigations vocabulary —
// the same one the Trust & Safety console summary counts (open / in_progress).
type Investigation = {
  id: string;
  sellerId: string | null;
  sellerName: string | null;
  status: string;
  priority: string | null;
  findings: string | null;
  notes: string | null;
  violationId: string | null;
  investigatorId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

const STATUS_STYLES: Record<string, string> = {
  open: 'bg-red-100 text-red-700',
  in_progress: 'bg-amber-100 text-amber-700',
  closed: 'bg-green-100 text-green-700',
};

const STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  in_progress: 'In progress',
  closed: 'Closed',
};

const PRIORITY_STYLES: Record<string, string> = {
  critical: 'bg-red-100 text-red-700',
  high: 'bg-orange-100 text-orange-700',
  medium: 'bg-amber-100 text-amber-700',
  low: 'bg-green-100 text-green-700',
};

function fmtDate(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

export default function InvestigationsPage() {
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ status: string; priority: string; findings: string; notes: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    // Real data from seller_investigations via the trust-safety API.
    fetch('/api/admin/trust-safety/investigations')
      .then((r) => (r.ok ? r.json() : { investigations: [] }))
      .then((j) => {
        const rows = (j.investigations || []) as any[];
        setInvestigations(
          rows.map((r) => ({
            id: r.id,
            sellerId: r.seller_id ?? null,
            sellerName: r.seller_name ?? null,
            status: r.status || 'open',
            priority: r.priority ?? null,
            findings: r.findings ?? null,
            notes: r.notes ?? null,
            violationId: r.violation_id ?? null,
            investigatorId: r.investigator_id ?? null,
            createdAt: r.created_at ?? null,
            updatedAt: r.updated_at ?? null,
          }))
        );
      })
      .catch(() => setInvestigations([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCase = (inv: Investigation) => {
    if (expandedId === inv.id) {
      setExpandedId(null);
      setDraft(null);
      setSaveMsg(null);
      return;
    }
    setExpandedId(inv.id);
    setDraft({
      status: inv.status,
      priority: inv.priority || '',
      findings: inv.findings || '',
      notes: inv.notes || '',
    });
    setSaveMsg(null);
  };

  const saveCase = async (id: string) => {
    if (!draft) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const res = await fetch('/api/admin/trust-safety/investigations', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          status: draft.status,
          priority: draft.priority || null,
          findings: draft.findings,
          notes: draft.notes,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.updated) {
        setSaveMsg(j.error || 'Save failed — the change was not recorded.');
        return;
      }
      setSaveMsg('Saved.');
      load();
    } catch {
      setSaveMsg('Save failed — the change was not recorded.');
    } finally {
      setSaving(false);
    }
  };

  const filtered = investigations.filter((i) => {
    if (search && !(i.id.toLowerCase().includes(search.toLowerCase()) || (i.sellerName || '').toLowerCase().includes(search.toLowerCase()))) return false;
    if (statusFilter !== 'all' && i.status !== statusFilter) return false;
    if (priorityFilter !== 'all' && i.priority !== priorityFilter) return false;
    return true;
  });

  return (
    <div className="p-6 space-y-6">
      <div>
        <Link href="/admin/trust-safety" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground mb-2">
          <ArrowLeft className="size-3.5" /> Trust & Safety
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <FileSearch className="size-6" /> Investigations
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">Deep-dive cases into seller conduct, worked from the live investigations queue.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search case or seller…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="border border-border rounded-lg pl-9 pr-3 py-2 text-[13px] w-56 bg-card"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-border rounded-lg px-3 py-2 text-[13px] bg-card cursor-pointer"
        >
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="closed">Closed</option>
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="border border-border rounded-lg px-3 py-2 text-[13px] bg-card cursor-pointer"
        >
          <option value="all">All priorities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <FileSearch className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No active investigations</p>
          <p className="text-[13px] text-muted-foreground mt-1">Escalated trust and safety cases will appear here.</p>
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Case ID</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Seller</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Priority</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Updated</th>
                <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <Fragment key={i.id}>
                  <tr className="border-t border-border hover:bg-muted/50">
                    <td className="p-3 font-medium" title={i.id}>{i.id.slice(0, 8)}…</td>
                    <td className="p-3 text-muted-foreground">{i.sellerName ? `Seller: ${i.sellerName}` : '—'}</td>
                    <td className="p-3">
                      <span className={`px-2 py-1 rounded text-xs font-semibold ${STATUS_STYLES[i.status] || 'bg-muted text-muted-foreground'}`}>{STATUS_LABELS[i.status] || i.status}</span>
                    </td>
                    <td className="p-3">
                      {i.priority ? (
                        <span className={`px-2 py-1 rounded text-xs font-semibold capitalize ${PRIORITY_STYLES[i.priority] || 'bg-muted text-muted-foreground'}`}>{i.priority}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="p-3 text-muted-foreground">{fmtDate(i.updatedAt || i.createdAt)}</td>
                    <td className="p-3 text-right">
                      <button
                        onClick={() => openCase(i)}
                        className="inline-flex items-center gap-1 text-primary hover:underline text-[11px] cursor-pointer"
                      >
                        <Eye className="size-3.5" /> {expandedId === i.id ? 'Close' : 'View'}
                      </button>
                    </td>
                  </tr>
                  {expandedId === i.id && draft && (
                    <tr className="border-t border-border bg-muted/30">
                      <td colSpan={6} className="p-4">
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-3">
                            <div>
                              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Status</label>
                              <select
                                value={draft.status}
                                onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                                className="border border-border rounded-lg px-3 py-2 text-[13px] bg-card cursor-pointer w-full"
                              >
                                <option value="open">Open</option>
                                <option value="in_progress">In progress</option>
                                <option value="closed">Closed</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Priority</label>
                              <select
                                value={draft.priority}
                                onChange={(e) => setDraft({ ...draft, priority: e.target.value })}
                                className="border border-border rounded-lg px-3 py-2 text-[13px] bg-card cursor-pointer w-full"
                              >
                                <option value="">Not set</option>
                                <option value="critical">Critical</option>
                                <option value="high">High</option>
                                <option value="medium">Medium</option>
                                <option value="low">Low</option>
                              </select>
                            </div>
                            <div className="text-[12px] text-muted-foreground space-y-1">
                              <p>Case: <span className="font-mono">{i.id}</span></p>
                              <p>Linked violation: {i.violationId ? <span className="font-mono">{i.violationId}</span> : 'None'}</p>
                              <p>Investigator: {i.investigatorId ? <span className="font-mono">{i.investigatorId}</span> : 'Unassigned'}</p>
                              <p>Opened: {fmtDate(i.createdAt)}</p>
                            </div>
                          </div>
                          <div className="space-y-3">
                            <div>
                              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Findings</label>
                              <textarea
                                value={draft.findings}
                                onChange={(e) => setDraft({ ...draft, findings: e.target.value })}
                                rows={4}
                                className="border border-border rounded-lg px-3 py-2 text-[13px] bg-card w-full"
                                placeholder="What the investigation found…"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1">Internal notes</label>
                              <textarea
                                value={draft.notes}
                                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                                rows={3}
                                className="border border-border rounded-lg px-3 py-2 text-[13px] bg-card w-full"
                                placeholder="Working notes on this case…"
                              />
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 mt-4">
                          <button
                            onClick={() => saveCase(i.id)}
                            disabled={saving}
                            className="bg-primary text-primary-foreground rounded-lg px-4 py-2 text-[13px] font-medium cursor-pointer disabled:opacity-50"
                          >
                            {saving ? 'Saving…' : 'Save case'}
                          </button>
                          {saveMsg && <span className="text-[12px] text-muted-foreground">{saveMsg}</span>}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
