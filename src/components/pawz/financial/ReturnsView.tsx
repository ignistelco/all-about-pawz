'use client';

import React, { useState, useEffect } from 'react';
import {
  RotateCcw,
  Search,
  Download,
  Plus,
  Truck,
  CheckCircle2,
  AlertTriangle,
  Gift,
  CreditCard,
  Layers,
  ArrowRight,
  X
} from 'lucide-react';
import { DawgNavSection } from '@/lib/types';
import { useReviewReturn, useTrackReturn, useViewReturn } from '@/hooks/admin/useActions';

interface ReturnsViewProps {
  onNavigateSection?: (section: DawgNavSection) => void;
}

type Rma = {
  id: string;
  rmaNumber: string;
  status: string;
  orderId: string | null;
  orderNumber: string | null;
  customerId: string | null;
  customerName: string | null;
  reasonCode: string | null;
  requestedAt: string | null;
  approvedAt: string | null;
  receivedAt: string | null;
  completedAt: string | null;
  notes: string | null;
};

type RmaDetail = Rma & {
  lines: { lineId: string; skuId: string; quantityRequested: number; quantityReceived: number; quantityApproved: number }[];
};

const STATUS_LABEL: Record<string, string> = {
  requested: 'Requested',
  approved: 'Approved',
  awaiting_package: 'Awaiting Package',
  in_transit: 'In Transit',
  received: 'Received',
  inspection: 'Pending Inspection',
  approved_for_refund: 'Approved for Refund',
  rejected: 'Rejected',
  restocked: 'Restocked',
  refunded: 'Refunded',
  exchanged: 'Exchanged',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const ReturnsView: React.FC<ReturnsViewProps> = ({ onNavigateSection }) => {
  const [activeTab, setActiveTab] = useState<'all' | 'action' | 'transit' | 'completed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [rmas, setRmas] = useState<Rma[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<RmaDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reviewNotes, setReviewNotes] = useState('');
  const [msg, setMsg] = useState('');

  const reviewReturn = useReviewReturn();
  const trackReturn = useTrackReturn();
  const viewReturn = useViewReturn();

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/admin/commerce/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list_returns', payload: { limit: 200 } }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Failed to load returns');
      setRmas(j.data || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openDetail = async (rma: Rma) => {
    setDetailLoading(true);
    try {
      const res = await fetch('/api/admin/commerce/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'view_return', payload: { rma_id: rma.id } }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Failed to load return detail');
      const d = j.returnDetails;
      setSelected({
        ...rma,
        lines: d.lines || [],
      });
      setReviewNotes('');
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const doReview = (decision: 'inspection' | 'approved_for_refund' | 'rejected' | 'restocked' | 'completed') => {
    if (!selected) return;
    reviewReturn.mutate(
      { action: 'com_review_return', payload: { rma_id: selected.id, decision, notes: reviewNotes } } as any,
      {
        onSuccess: (r: any) => {
          setMsg(r?.message || `Return ${decision}`);
          setSelected(null);
          load();
        },
        onError: (e) => setMsg(e.message),
      },
    );
  };

  const doTrack = (rma: Rma) => {
    trackReturn.mutate({ action: 'com_track_return', payload: { rma_id: rma.id } } as any, {
      onSuccess: (r: any) => {
        const t = r?.returnTracking;
        setMsg(t ? `Status: ${t.status} — requested ${t.requestedAt || '—'}, received ${t.receivedAt || '—'}` : 'Tracked');
      },
      onError: (e) => setMsg(e.message),
    });
  };

  const filteredRmas = rmas.filter((rma) => {
    const s = rma.status;
    if (activeTab === 'action' && !['inspection', 'requested', 'received'].includes(s)) return false;
    if (activeTab === 'transit' && !['awaiting_package', 'in_transit', 'approved'].includes(s)) return false;
    if (activeTab === 'completed' && !['completed', 'refunded', 'restocked', 'exchanged'].includes(s)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = [rma.rmaNumber, rma.orderNumber, rma.customerName, rma.reasonCode].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const countBy = (pred: (s: string) => boolean) => rmas.filter((r) => pred(r.status)).length;
  const openCount = countBy((s) => !['completed', 'refunded', 'restocked', 'exchanged', 'cancelled', 'rejected'].includes(s));
  const transitCount = countBy((s) => ['awaiting_package', 'in_transit', 'approved'].includes(s));
  const actionCount = countBy((s) => ['inspection', 'requested', 'received'].includes(s));
  const completedCount = countBy((s) => ['completed', 'refunded', 'restocked', 'exchanged'].includes(s));

  const timeAgo = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const mins = Math.floor((Date.now() - d.getTime()) / 60000);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return d.toLocaleDateString();
  };

  return (
    <div className="p-6 space-y-6 max-w-[1600px] mx-auto text-foreground bg-card min-h-full">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">
            <span>Operations</span>
            <span>/</span>
            <span>OMS</span>
            <span>/</span>
            <span className="text-foreground font-semibold">Reverse Logistics &amp; RMA</span>
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Returns &amp; Exchanges (RMA)
          </h1>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Inspect incoming retail returns, issue replacements, and synchronize refunds or store credits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onNavigateSection?.('policies' as DawgNavSection)}
            className="h-9 px-3 border border-border bg-card hover:bg-accent/50 text-foreground font-semibold text-[13px] uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <span>Return Policy</span>
          </button>
        </div>
      </div>

      {msg && (
        <div className="border border-border bg-muted/30 px-4 py-2 text-[13px] flex items-center justify-between">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* KPI Tiles */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
        <div className="border border-border p-4 bg-card flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Open RMA Requests</span>
            <span className="px-1 py-0.2 bg-primary text-primary-foreground text-[9px] font-semibold">ACTIVE</span>
          </div>
          <p className="text-2xl font-semibold tabular-nums mt-2 tracking-tight text-foreground">{openCount}</p>
          <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5">Active cases</p>
        </div>

        <div className="border border-border p-4 bg-card flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>In-Transit to Salon</span>
            <Truck className="w-3.5 h-3.5 text-foreground" />
          </div>
          <p className="text-2xl font-semibold tabular-nums mt-2 tracking-tight text-foreground">{transitCount}</p>
          <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5">Returns</p>
        </div>

        <div className="border border-border p-4 bg-card flex flex-col justify-between shadow-card">
          <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            <span>Awaiting Inspection</span>
            <span className="px-1 py-0.2 bg-primary text-primary-foreground text-[9px] font-semibold">ACTION</span>
          </div>
          <p className="text-2xl font-semibold tabular-nums mt-2 tracking-tight text-foreground">{actionCount}</p>
          <p className="text-[10px] text-foreground font-semibold tabular-nums mt-0.5">At Salon Facility</p>
        </div>

        <div className="border border-border p-4 bg-card flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Completed</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-foreground" />
          </div>
          <p className="text-2xl font-semibold tabular-nums mt-2 tracking-tight text-foreground">{completedCount}</p>
          <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5">Resolved</p>
        </div>
      </div>

      {/* Main Table Container */}
      <div className="border border-border bg-card">
        {/* Tabs */}
        <div className="flex items-center overflow-x-auto border-b border-border">
          {[
            { id: 'all', label: 'All Returns', count: rmas.length },
            { id: 'action', label: 'Action Required', count: actionCount },
            { id: 'transit', label: 'Awaiting Package', count: transitCount },
            { id: 'completed', label: 'Completed', count: completedCount },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 text-[13px] font-semibold uppercase tracking-wider border-r border-border whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === tab.id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card text-foreground hover:bg-accent/50'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="p-3 bg-muted/30 border-b border-border flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <span className="absolute left-2.5 top-2.5 text-muted-foreground pointer-events-none">
              <Search className="w-3.5 h-3.5" />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search RMA #, order #, customer, or reason..."
              className="w-full h-8 pl-8 pr-3 text-[13px] bg-card border border-border text-foreground placeholder-gray-400 focus:outline-none"
            />
          </div>
          <button onClick={load} className="h-8 px-3 border border-border text-[12px] uppercase font-semibold hover:bg-accent/50 flex items-center gap-1">
            <RotateCcw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-muted-foreground">Loading returns…</div>
          ) : error ? (
            <div className="p-8 text-center">
              <p className="text-[13px] text-destructive">{error}</p>
              <button onClick={load} className="mt-2 h-8 px-3 border border-border text-[12px] uppercase font-semibold">Retry</button>
            </div>
          ) : filteredRmas.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground text-[13px]">
              No return authorizations found. Returns created from orders will appear here.
            </div>
          ) : (
          <table className="w-full text-left text-[13px] text-foreground border-collapse tabular-nums">
            <thead>
              <tr className="bg-muted/30 border-b border-border font-semibold uppercase text-[11px] tracking-wider text-foreground">
                <th className="py-2.5 px-3 border-r border-border">RMA ID</th>
                <th className="py-2.5 px-3 border-r border-border">Order Ref</th>
                <th className="py-2.5 px-3 border-r border-border">Customer</th>
                <th className="py-2.5 px-3 border-r border-border">Reason</th>
                <th className="py-2.5 px-3 border-r border-border text-center">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredRmas.map((rma) => (
                <tr key={rma.id} className="hover:bg-accent/50 transition-colors">
                  <td className="py-3 px-3 font-semibold text-foreground border-r border-border">
                    <p>{rma.rmaNumber}</p>
                    <p className="text-[10px] text-muted-foreground font-normal">{timeAgo(rma.requestedAt)}</p>
                  </td>
                  <td className="py-3 px-3 border-r border-border">
                    <span className="font-semibold underline cursor-pointer">{rma.orderNumber || rma.orderId?.slice(0, 8) || '—'}</span>
                  </td>
                  <td className="py-3 px-3 border-r border-border font-sans">
                    <p className="font-semibold text-foreground uppercase">{rma.customerName || '—'}</p>
                  </td>
                  <td className="py-3 px-3 border-r border-border">
                    <span className="px-1.5 py-0.5 border border-border bg-muted/40 text-[10px] font-semibold">
                      {rma.reasonCode || '—'}
                    </span>
                  </td>
                  <td className="py-3 px-3 border-r border-border text-center">
                    <span className={`inline-block px-2 py-0.5 border border-border text-[10px] font-semibold uppercase ${
                      ['inspection', 'requested', 'received'].includes(rma.status)
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-card text-foreground'
                    }`}>
                      {STATUS_LABEL[rma.status] || rma.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    <button
                      onClick={() => openDetail(rma)}
                      disabled={detailLoading}
                      className="px-2.5 py-1 border border-border bg-primary text-primary-foreground hover:bg-primary/90 text-[10px] font-semibold uppercase transition-colors cursor-pointer mr-1"
                    >
                      Inspect
                    </button>
                    <button
                      onClick={() => doTrack(rma)}
                      className="px-2.5 py-1 border border-border bg-card hover:bg-accent/50 text-[10px] font-semibold uppercase transition-colors cursor-pointer"
                    >
                      Track
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-muted/30 border-t border-border flex items-center justify-between text-[13px] tabular-nums">
          <p className="text-muted-foreground text-[11px] uppercase">
            Showing {filteredRmas.length} of {rmas.length} RMA requests
          </p>
        </div>
      </div>

      {/* Detail / Inspect modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-card border border-border max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold uppercase">Inspect {selected.rmaNumber}</h2>
              <button onClick={() => setSelected(null)} className="text-muted-foreground hover:text-foreground"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-[13px]">
              <div><span className="text-muted-foreground uppercase text-[10px]">Status</span><p className="font-semibold">{STATUS_LABEL[selected.status] || selected.status}</p></div>
              <div><span className="text-muted-foreground uppercase text-[10px]">Customer</span><p className="font-semibold">{selected.customerName || '—'}</p></div>
              <div><span className="text-muted-foreground uppercase text-[10px]">Order</span><p className="font-semibold">{selected.orderNumber || selected.orderId?.slice(0, 8) || '—'}</p></div>
              <div><span className="text-muted-foreground uppercase text-[10px]">Reason</span><p className="font-semibold">{selected.reasonCode || '—'}</p></div>
              <div><span className="text-muted-foreground uppercase text-[10px]">Requested</span><p>{selected.requestedAt ? new Date(selected.requestedAt).toLocaleString() : '—'}</p></div>
              <div><span className="text-muted-foreground uppercase text-[10px]">Received</span><p>{selected.receivedAt ? new Date(selected.receivedAt).toLocaleString() : '—'}</p></div>
            </div>
            {selected.notes && (
              <div className="text-[13px]"><span className="text-muted-foreground uppercase text-[10px]">Notes</span><p className="mt-1">{selected.notes}</p></div>
            )}
            {selected.lines.length > 0 && (
              <div>
                <p className="text-muted-foreground uppercase text-[10px] mb-2">Return Lines</p>
                <table className="w-full text-[13px] border-collapse">
                  <thead><tr className="border-b border-border text-[11px] uppercase text-muted-foreground">
                    <th className="text-left py-1">SKU</th><th className="text-right py-1">Requested</th><th className="text-right py-1">Received</th><th className="text-right py-1">Approved</th>
                  </tr></thead>
                  <tbody>{selected.lines.map((l) => (
                    <tr key={l.lineId} className="border-b border-border/50">
                      <td className="py-1.5 font-mono text-[12px]">{l.skuId.slice(0, 8)}</td>
                      <td className="text-right py-1.5">{l.quantityRequested}</td>
                      <td className="text-right py-1.5">{l.quantityReceived}</td>
                      <td className="text-right py-1.5">{l.quantityApproved}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            <div>
              <p className="text-muted-foreground uppercase text-[10px] mb-2">Resolution Notes</p>
              <textarea
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                rows={3}
                className="w-full border border-border bg-card p-2 text-[13px] focus:outline-none"
                placeholder="Inspection notes…"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => doReview('approved_for_refund')} disabled={reviewReturn.isPending} className="h-9 px-4 bg-black text-white text-[12px] uppercase font-semibold hover:bg-muted">Approve Refund</button>
              <button onClick={() => doReview('restocked')} disabled={reviewReturn.isPending} className="h-9 px-4 border border-border text-[12px] uppercase font-semibold hover:bg-accent/50">Restock</button>
              <button onClick={() => doReview('rejected')} disabled={reviewReturn.isPending} className="h-9 px-4 border border-border text-[12px] uppercase font-semibold hover:bg-accent/50 text-destructive">Reject</button>
              <button onClick={() => doReview('completed')} disabled={reviewReturn.isPending} className="h-9 px-4 border border-border text-[12px] uppercase font-semibold hover:bg-accent/50">Complete</button>
            </div>
          </div>
        </div>
      )}

      {/* 3-Step Workflow Banner */}
      <div className="border border-border bg-card p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h3 className="font-display font-semibold tracking-tight text-[13px] text-foreground">3-Step Return Resolution Workflow</h3>
          <span className="text-[10px] tabular-nums text-foreground font-semibold">OMS AUTO-SYNC ACTIVE</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[13px] tabular-nums">
          <div className="p-3 border border-border bg-muted/30 space-y-1">
            <p className="font-semibold uppercase text-[11px] text-foreground">01. Condition &amp; Seal Verification</p>
            <p className="text-[11px] text-muted-foreground font-sans">Inspect hygienic packaging, hair-free status on brushes, and seal integrity.</p>
          </div>
          <div className="p-3 border border-border bg-muted/30 space-y-1">
            <p className="font-semibold uppercase text-[11px] text-foreground">02. Automated Inventory Restock</p>
            <p className="text-[11px] text-muted-foreground font-sans">One-click reintegration updates stock levels across POS and E-Commerce catalog.</p>
          </div>
          <div className="p-3 border border-border bg-muted/30 space-y-1">
            <p className="font-semibold uppercase text-[11px] text-foreground">03. Instant Credit or Card Refund</p>
            <p className="text-[11px] text-muted-foreground font-sans">Generate digital store credit voucher or dispatch automated refund payload.</p>
          </div>
        </div>
      </div>
    </div>
  );
};
