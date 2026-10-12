'use client';

import { useEffect, useState } from 'react';
import { Search, Check, X, Store, Clock } from 'lucide-react';

type Listing = {
  id: string;
  name: string;
  seller: string;
  price: number | null;
  status: string;
  submittedAt: string | null;
};

type ActionState = 'idle' | 'queued' | 'unavailable';

const STATUS_STYLES: Record<string, string> = {
  'pending-review': 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
  rejected: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
  flagged: 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300',
};

const money = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

export default function ListingsPage() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [actionState, setActionState] = useState<Record<string, ActionState>>({});
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/listings')
      .then(r => r.json())
      .then(d => {
        setListings(Array.isArray(d.rows) ? d.rows : []);
        setNote(typeof d.note === 'string' ? d.note : null);
      })
      .catch(() => setNote('Could not reach the listings service — showing an empty queue.'))
      .finally(() => setLoading(false));
  }, []);

  const decide = async (listing: Listing, action: 'approve' | 'reject') => {
    setActionMsg(null);
    setActionState(s => ({ ...s, [listing.id]: 'queued' }));
    try {
      const r = await fetch('/api/admin/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, listingId: listing.id }),
      });
      if (r.status === 501) {
        setActionState(s => ({ ...s, [listing.id]: 'unavailable' }));
        setActionMsg('Review workflow is not implemented yet — the action was not recorded.');
        return;
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setActionState(s => ({ ...s, [listing.id]: 'idle' }));
        setActionMsg(d.error || 'The action could not be completed.');
        return;
      }
      // Backend accepted it — reflect the new status locally.
      setListings(ls => ls.map(l => l.id === listing.id ? { ...l, status: action === 'approve' ? 'approved' : 'rejected' } : l));
      setActionState(s => ({ ...s, [listing.id]: 'idle' }));
    } catch {
      setActionState(s => ({ ...s, [listing.id]: 'idle' }));
      setActionMsg('Network error — the action was not recorded.');
    }
  };

  const filtered = listings.filter(l => {
    const s = search.toLowerCase();
    const matchesSearch = !s || l.name.toLowerCase().includes(s) || l.seller.toLowerCase().includes(s);
    const matchesStatus = statusFilter === 'all' || l.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const counts = listings.reduce<Record<string, number>>((acc, l) => {
    acc[l.status] = (acc[l.status] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Store className="size-6" /> Seller Listings
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Review product listings submitted by marketplace sellers.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-card border border-border rounded-lg px-3 py-2">
            <Search className="size-4 text-muted-foreground" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search listings…"
              className="bg-transparent outline-none text-[13px] w-48"
            />
          </div>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="bg-card border border-border rounded-lg px-3 py-2 text-[13px]"
          >
            <option value="all">All statuses ({listings.length})</option>
            {Object.keys(counts).map(s => (
              <option key={s} value={s}>{s} ({counts[s]})</option>
            ))}
          </select>
        </div>
      </div>

      {note && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 text-[13px] text-amber-800 dark:text-amber-200">
          {note}
        </div>
      )}

      {actionMsg && (
        <div className="bg-muted border border-border rounded-xl px-4 py-3 text-[13px] text-foreground flex items-center gap-2">
          <Clock className="size-4 text-muted-foreground" /> {actionMsg}
        </div>
      )}

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <Store className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No listings in the review queue</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Seller-submitted listings will appear here for approval once the seller onboarding workflow is configured.
          </p>
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Listing</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Seller</th>
                <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Price</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Submitted</th>
                <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(l => {
                const st = actionState[l.id] || 'idle';
                return (
                  <tr key={l.id} className="border-t border-border hover:bg-muted/50">
                    <td className="p-3 font-medium">{l.name}</td>
                    <td className="p-3 text-muted-foreground">{l.seller}</td>
                    <td className="p-3 text-right text-muted-foreground">{money(l.price)}</td>
                    <td className="p-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_STYLES[l.status] || 'bg-muted text-muted-foreground'}`}>
                        {l.status}
                      </span>
                    </td>
                    <td className="p-3 text-muted-foreground">{when(l.submittedAt)}</td>
                    <td className="p-3 text-right whitespace-nowrap">
                      {st === 'unavailable' ? (
                        <span className="text-[11px] text-muted-foreground italic">Unavailable</span>
                      ) : (
                        <>
                          <button
                            onClick={() => decide(l, 'approve')}
                            disabled={st !== 'idle'}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-[12px] font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer mr-2"
                          >
                            <Check className="size-3.5" /> {st === 'queued' ? 'Queued…' : 'Approve'}
                          </button>
                          <button
                            onClick={() => decide(l, 'reject')}
                            disabled={st !== 'idle'}
                            className="inline-flex items-center gap-1 px-3 py-1.5 border border-red-300 text-red-700 dark:text-red-300 rounded-lg text-[12px] font-semibold hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer"
                          >
                            <X className="size-3.5" /> {st === 'queued' ? 'Queued…' : 'Reject'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
