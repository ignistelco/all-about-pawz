'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Store, ShieldCheck, Package, ShoppingBag, Wallet, AlertTriangle } from 'lucide-react';
import { SellerStatusBadge } from '../page';

type Seller = {
  id: string;
  seller_type: string | null;
  legal_name: string | null;
  display_name: string;
  slug: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  tax_id_last4: string | null;
  commission_rate: number | null;
  status: string;
  approved_at: string | null;
  approved_by: string | null;
  created_at: string | null;
  updated_at: string | null;
};

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-[13px] mt-0.5">{value || '—'}</div>
    </div>
  );
}

function EmptySection({ icon: Icon, title, message }: { icon: React.ElementType; title: string; message: string }) {
  return (
    <div className="bg-card border border-border rounded-xl p-6">
      <h3 className="text-[14px] font-semibold flex items-center gap-2"><Icon className="size-4 text-muted-foreground" /> {title}</h3>
      <div className="mt-3 text-center py-6">
        <Icon className="size-8 mx-auto text-muted-foreground/30" />
        <p className="text-[13px] text-muted-foreground mt-2">{message}</p>
      </div>
    </div>
  );
}

export default function SellerDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;
  const [seller, setSeller] = useState<Seller | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    fetch(`/api/admin/sellers?id=${encodeURIComponent(id)}`)
      .then(r => r.json())
      .then(d => {
        if (d.error) setError(d.error);
        else setSeller(d.seller);
      })
      .catch(() => setError('Failed to load seller.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [id]);

  const act = async (action: 'approve' | 'suspend' | 'reject') => {
    const label = action === 'approve' ? 'approve' : action === 'suspend' ? 'suspend' : 'reject';
    if (!window.confirm(`Are you sure you want to ${label} this seller?`)) return;
    setActing(true);
    setError(null);
    try {
      const r = await fetch('/api/admin/sellers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id }),
      });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || 'Action failed');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <button onClick={() => router.push('/admin/sellers')}
        className="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground cursor-pointer">
        <ArrowLeft className="size-4" /> Back to sellers
      </button>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : error && !seller ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <Store className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">{error}</p>
          <button onClick={() => router.push('/admin/sellers')}
            className="mt-4 px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold cursor-pointer">
            Back to Sellers
          </button>
        </div>
      ) : seller ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
                <Store className="size-6" /> {seller.display_name}
              </h1>
              <p className="text-[13px] text-muted-foreground mt-1">
                {seller.legal_name && seller.legal_name !== seller.display_name ? `${seller.legal_name} · ` : ''}
                {seller.slug ? `@${seller.slug}` : 'No store slug'} · Seller since{' '}
                {seller.created_at ? new Date(seller.created_at).toLocaleDateString() : '—'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <SellerStatusBadge status={seller.status} />
              {seller.status === 'pending' && (
                <>
                  <button disabled={acting} onClick={() => act('reject')}
                    className="px-3.5 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer disabled:opacity-50">
                    Reject
                  </button>
                  <button disabled={acting} onClick={() => act('approve')}
                    className="px-3.5 py-2 bg-emerald-600 text-white rounded-lg text-[13px] font-semibold hover:bg-emerald-700 cursor-pointer disabled:opacity-50">
                    Approve
                  </button>
                </>
              )}
              {seller.status === 'approved' && (
                <button disabled={acting} onClick={() => act('suspend')}
                  className="px-3.5 py-2 bg-red-600 text-white rounded-lg text-[13px] font-semibold hover:bg-red-700 cursor-pointer disabled:opacity-50">
                  Suspend
                </button>
              )}
              {seller.status === 'suspended' && (
                <button disabled={acting} onClick={() => act('approve')}
                  className="px-3.5 py-2 bg-emerald-600 text-white rounded-lg text-[13px] font-semibold hover:bg-emerald-700 cursor-pointer disabled:opacity-50">
                    Reinstate
                  </button>
              )}
            </div>
          </div>

          {error && <div className="text-[13px] text-red-600">{error}</div>}

          {/* Profile card */}
          <div className="bg-card border border-border rounded-xl p-6">
            <h3 className="text-[14px] font-semibold mb-4">Seller Profile</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Field label="Display name" value={seller.display_name} />
              <Field label="Legal name" value={seller.legal_name} />
              <Field label="Seller type" value={seller.seller_type ? <span className="capitalize">{seller.seller_type.replace(/_/g, ' ')}</span> : null} />
              <Field label="Store slug" value={seller.slug} />
              <Field label="Email" value={seller.email} />
              <Field label="Phone" value={seller.phone} />
              <Field label="Website" value={seller.website && (
                <a href={seller.website.startsWith('http') ? seller.website : `https://${seller.website}`}
                  target="_blank" rel="noreferrer" className="text-primary hover:underline">{seller.website}</a>
              )} />
              <Field label="Tax ID" value={seller.tax_id_last4 ? `•••–${seller.tax_id_last4}` : null} />
              <Field label="Commission rate" value={seller.commission_rate != null ? `${Number(seller.commission_rate).toFixed(2)}%` : null} />
            </div>
          </div>

          {/* Verification status */}
          <div className="bg-card border border-border rounded-xl p-6">
            <h3 className="text-[14px] font-semibold flex items-center gap-2 mb-4">
              <ShieldCheck className="size-4 text-muted-foreground" /> Verification
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Field label="Status" value={<SellerStatusBadge status={seller.status} />} />
              <Field label="Approved at" value={seller.approved_at ? new Date(seller.approved_at).toLocaleString() : null} />
              <Field label="Approved by" value={seller.approved_by} />
              <Field label="Last updated" value={seller.updated_at ? new Date(seller.updated_at).toLocaleString() : null} />
            </div>
          </div>

          {/* Sub-sections — seller_profiles, seller_listings, seller_payouts, violations, appeals
              tables do not exist yet; these render empty states rather than crashing. */}
          <div className="grid md:grid-cols-2 gap-4">
            <EmptySection icon={Package} title="Listings" message="No listings yet. Product listings for this seller will appear here." />
            <EmptySection icon={ShoppingBag} title="Orders" message="No orders yet. Orders placed with this seller will appear here." />
            <EmptySection icon={Wallet} title="Payouts" message="No payouts yet. Payout history for this seller will appear here." />
            <EmptySection icon={AlertTriangle} title="Violations" message="No violations on record. Policy violations and appeals will appear here." />
          </div>
        </>
      ) : null}
    </div>
  );
}
