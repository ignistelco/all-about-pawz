'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileSearch, Search, Eye, ArrowLeft } from 'lucide-react';

type InvestigationStatus = 'open' | 'in-progress' | 'closed';
type InvestigationPriority = 'critical' | 'high' | 'medium' | 'low';

type Investigation = {
  id: string;
  subject: string;
  type: string;
  assignedTo: string | null;
  status: InvestigationStatus;
  priority: InvestigationPriority;
  updatedAt: string;
};

const STATUS_STYLES: Record<InvestigationStatus, string> = {
  open: 'bg-red-100 text-red-700',
  'in-progress': 'bg-amber-100 text-amber-700',
  closed: 'bg-green-100 text-green-700',
};

const STATUS_LABELS: Record<InvestigationStatus, string> = {
  open: 'Open',
  'in-progress': 'In progress',
  closed: 'Closed',
};

const PRIORITY_STYLES: Record<InvestigationPriority, string> = {
  critical: 'bg-red-100 text-red-700',
  high: 'bg-orange-100 text-orange-700',
  medium: 'bg-amber-100 text-amber-700',
  low: 'bg-green-100 text-green-700',
};

export default function InvestigationsPage() {
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');

  useEffect(() => {
    // Real data from seller_investigations via the trust-safety API.
    fetch('/api/admin/trust-safety/investigations')
      .then((r) => (r.ok ? r.json() : { investigations: [] }))
      .then((j) => {
        const rows = (j.investigations || []) as any[];
        setInvestigations(
          rows.map((r) => ({
            id: r.id,
            subject: r.seller_name ? `Seller: ${r.seller_name}` : 'Investigation',
            type: 'seller conduct',
            assignedTo: null,
            status: (r.status || 'open') as InvestigationStatus,
            priority: 'medium' as InvestigationPriority,
            updatedAt: r.created_at ? new Date(r.created_at).toLocaleDateString() : '—',
          }))
        );
      })
      .catch(() => setInvestigations([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = investigations.filter((i) => {
    if (search && !(i.id.toLowerCase().includes(search.toLowerCase()) || i.subject.toLowerCase().includes(search.toLowerCase()))) return false;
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
        <p className="text-[13px] text-muted-foreground mt-1">Deep-dive cases into seller and buyer conduct.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search case or subject…"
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
          <option value="in-progress">In progress</option>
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
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Subject</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Type</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Assigned To</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Priority</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Updated</th>
                <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={i.id} className="border-t border-border hover:bg-muted/50">
                  <td className="p-3 font-medium">{i.id}</td>
                  <td className="p-3 text-muted-foreground">{i.subject}</td>
                  <td className="p-3 text-muted-foreground">{i.type}</td>
                  <td className="p-3 text-muted-foreground">{i.assignedTo || 'Unassigned'}</td>
                  <td className="p-3">
                    <span className={`px-2 py-1 rounded text-xs font-semibold ${STATUS_STYLES[i.status]}`}>{STATUS_LABELS[i.status]}</span>
                  </td>
                  <td className="p-3">
                    <span className={`px-2 py-1 rounded text-xs font-semibold capitalize ${PRIORITY_STYLES[i.priority]}`}>{i.priority}</span>
                  </td>
                  <td className="p-3 text-muted-foreground">{i.updatedAt}</td>
                  <td className="p-3 text-right">
                    <button className="inline-flex items-center gap-1 text-primary hover:underline text-[11px] cursor-pointer">
                      <Eye className="size-3.5" /> View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
