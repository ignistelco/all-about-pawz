'use client';

// ============================================================================
// ReturnsOversight — the §D RETURNS ADMIN oversight sections that mount
// below the RMA workbench (ReturnsView) on /admin/returns.
//
// The workbench above owns the RMA queue (erp_return_authorizations via
// /api/admin/commerce/actions). This component owns what the workbench
// never had, all served by GET /api/admin/returns with the source store
// named on every block:
//   D1 — the customer-filed return queue (customer_return_requests) with
//        decisions written through the orders/actions review shape, and
//        the union facet counts (both legs) from the API.
//   D1 — each RMA's recorded refunds (commerce_refunds.rma_id bridge +
//        erp_return_refunds), as recorded.
//   D2 — seller-issued refunds (seller_refunds; non-standard refunds and
//        adjustments ride refund_type as recorded) + rule usage counts.
//        The platform refund queue itself lives at /admin/refunds.
//   D3 — the seller return-rule register (seller_return_rules) as
//        recorded configuration. Category windows + legal minimums have
//        no store — named on the face, never faked.
// Facet membership for the request table mirrors the API's server
// predicates exactly (48h = the platform's standing SLA convention).
// ============================================================================

import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { DawgNavSection } from '@/lib/types';

type Req = {
  id: string; order_number: string; order_email: string;
  seller_name: string | null; request_type: string; reason_code: string;
  item_name: string | null; item_sku: string | null; quantity: number;
  details: string | null; status: string; admin_notes: string | null;
  handled_by: string | null; created_at: string; updated_at: string;
  source: string;
};
type Rma = {
  id: string; rma_number: string; status: string; order_number: string | null;
  customer_name: string | null; reason_code: string | null; line_count: number;
  refunds: { id: string; source: string; reference: string | null; amount: string; status: string; refund_method: string | null }[];
};
type SellerRefund = {
  id: string; seller_name: string | null; refund_type: string | null;
  amount: string | null; status: string | null; notes: string | null; created_at: string;
};
type Rule = {
  id: string; seller_name: string | null; rule_type: string;
  listing_id: string | null; conditions: any; is_active: boolean | null; created_at: string;
};

const TERMINAL = ['rejected', 'refunded', 'exchanged', 'completed', 'cancelled'];
type Facet = 'all' | 'action_required' | 'awaiting_package' | 'overdue' | 'fraud_flags';

const inFacet = (r: Req, f: Facet): boolean => {
  const st = (r.status || '').toLowerCase();
  switch (f) {
    case 'all': return true;
    case 'action_required': return st === 'requested';
    case 'awaiting_package': return st === 'awaiting_package';
    case 'overdue':
      return (st === 'awaiting_package' || st === 'in_transit') &&
        Date.now() - new Date(r.updated_at).getTime() > 48 * 3600 * 1000;
    case 'fraud_flags': return (r.reason_code || '').toLowerCase() === 'fraud';
  }
};

const money = (v: string | null) => (v == null ? '—' : `$${Number(v).toFixed(2)}`);
const age = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? '1 day' : `${d} days`;
};

export const ReturnsOversight: React.FC<{ onNavigateSection?: (s: DawgNavSection) => void }> = ({ onNavigateSection }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [facet, setFacet] = useState<Facet>('all');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');

  const load = () => {
    fetch('/api/admin/returns', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { setData(j); setLoading(false); })
      .catch(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);

  const decide = async (id: string, decision: 'approve' | 'reject') => {
    const res = await fetch('/api/admin/returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leg: 'request', id, decision, notes: notes[id] || undefined }),
    });
    const j = await res.json().catch(() => ({}));
    setMsg(j.message || j.error || 'Done');
    if (res.ok) load();
  };

  const requests: Req[] = data?.requests || [];
  const shown = requests.filter((r) => inFacet(r, facet));
  const facets = data?.facets || {};
  const facetChips: { id: Facet; label: string }[] = [
    { id: 'all', label: 'All returns' },
    { id: 'action_required', label: 'Action required' },
    { id: 'awaiting_package', label: 'Awaiting package' },
    { id: 'overdue', label: 'Overdue' },
    { id: 'fraud_flags', label: 'Fraud flags' },
  ];

  return (
    <div className="mt-10 space-y-10">
      <div>
        <h2 className="text-lg font-semibold">Returns oversight</h2>
        <p className="text-xs text-muted-foreground mt-1">
          The full §D picture across both queues. Facet counts span customer requests and RMAs;
          the table below is the customer-filed queue. Overdue = package-waiting returns with no
          movement in 48 hours (the platform&rsquo;s standing SLA convention).
        </p>
        <div className="flex flex-wrap gap-2 mt-4">
          {facetChips.map((c) => (
            <button key={c.id} onClick={() => setFacet(c.id)}
              className={`px-3 py-1.5 text-xs font-medium border ${facet === c.id ? 'bg-foreground text-background' : 'bg-background'}`}>
              {c.label} · {loading ? '…' : (facets[c.id] ?? 0)}
            </button>
          ))}
        </div>
        {msg && <p className="text-xs mt-3 flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" />{msg}</p>}
      </div>

      {/* D1 — customer-filed queue */}
      <section>
        <h3 className="text-sm font-semibold uppercase tracking-wide">Customer return requests</h3>
        <p className="text-[11px] text-muted-foreground mt-0.5">Source: customer_return_requests · decisions write status + handled_by + admin notes, the orders/actions review shape</p>
        {!!data?.requestsUntenanted && (
          <p className="text-[11px] mt-2 flex items-center gap-1.5 text-amber-700">
            <AlertTriangle className="w-3.5 h-3.5" />
            {data.requestsUntenanted} filed request(s) carry no tenant and appear in no tenant&rsquo;s queue.
          </p>
        )}
        <div className="border mt-3 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase text-muted-foreground border-b">
                <th className="p-2.5 font-medium">Order</th>
                <th className="p-2.5 font-medium">Item</th>
                <th className="p-2.5 font-medium">Reason</th>
                <th className="p-2.5 font-medium">Seller</th>
                <th className="p-2.5 font-medium">Status</th>
                <th className="p-2.5 font-medium">Age</th>
                <th className="p-2.5 font-medium">Decision</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Loading…</td></tr>}
              {!loading && shown.length === 0 && (
                <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">No customer return requests in this view. Requests customers file appear here with their recorded status.</td></tr>
              )}
              {shown.map((r) => (
                <tr key={r.id} className="border-b align-top">
                  <td className="p-2.5">
                    <div className="font-medium">{r.order_number}</div>
                    <div className="text-muted-foreground">{r.order_email}</div>
                    <div className="text-muted-foreground capitalize">{r.request_type}</div>
                  </td>
                  <td className="p-2.5">
                    <div>{r.item_name || '—'}</div>
                    <div className="text-muted-foreground">{r.item_sku || ''} × {r.quantity}</div>
                    {r.details && <div className="text-muted-foreground mt-0.5">{r.details}</div>}
                  </td>
                  <td className="p-2.5">{r.reason_code}</td>
                  <td className="p-2.5">{r.seller_name || '—'}</td>
                  <td className="p-2.5">
                    <span className="inline-block px-2 py-0.5 text-[10px] font-semibold uppercase bg-muted">{r.status}</span>
                    {r.handled_by && <div className="text-muted-foreground mt-1">handled by {r.handled_by}</div>}
                    {r.admin_notes && <div className="text-muted-foreground mt-0.5">{r.admin_notes}</div>}
                  </td>
                  <td className="p-2.5 whitespace-nowrap">{age(r.created_at)}</td>
                  <td className="p-2.5">
                    {TERMINAL.includes(r.status) ? (
                      <span className="text-muted-foreground">Decided</span>
                    ) : (
                      <div className="flex flex-col gap-1.5 min-w-44">
                        <input value={notes[r.id] || ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                          placeholder="Admin note (optional)" className="border px-2 py-1 text-xs w-full" />
                        <div className="flex gap-1.5">
                          <button onClick={() => decide(r.id, 'approve')} className="px-2 py-1 text-[11px] font-medium bg-green-700 text-white flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />Approve</button>
                          <button onClick={() => decide(r.id, 'reject')} className="px-2 py-1 text-[11px] font-medium bg-red-700 text-white flex items-center gap-1"><XCircle className="w-3 h-3" />Reject</button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* D1 — RMA refund linkage */}
      <section>
        <h3 className="text-sm font-semibold uppercase tracking-wide">RMA refunds, as recorded</h3>
        <p className="text-[11px] text-muted-foreground mt-0.5">Source: erp_return_authorizations + commerce_refunds (rma_id bridge) + erp_return_refunds · the RMA workbench above owns RMA decisions</p>
        <div className="border mt-3 divide-y">
          {(data?.rmas || []).length === 0 && !loading && (
            <p className="p-6 text-center text-xs text-muted-foreground">No RMAs recorded.</p>
          )}
          {(data?.rmas || []).map((r: Rma) => (
            <div key={r.id} className="p-3 text-xs flex flex-wrap gap-x-6 gap-y-1">
              <span className="font-medium">{r.rma_number}</span>
              <span className="uppercase text-[10px] font-semibold bg-muted px-2 py-0.5">{r.status}</span>
              <span>Order {r.order_number || '—'}</span>
              <span>{r.customer_name || '—'}</span>
              <span>{r.line_count} line(s)</span>
              <span className="w-full sm:w-auto">
                {r.refunds.length === 0
                  ? <span className="text-muted-foreground">No refund recorded against this RMA</span>
                  : r.refunds.map((f) => (
                    <span key={f.id} className="mr-3">{f.reference || f.id.slice(0, 8)} · {money(f.amount)} · {f.status} <span className="text-muted-foreground">({f.source})</span></span>
                  ))}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* D2 — seller-issued refunds + rule usage */}
      <section>
        <h3 className="text-sm font-semibold uppercase tracking-wide">Seller-issued refunds &amp; rule usage</h3>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          Source: seller_refunds + seller_return_rules · non-standard refunds and adjustments ride refund_type as the seller recorded it.
          Platform refunds and their approval queue live on the{' '}
          <button className="underline" onClick={() => onNavigateSection?.('refunds')}>Refunds screen</button>.
        </p>
        <div className="flex flex-wrap gap-2 mt-3 text-xs">
          <span className="border px-3 py-1.5">Keep It rules · {data?.ruleUsage?.keep_it ?? 0}</span>
          <span className="border px-3 py-1.5">Replacement rules · {data?.ruleUsage?.replacement ?? 0}</span>
          <span className="border px-3 py-1.5">Exemption rules · {data?.ruleUsage?.exemption ?? 0}</span>
          <span className="border px-3 py-1.5">Item-level rules · {data?.ruleUsage?.item_level ?? 0}</span>
        </div>
        <div className="border mt-3 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase text-muted-foreground border-b">
                <th className="p-2.5 font-medium">Seller</th>
                <th className="p-2.5 font-medium">Type (as recorded)</th>
                <th className="p-2.5 font-medium">Amount</th>
                <th className="p-2.5 font-medium">Status</th>
                <th className="p-2.5 font-medium">Notes</th>
                <th className="p-2.5 font-medium">Filed</th>
              </tr>
            </thead>
            <tbody>
              {!loading && (data?.sellerRefunds || []).length === 0 && (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No seller-issued refunds recorded. Refunds a seller issues in Seller Center appear here with the type they recorded.</td></tr>
              )}
              {(data?.sellerRefunds || []).map((f: SellerRefund) => (
                <tr key={f.id} className="border-b">
                  <td className="p-2.5">{f.seller_name || '—'}</td>
                  <td className="p-2.5">{f.refund_type || '—'}</td>
                  <td className="p-2.5">{money(f.amount)}</td>
                  <td className="p-2.5">{f.status || '—'}</td>
                  <td className="p-2.5">{f.notes || '—'}</td>
                  <td className="p-2.5 whitespace-nowrap">{age(f.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* D3 — rule register */}
      <section>
        <h3 className="text-sm font-semibold uppercase tracking-wide">Return rules register</h3>
        <p className="text-[11px] text-muted-foreground mt-0.5">Source: seller_return_rules · seller configuration, read as recorded (Seller writes → Admin sees, per the data graph)</p>
        <div className="border mt-3 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase text-muted-foreground border-b">
                <th className="p-2.5 font-medium">Seller</th>
                <th className="p-2.5 font-medium">Rule type</th>
                <th className="p-2.5 font-medium">Scope</th>
                <th className="p-2.5 font-medium">Conditions</th>
                <th className="p-2.5 font-medium">Active</th>
              </tr>
            </thead>
            <tbody>
              {!loading && (data?.rules || []).length === 0 && (
                <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">No return rules recorded. Rules sellers configure (Keep It, replacement, exemptions) appear here.</td></tr>
              )}
              {(data?.rules || []).map((g: Rule) => (
                <tr key={g.id} className="border-b">
                  <td className="p-2.5">{g.seller_name || '—'}</td>
                  <td className="p-2.5">{g.rule_type}</td>
                  <td className="p-2.5">{g.listing_id ? 'Item-level' : 'All items'}</td>
                  <td className="p-2.5 text-muted-foreground">{g.conditions ? JSON.stringify(g.conditions) : '—'}</td>
                  <td className="p-2.5">{g.is_active ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-muted-foreground mt-3">
          Category return windows and legal minimums are not recorded anywhere in the platform yet — there is no
          setting or store for them, so nothing is shown here until they are established.
        </p>
      </section>
    </div>
  );
};
