'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Store } from 'lucide-react';

type Seller = {
  id: string;
  seller_type: string | null;
  legal_name: string | null;
  display_name: string;
  slug: string | null;
  email: string | null;
  commission_rate: number | null;
  status: string;
  created_at: string;
};

type Counts = { all: number; pending: number; approved: number; suspended: number; rejected: number };

const STATUSES = ['all', 'pending', 'approved', 'suspended', 'rejected'] as const;

export function SellerStatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
    pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    suspended: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
    rejected: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${styles[status] || styles.rejected}`}>
      {status}
    </span>
  );
}

export default function SellersPage() {
  const router = useRouter();
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [counts, setCounts] = useState<Counts>({ all: 0, pending: 0, approved: 0, suspended: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>('all');
  const [stype, setStype] = useState<string>('all');
  const [types, setTypes] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    if (status !== 'all') params.set('status', status);
    if (stype !== 'all') params.set('type', stype);
    fetch(`/api/admin/sellers?${params.toString()}`)
      .then(r => r.json())
      .then(d => {
        if (cancelled) return;
        setSellers(Array.isArray(d.rows) ? d.rows : []);
        if (d.counts) setCounts(d.counts);
        if (Array.isArray(d.types)) setTypes(d.types);
      })
      .catch(() => { if (!cancelled) setSellers([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [status, stype]);

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    if (status !== 'all') params.set('status', status);
    if (stype !== 'all') params.set('type', stype);
    fetch(`/api/admin/sellers?${params.toString()}`)
      .then(r => r.json())
      .then(d => {
        setSellers(Array.isArray(d.rows) ? d.rows : []);
        if (d.counts) setCounts(d.counts);
        if (Array.isArray(d.types)) setTypes(d.types);
      })
      .catch(() => setSellers([]))
      .finally(() => setLoading(false));
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Store className="size-6" /> Seller Management
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">Review marketplace seller applications and manage seller accounts.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <form onSubmit={onSearch} className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search sellers by name, email, slug…"
            className="w-full border border-border rounded-lg pl-9 pr-3 py-2 text-[13px] bg-card"
          />
        </form>
        <div className="flex items-center gap-1 border border-border rounded-lg p-1 bg-card">
          {STATUSES.map(s => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={`px-3 py-1.5 rounded-md text-[12px] font-medium capitalize cursor-pointer ${
                status === s ? 'bg-ink text-white' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {s}{s !== 'all' && counts[s as keyof Counts] > 0 ? ` (${counts[s as keyof Counts]})` : ''}
            </button>
          ))}
        </div>
        <select
          value={stype}
          onChange={e => setStype(e.target.value)}
          className="border border-border rounded-lg px-3 py-2 text-[13px] bg-card"
          title="Filter by partner type"
        >
          <option value="all">All types</option>
          {types.map(t => (
            <option key={t} value={t} className="capitalize">
              {t.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
        <button
          onClick={() => router.push('/admin/sellers/feed')}
          className="px-3.5 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer"
        >
          Seller Feed
        </button>
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : sellers.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <Store className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No sellers found</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            {search || status !== 'all' ? 'Try a different search or status filter.' : 'Seller applications will appear here once the marketplace onboarding opens.'}
          </p>
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Seller</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Type</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Email</th>
                <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Commission</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Created</th>
              </tr>
            </thead>
            <tbody>
              {sellers.map(s => (
                <tr key={s.id} onClick={() => router.push(`/admin/sellers/${s.id}`)}
                  className="border-t border-border hover:bg-muted/50 cursor-pointer">
                  <td className="p-3">
                    <div className="font-medium">{s.display_name}</div>
                    {s.legal_name && s.legal_name !== s.display_name && (
                      <div className="text-[12px] text-muted-foreground">{s.legal_name}</div>
                    )}
                  </td>
                  <td className="p-3 text-muted-foreground capitalize">{s.seller_type?.replace(/_/g, ' ') || '—'}</td>
                  <td className="p-3 text-muted-foreground">{s.email || '—'}</td>
                  <td className="p-3 text-right text-muted-foreground">
                    {s.commission_rate != null ? `${Number(s.commission_rate).toFixed(2)}%` : '—'}
                  </td>
                  <td className="p-3"><SellerStatusBadge status={s.status} /></td>
                  <td className="p-3 text-muted-foreground text-[12px]">
                    {s.created_at ? new Date(s.created_at).toLocaleDateString() : '—'}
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
