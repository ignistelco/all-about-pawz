'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Banknote, ClipboardList, FileText, Inbox, Percent, Search, ShieldCheck, Store, Wallet } from 'lucide-react';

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

type Application = {
  id: string;
  business_name: string;
  contact_name: string;
  email: string;
  phone: string | null;
  partner_type: string;
  status: string;
  notes: string | null;
  created_at: string;
  filed_type: string | null;
};

type Counts = { all: number; applied: number; approved: number; suspended: number; closed: number; applications: number; reactivations: number };

// The sellers.status lifecycle — 'applied' is an application awaiting a
// decision; rejection lives on the application record, never here.
const STATUSES = ['all', 'applied', 'approved', 'suspended', 'closed'] as const;

// Sunny's seller types (Tree A, Step 4) an application can be approved under.
const TYPE_OPTIONS = [
  { value: 'manufacturer_brand', label: 'Manufacturer brand' },
  { value: 'supplier', label: 'Supplier' },
  { value: 'reseller', label: 'Reseller' },
  { value: 'drop_shipper', label: 'Drop shipper' },
];

export function SellerStatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
    applied: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    new: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    submitted: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    suspended: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
    closed: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
    rejected: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${styles[status] || styles.closed}`}>
      {status}
    </span>
  );
}

export default function SellersPage() {
  const router = useRouter();
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [counts, setCounts] = useState<Counts>({ all: 0, applied: 0, approved: 0, suspended: 0, closed: 0, applications: 0, reactivations: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>('all');
  const [stype, setStype] = useState<string>('all');
  const [types, setTypes] = useState<string[]>([]);
  const [appTypes, setAppTypes] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    // A1 · Reactivations is a VIEW (suspended/closed with prior approved
    // history), selected by its own button below — not a status value.
    if (status === 'reactivations') params.set('view', 'reactivations');
    else if (status !== 'all') params.set('status', status);
    if (stype !== 'all') params.set('type', stype);
    return fetch(`/api/admin/sellers?${params.toString()}`)
      .then(r => r.json())
      .then(d => {
        setSellers(Array.isArray(d.rows) ? d.rows : []);
        setApplications(Array.isArray(d.applications) ? d.applications : []);
        if (d.counts) setCounts(d.counts);
        if (Array.isArray(d.types)) setTypes(d.types);
      })
      .catch(() => { setSellers([]); setApplications([]); })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let cancelled = false;
    load().then(() => { if (cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, stype]);

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    load();
  };

  const decide = async (applicationId: string, action: 'approve_application' | 'reject_application') => {
    setActing(true);
    setError(null);
    try {
      const body: Record<string, string> = { action, application_id: applicationId };
      if (action === 'approve_application') {
        const t = appTypes[applicationId];
        if (t) body.seller_type = t;
      } else {
        if (reason.trim()) body.reason = reason.trim();
      }
      const r = await fetch('/api/admin/sellers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || 'Action failed');
      setRejecting(null);
      setReason('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Store className="size-6" /> Seller Management
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">Review marketplace seller applications and manage seller accounts.</p>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2">
          <Link href="/admin/sellers/review-queue" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
            <Inbox className="size-4" /> Seller Review Queue — applications, verification &amp; listings in one place
          </Link>
          <Link href="/admin/sellers/reinstatements" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
            <ShieldCheck className="size-4" /> Reinstatements — requests &amp; decisions
          </Link>
          <Link href="/admin/sellers/verification" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
            <ShieldCheck className="size-4" /> Verification desk — KYC filings &amp; brand authorizations
          </Link>
          <Link href="/admin/sellers/payments" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
            <Wallet className="size-4" /> Seller Payments — standing, holds &amp; reserves
          </Link>
          <Link href="/admin/payouts" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
            <Banknote className="size-4" /> Payout Management — schedule, final settlement, failed
          </Link>
          <Link href="/admin/fees" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
            <Percent className="size-4" /> Fee schedules
          </Link>
          <Link href="/admin/sellers/tax" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
            <FileText className="size-4" /> Tax Oversight — W-9 collection &amp; 1099-K records
          </Link>
          <Link href="/admin/sellers/remediation" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
            <ClipboardList className="size-4" /> Remediation plans — KPI/violation plans, deadlines &amp; completion (A4)
          </Link>
        </div>
      </div>

      {/* A1 · Seller Queue — applications awaiting a decision */}
      <section className="bg-card border border-border rounded-xl">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-border">
          <Inbox className="size-4 text-muted-foreground" />
          <h2 className="text-[14px] font-semibold">Application Queue</h2>
          <span className="text-[12px] text-muted-foreground">
            {counts.applications} awaiting a decision
          </span>
        </div>
        {error && <div className="px-5 pt-3 text-[13px] text-red-600">{error}</div>}
        {loading ? (
          <div className="px-5 py-6 text-muted-foreground text-[13px]">Loading…</div>
        ) : applications.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground">
            No applications are waiting. New seller applications filed on the site or at onboarding Step 4 appear here.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {applications.map(a => {
              const chosen = appTypes[a.id] ?? a.filed_type ?? '';
              return (
                <li key={a.id} className="px-5 py-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-[14px] font-medium">{a.business_name}</div>
                      <div className="text-[12px] text-muted-foreground">
                        {a.contact_name} · {a.email}{a.phone ? ` · ${a.phone}` : ''} · filed{' '}
                        {a.created_at ? new Date(a.created_at).toLocaleDateString() : '—'}
                      </div>
                    </div>
                    <SellerStatusBadge status={a.status} />
                  </div>
                  {a.notes && (
                    <p className="text-[12px] text-muted-foreground whitespace-pre-line bg-muted/50 rounded-lg px-3 py-2">
                      {a.notes}
                    </p>
                  )}
                  {rejecting === a.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={reason}
                        onChange={e => setReason(e.target.value)}
                        placeholder="Reason for rejection (recorded on the application)"
                        className="flex-1 min-w-[240px] border border-border rounded-lg px-3 py-2 text-[13px] bg-card"
                      />
                      <button disabled={acting} onClick={() => decide(a.id, 'reject_application')}
                        className="px-3.5 py-2 bg-red-600 text-white rounded-lg text-[13px] font-semibold hover:bg-red-700 cursor-pointer disabled:opacity-50">
                        Confirm rejection
                      </button>
                      <button disabled={acting} onClick={() => { setRejecting(null); setReason(''); }}
                        className="px-3.5 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer disabled:opacity-50">
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={chosen}
                        disabled={acting}
                        onChange={e => setAppTypes(t => ({ ...t, [a.id]: e.target.value }))}
                        className="border border-border rounded-lg px-2 py-2 text-[13px] bg-card"
                        title="Seller type to approve under"
                      >
                        <option value="">Seller type…</option>
                        {TYPE_OPTIONS.map(o => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                      <button disabled={acting || !chosen} onClick={() => decide(a.id, 'approve_application')}
                        className="px-3.5 py-2 bg-emerald-600 text-white rounded-lg text-[13px] font-semibold hover:bg-emerald-700 cursor-pointer disabled:opacity-50">
                        Approve
                      </button>
                      <button disabled={acting} onClick={() => setRejecting(a.id)}
                        className="px-3.5 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer disabled:opacity-50">
                        Reject
                      </button>
                      {a.filed_type && (
                        <span className="text-[12px] text-muted-foreground">
                          Filed as {a.filed_type.replace(/_/g, ' ')}
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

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
              className={`px-3 py-1.5 rounded-lg text-[12px] font-medium capitalize cursor-pointer ${
                status === s ? 'bg-brand-teal/10 text-brand-teal' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {s}{s !== 'all' && counts[s as keyof Counts] > 0 ? ` (${counts[s as keyof Counts]})` : ''}
            </button>
          ))}
          {/* A1 · Reactivations — suspended/closed sellers with prior approved history */}
          <button
            onClick={() => setStatus('reactivations')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium cursor-pointer ${
              status === 'reactivations' ? 'bg-brand-teal/10 text-brand-teal' : 'text-muted-foreground hover:text-foreground'
            }`}
            title="Suspended or closed sellers who were previously approved — the reactivation population"
          >
            Reactivations{counts.reactivations > 0 ? ` (${counts.reactivations})` : ''}
          </button>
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
            {search || status !== 'all' ? 'Try a different search or status filter.' : 'Approved seller applications land here as seller accounts.'}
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
