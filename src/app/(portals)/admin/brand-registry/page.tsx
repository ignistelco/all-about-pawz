'use client';

import { useCallback, useEffect, useState } from 'react';
import { Search, Tag, X, ExternalLink } from 'lucide-react';

// ============================================================================
// B4 · Brand Registry — the registry face over public.brands (401 rows).
// Authorization decisions are recorded at the verification desk
// (/admin/sellers/verification); this page is where a reviewer sees a
// brand's whole recorded state — registry fields, who holds (or has
// requested) authorization to sell it, and its live footprint — before
// deciding or while verifying an opt-out claim.
//
// The opt-out list IS established (public.brand_opt_outs, LIVE via
// migration 20261060): claims filed on the public page (/brand-opt-out)
// are recorded in the registry, and the claims queue below is where they
// are verified and applied. An applied opt-out is enforced at the seller
// brand gate and outranks every seller authorization for the brand.
// ============================================================================

type RegistryRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  pricingTier: string | null;
  wholesaleConfirmed: boolean;
  website: string | null;
  authorizations: { total: number; pending: number; approved: number; rejected: number; expired: number };
  footprint: { listings: number; catalogItems: number };
  optOut: { applied: boolean; strength: string | null; pending: number; recorded: number };
};

type OptOutClaim = {
  id: string;
  brandId: string;
  brandName: string;
  brandSlug: string;
  strength: string;
  status: string;
  claimant: {
    name: string; email: string; phone: string | null; company: string | null;
    isAgent: boolean; representedOwner: string | null;
  };
  trademarkRegistration: string | null;
  attestation: { authority: boolean; accuracy: boolean; signed: boolean };
  claimTicketRef: string | null;
  details: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  appliedAt: string | null;
  decisionReason: string | null;
  createdAt: string;
};

type BrandDetail = {
  brand: {
    id: string; name: string; slug: string; description: string | null;
    website: string | null; pricingTier: string | null; wholesaleConfirmed: boolean;
    status: string; publishedAt: string | null; createdAt: string; updatedAt: string;
  };
  authorizations: {
    id: string; seller: string; sellerStatus: string; sellerType: string;
    authorizationType: string; evidenceUrl: string | null; status: string;
    validFrom: string | null; validUntil: string | null;
    reviewedBy: string | null; reviewedAt: string | null; createdAt: string;
  }[];
  footprint: {
    attribution: string; sameNameBrands: number;
    listings: { id: string; title: string; sku: string; status: string; suppressionReason: string | null; seller: string }[];
    catalogItems: number;
    catalogSample: { name: string; sku: string; active: boolean }[];
  };
  optOut: {
    established: boolean;
    recordedState: string;
    appliedStrength: string | null;
    claims: {
      id: string; strength: string; status: string;
      claimantName: string; claimantEmail: string; claimantCompany: string | null;
      isAgent: boolean; representedOwner: string | null;
      trademarkRegistration: string | null;
      attestation: { authority: boolean; accuracy: boolean; signed: boolean };
      claimTicketRef: string | null;
      verifiedBy: string | null; verifiedAt: string | null;
      appliedAt: string | null; decisionReason: string | null;
      createdAt: string;
    }[];
    note: string;
  };
  decisionsSeat: string;
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300' },
  published: { label: 'Published', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300' },
  suspended: { label: 'Suspended', cls: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300' },
  pending: { label: 'Pending', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300' },
  approved: { label: 'Approved', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300' },
  rejected: { label: 'Rejected', cls: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300' },
  expired: { label: 'Expired', cls: 'bg-stone-200 text-stone-600 dark:bg-stone-800 dark:text-stone-400' },
  filed: { label: 'Filed', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300' },
  verified: { label: 'Verified', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300' },
  applied: { label: 'Applied', cls: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300' },
  withdrawn: { label: 'Withdrawn', cls: 'bg-stone-200 text-stone-600 dark:bg-stone-800 dark:text-stone-400' },
};

const STRENGTH_LABEL: Record<string, string> = {
  ever: 'Never sell',
  by_approval: 'By approval only',
};

const chip = (status: string) => {
  const m = STATUS_META[status] || STATUS_META.draft;
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${m.cls}`}>{m.label}</span>;
};

const FILTERS = [
  { key: '', label: 'All brands' },
  { key: 'draft', label: 'Draft' },
  { key: 'published', label: 'Published' },
  { key: 'suspended', label: 'Suspended' },
];

export default function BrandRegistryPage() {
  const [rows, setRows] = useState<RegistryRow[]>([]);
  const [summary, setSummary] = useState<{ total: number; byStatus: Record<string, number>; distinctNames: number; duplicateNames: number } | null>(null);
  const [optOutNote, setOptOutNote] = useState<string>('');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<BrandDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [claims, setClaims] = useState<OptOutClaim[]>([]);
  const [claimCounts, setClaimCounts] = useState<Record<string, number> | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [claimBusy, setClaimBusy] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (debounced) params.set('q', debounced);
      const res = await fetch(`/api/admin/brand-registry?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load the registry');
      setRows(json.rows || []);
      setSummary(json.summary || null);
      setOptOutNote(json.optOut?.note || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, debounced]);

  useEffect(() => { load(); }, [load]);

  const loadClaims = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/brand-registry/opt-outs');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load opt-out claims');
      setClaims(json.claims || []);
      setClaimCounts(json.counts || null);
    } catch (e) {
      setClaimError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => { loadClaims(); }, [loadClaims]);

  const decideClaim = async (claim: OptOutClaim, action: 'verify' | 'apply' | 'reject' | 'withdraw') => {
    const reason = (rejectReasons[claim.id] || '').trim();
    if (action === 'reject' && !reason) {
      setClaimError('Rejecting a claim requires a decision reason.');
      return;
    }
    setClaimBusy(claim.id);
    setClaimError(null);
    try {
      const res = await fetch('/api/admin/brand-registry/opt-outs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, claim_id: claim.id, reason: reason || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Decision failed');
      await loadClaims();
      await load();
    } catch (e) {
      setClaimError(e instanceof Error ? e.message : String(e));
    } finally {
      setClaimBusy(null);
    }
  };

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await fetch(`/api/admin/brand-registry/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load brand detail');
      setDetail(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-1 flex items-center gap-2">
        <Tag className="h-5 w-5 text-orange-600" />
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Brand Registry</h1>
      </div>
      <p className="mb-4 text-sm text-stone-500">
        Every brand sellers can declare against at onboarding. Authorization decisions are recorded at the{' '}
        <a className="text-orange-700 underline" href="/admin/sellers/verification">verification desk</a> — this
        registry is the whole-record view behind those decisions.
      </p>

      <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-200">
        <strong>Brand opt-out list: established.</strong> {optOutNote}
      </div>

      <div className="mb-6 rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-950">
        <h2 className="mb-1 text-sm font-semibold text-stone-800 dark:text-stone-200">
          Opt-out claims queue
          {claimCounts && (
            <span className="ml-2 font-normal text-stone-500">
              {claimCounts.filed} filed · {claimCounts.verified} verified · {claimCounts.applied} applied
            </span>
          )}
        </h2>
        <p className="mb-3 text-sm text-stone-500">
          Claims are recorded from the public page and decided here. Applying an opt-out notifies every seller
          holding an approved authorization for the brand — the authorization itself is never altered; the
          brand gate enforces the opt-out above it.
        </p>
        {claimError && <div className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{claimError}</div>}
        {claims.length === 0 ? (
          <p className="text-sm text-stone-500">
            No claims recorded. A claim whose brand does not resolve against the registry is worked as a
            Support Desk case instead and never appears here.
          </p>
        ) : (
          <div className="space-y-3">
            {claims.map((cl) => (
              <div key={cl.id} className="rounded-lg border border-stone-200 px-4 py-3 dark:border-stone-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-stone-900 dark:text-stone-100">{cl.brandName}</span>
                  <span className="text-xs text-stone-400">/{cl.brandSlug}</span>
                  {chip(cl.status)}
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700 dark:bg-stone-800 dark:text-stone-300">
                    {STRENGTH_LABEL[cl.strength] || cl.strength}
                  </span>
                  <span className="text-xs text-stone-400">
                    filed {cl.createdAt.slice(0, 10)}
                    {cl.claimTicketRef && <> · case {cl.claimTicketRef}</>}
                  </span>
                </div>
                <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                  {cl.claimant.name} &lt;{cl.claimant.email}&gt;
                  {cl.claimant.company && <> · {cl.claimant.company}</>}
                  {cl.claimant.isAgent && <> · agent for {cl.claimant.representedOwner || 'the brand owner'}</>}
                  {cl.trademarkRegistration && <> · TM {cl.trademarkRegistration}</>}
                </p>
                <p className="mt-0.5 text-xs text-stone-400">
                  Attested: authority {cl.attestation.authority ? 'yes' : 'NO'} · accuracy {cl.attestation.accuracy ? 'yes' : 'NO'} · signed {cl.attestation.signed ? 'yes' : 'NO'}
                  {cl.verifiedAt && <> · verified {cl.verifiedAt.slice(0, 10)}</>}
                  {cl.appliedAt && <> · applied {cl.appliedAt.slice(0, 10)}</>}
                  {cl.decisionReason && <> · decision: {cl.decisionReason}</>}
                </p>
                {(cl.status === 'filed' || cl.status === 'verified') && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {cl.status === 'filed' && (
                      <button
                        onClick={() => decideClaim(cl, 'verify')}
                        disabled={claimBusy === cl.id}
                        className="rounded-md bg-stone-900 px-3 py-1.5 text-sm text-white disabled:opacity-50 dark:bg-stone-100 dark:text-stone-900"
                      >
                        Verify
                      </button>
                    )}
                    {cl.status === 'verified' && (
                      <button
                        onClick={() => decideClaim(cl, 'apply')}
                        disabled={claimBusy === cl.id}
                        className="rounded-md bg-red-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                      >
                        Apply opt-out
                      </button>
                    )}
                    <button
                      onClick={() => decideClaim(cl, 'withdraw')}
                      disabled={claimBusy === cl.id}
                      className="rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-600 disabled:opacity-50 dark:border-stone-700 dark:text-stone-300"
                    >
                      Withdraw
                    </button>
                    <input
                      value={rejectReasons[cl.id] || ''}
                      onChange={(e) => setRejectReasons((r) => ({ ...r, [cl.id]: e.target.value }))}
                      placeholder="Reason (required to reject)"
                      className="w-56 rounded-md border border-stone-300 px-2 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900"
                    />
                    <button
                      onClick={() => decideClaim(cl, 'reject')}
                      disabled={claimBusy === cl.id}
                      className="rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-700 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {summary && (
        <div className="mb-4 flex flex-wrap gap-4 text-sm text-stone-600 dark:text-stone-300">
          <span><strong className="text-stone-900 dark:text-stone-100">{summary.total}</strong> brands registered</span>
          <span>Draft <strong>{summary.byStatus.draft ?? 0}</strong></span>
          <span>Published <strong>{summary.byStatus.published ?? 0}</strong></span>
          <span>Suspended <strong>{summary.byStatus.suspended ?? 0}</strong></span>
          {summary.duplicateNames > 0 && (
            <span>{summary.duplicateNames} rows share a name with another registered brand (footprint below is attributed by brand-name text)</span>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or slug…"
            className="w-64 rounded-md border border-stone-300 py-2 pl-9 pr-3 text-sm dark:border-stone-700 dark:bg-stone-900"
          />
        </div>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setStatusFilter(f.key)}
            className={`rounded-full px-3 py-1.5 text-sm ${statusFilter === f.key ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'border border-stone-300 text-stone-600 dark:border-stone-700 dark:text-stone-300'}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-950">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-400 dark:border-stone-800">
              <th className="px-4 py-3">Brand</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Authorizations</th>
              <th className="px-4 py-3">Listings</th>
              <th className="px-4 py-3">Catalog items</th>
              <th className="px-4 py-3">Opt-out</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-stone-400">Loading the registry…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-stone-400">No brands match.</td></tr>
            ) : rows.map((r) => (
              <tr
                key={r.id}
                onClick={() => openDetail(r.id)}
                className="cursor-pointer border-b border-stone-100 hover:bg-stone-50 dark:border-stone-900 dark:hover:bg-stone-900/50"
              >
                <td className="px-4 py-3">
                  <div className="font-medium text-stone-900 dark:text-stone-100">{r.name}</div>
                  <div className="text-xs text-stone-400">/{r.slug}{r.pricingTier ? ` · ${r.pricingTier}` : ''}{r.wholesaleConfirmed ? ' · wholesale confirmed' : ''}</div>
                </td>
                <td className="px-4 py-3">{chip(r.status)}</td>
                <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                  {r.authorizations.total === 0 ? '—' : (
                    <span>
                      {r.authorizations.approved} approved
                      {r.authorizations.pending > 0 && <span className="text-amber-700"> · {r.authorizations.pending} pending</span>}
                      {r.authorizations.rejected > 0 && <span> · {r.authorizations.rejected} rejected</span>}
                      {r.authorizations.expired > 0 && <span> · {r.authorizations.expired} expired</span>}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-stone-600 dark:text-stone-300">{r.footprint.listings || '—'}</td>
                <td className="px-4 py-3 text-stone-600 dark:text-stone-300">{r.footprint.catalogItems || '—'}</td>
                <td className="px-4 py-3 text-stone-500">
                  {r.optOut.applied
                    ? <span className="font-medium text-red-700">{STRENGTH_LABEL[r.optOut.strength || ''] || r.optOut.strength}</span>
                    : r.optOut.pending > 0
                      ? <span className="text-amber-700">In verification ({r.optOut.pending})</span>
                      : 'None recorded'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-stone-400">
        Listings and catalog items are attributed by exact brand-name text — neither store carries a brand_id, and
        brands that share a name share the attributed footprint. The registry's stored product_count field is not
        maintained by any writer and is not shown.
      </p>

      {detailLoading && <div className="mt-6 text-sm text-stone-400">Loading brand record…</div>}

      {detail && (
        <div className="mt-6 rounded-xl border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-950">
          <div className="mb-3 flex items-start justify-between">
            <div>
              <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">{detail.brand.name}</h2>
              <p className="text-sm text-stone-500">
                /{detail.brand.slug} · {chip(detail.brand.status)}
                {detail.brand.website && (
                  <a className="ml-2 inline-flex items-center gap-1 text-orange-700 underline" href={detail.brand.website} target="_blank" rel="noreferrer">
                    website <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </p>
            </div>
            <button onClick={() => setDetail(null)} className="rounded-md border border-stone-300 p-1.5 text-stone-500 dark:border-stone-700" aria-label="Close brand detail">
              <X className="h-4 w-4" />
            </button>
          </div>

          {detail.brand.description && <p className="mb-4 text-sm leading-relaxed text-stone-600 dark:text-stone-300">{detail.brand.description}</p>}

          <h3 className="mb-2 text-sm font-semibold text-stone-800 dark:text-stone-200">
            Authorizations ({detail.authorizations.length})
          </h3>
          {detail.authorizations.length === 0 ? (
            <p className="mb-4 text-sm text-stone-500">
              No seller has declared this brand. Sellers declare brands during onboarding; decisions are recorded at the{' '}
              <a className="text-orange-700 underline" href="/admin/sellers/verification">verification desk</a>.
            </p>
          ) : (
            <div className="mb-4 overflow-hidden rounded-lg border border-stone-200 dark:border-stone-800">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-400 dark:border-stone-800">
                    <th className="px-3 py-2">Seller</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Validity</th>
                    <th className="px-3 py-2">Reviewed</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.authorizations.map((a) => (
                    <tr key={a.id} className="border-b border-stone-100 dark:border-stone-900">
                      <td className="px-3 py-2">
                        <div className="font-medium text-stone-800 dark:text-stone-200">{a.seller}</div>
                        <div className="text-xs text-stone-400">{a.sellerType} · seller {a.sellerStatus}</div>
                      </td>
                      <td className="px-3 py-2 text-stone-600 dark:text-stone-300">{a.authorizationType}</td>
                      <td className="px-3 py-2">{chip(a.status)}</td>
                      <td className="px-3 py-2 text-stone-600 dark:text-stone-300">
                        {a.validFrom ? `${a.validFrom} → ${a.validUntil || 'open'}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-stone-600 dark:text-stone-300">
                        {a.reviewedAt ? `${a.reviewedBy || 'reviewer'} · ${a.reviewedAt.slice(0, 10)}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="mb-2 text-sm font-semibold text-stone-800 dark:text-stone-200">Footprint</h3>
          <p className="mb-2 text-sm text-stone-600 dark:text-stone-300">
            {detail.footprint.catalogItems} catalog items and {detail.footprint.listings.length} seller listings carry
            this brand name.
            {detail.footprint.sameNameBrands > 1 && (
              <span> {detail.footprint.sameNameBrands} registered brands share this name, so this footprint is shared between them.</span>
            )}
          </p>
          {detail.footprint.catalogSample.length > 0 && (
            <ul className="mb-4 list-inside list-disc text-sm text-stone-600 dark:text-stone-300">
              {detail.footprint.catalogSample.map((ci, i) => (
                <li key={i}>{ci.name} <span className="text-xs text-stone-400">SKU {ci.sku} · {ci.active ? 'active' : 'inactive'}</span></li>
              ))}
            </ul>
          )}
          {detail.footprint.listings.length > 0 && (
            <ul className="mb-4 list-inside list-disc text-sm text-stone-600 dark:text-stone-300">
              {detail.footprint.listings.map((l) => (
                <li key={l.id}>
                  {l.title} <span className="text-xs text-stone-400">{l.sku} · {l.status} · {l.seller}{l.suppressionReason ? ` · suppressed: ${l.suppressionReason}` : ''}</span>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mb-2 text-sm font-semibold text-stone-800 dark:text-stone-200">
            Brand opt-out ({detail.optOut.claims.length} recorded)
          </h3>
          <p className="mb-2 text-sm text-stone-600 dark:text-stone-300">{detail.optOut.note}</p>
          {detail.optOut.claims.length > 0 && (
            <ul className="mb-4 space-y-1.5 text-sm text-stone-600 dark:text-stone-300">
              {detail.optOut.claims.map((cl) => (
                <li key={cl.id}>
                  {chip(cl.status)}{' '}
                  <span className="font-medium">{STRENGTH_LABEL[cl.strength] || cl.strength}</span>
                  {' '}— {cl.claimantName} &lt;{cl.claimantEmail}&gt;
                  {cl.isAgent && <> · agent for {cl.representedOwner || 'the brand owner'}</>}
                  <span className="text-xs text-stone-400">
                    {' '}· filed {cl.createdAt.slice(0, 10)}
                    {cl.claimTicketRef && <> · case {cl.claimTicketRef}</>}
                    {cl.appliedAt && <> · applied {cl.appliedAt.slice(0, 10)}</>}
                    {cl.decisionReason && <> · {cl.decisionReason}</>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
