'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText, Plus } from 'lucide-react';

type TaxDoc = {
  id: string;
  seller_id: string;
  seller_name: string;
  doc_type: string;
  tax_year: number | null;
  document_url: string | null;
  status: string;
  created_at: string;
};

type Standing = {
  seller_id: string;
  display_name: string;
  seller_status: string;
  tax_id_on_file: boolean;
  w9_status: string | null;
  form_1099k_years: number[];
};

type SellerOption = { id: string; display_name: string };

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-800',
  received: 'bg-sky-100 text-sky-800',
  verified: 'bg-emerald-100 text-emerald-800',
  issued: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-red-100 text-red-700',
};

function fmtDate(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

function Badge({ status }: { status: string }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_STYLES[status] || 'bg-stone-100 text-stone-600'}`}>
      {status}
    </span>
  );
}

// E3 · Tax Oversight — the seller tax-document register: W-9 collection
// state per seller and the 1099-K records on file. Recording an issued
// 1099-K requires the issued form's URL: generation and IRS filing are not
// built, and this desk registers artifacts rather than pretending to
// produce them. Sales-tax remittance lives in Accounting; no seller
// tax-exemption store exists (named for Sunny — see module report).
export default function SellerTaxPage() {
  const [documents, setDocuments] = useState<TaxDoc[]>([]);
  const [standing, setStanding] = useState<Standing[]>([]);
  const [sellers, setSellers] = useState<SellerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    seller_id: '',
    doc_type: 'W-9',
    tax_year: '',
    document_url: '',
    status: '',
  });

  const load = useCallback(() => {
    fetch('/api/admin/sellers/tax-documents')
      .then((r) => (r.ok ? r.json() : { documents: [], standing: [] }))
      .then((j) => {
        setDocuments((j.documents || []) as TaxDoc[]);
        setStanding((j.standing || []) as Standing[]);
      })
      .catch(() => {
        setDocuments([]);
        setStanding([]);
      })
      .finally(() => setLoading(false));
    fetch('/api/admin/sellers')
      .then((r) => (r.ok ? r.json() : { rows: [] }))
      .then((j) => setSellers(((j.rows || []) as SellerOption[]).map((s) => ({ id: s.id, display_name: s.display_name }))))
      .catch(() => setSellers([]));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    setError(null);
    if (!form.seller_id) {
      setError('Choose a seller.');
      return;
    }
    if (form.doc_type === '1099-K' && form.status === 'issued' && !form.document_url.trim()) {
      setError("An issued 1099-K needs the issued form's document URL.");
      return;
    }
    setSaving(true);
    try {
      const r = await fetch('/api/admin/sellers/tax-documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seller_id: form.seller_id,
          doc_type: form.doc_type,
          tax_year: form.tax_year ? Number(form.tax_year) : null,
          document_url: form.document_url.trim() || null,
          status: form.status || null,
        }),
      });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || 'Record failed');
      setShowForm(false);
      setForm({ seller_id: '', doc_type: 'W-9', tax_year: '', document_url: '', status: '' });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Record failed');
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (doc: TaxDoc, status: string) => {
    setError(null);
    try {
      const r = await fetch('/api/admin/sellers/tax-documents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: doc.id, status }),
      });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || 'Update failed');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed');
    }
  };

  const btn = 'rounded-md border px-2 py-1 text-[12px] font-medium hover:bg-muted';

  return (
    <div className="p-6 space-y-6">
      <div>
        <Link href="/admin/sellers" className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2">
          <ArrowLeft className="size-4" /> Seller Management
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2 mt-3">
          <FileText className="size-6" /> Tax Oversight
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          E3 — W-9 collection and 1099-K records per seller. An issued 1099-K is recorded only with the
          issued form&apos;s URL: generation and IRS filing are not part of this desk. Sales-tax remittance
          is platform accounting (see Accounting → Taxes); seller tax exemptions have no store in the
          schema today.
        </p>
      </div>

      {error && <div className="text-[13px] text-red-600">{error}</div>}

      <section className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border">
          <h2 className="text-[14px] font-semibold">W-9 standing by seller</h2>
        </div>
        {loading ? (
          <div className="px-5 py-6 text-muted-foreground text-[13px]">Loading…</div>
        ) : standing.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground">No sellers in this tenant yet.</p>
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th className="px-5 py-3 font-medium text-muted-foreground">Seller</th>
                <th className="px-5 py-3 font-medium text-muted-foreground">Tax ID on file</th>
                <th className="px-5 py-3 font-medium text-muted-foreground">W-9 record</th>
                <th className="px-5 py-3 font-medium text-muted-foreground">1099-K issued years</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {standing.map((s) => (
                <tr key={s.seller_id}>
                  <td className="px-5 py-3 font-medium">{s.display_name}</td>
                  <td className="px-5 py-3">{s.tax_id_on_file ? 'Yes' : 'No'}</td>
                  <td className="px-5 py-3">{s.w9_status ? <Badge status={s.w9_status} /> : 'Not collected'}</td>
                  <td className="px-5 py-3">{s.form_1099k_years.length ? s.form_1099k_years.join(', ') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="text-[14px] font-semibold">Document register</h2>
          <button className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[12px] font-medium hover:bg-muted" onClick={() => setShowForm((v) => !v)}>
            <Plus className="size-3.5" /> Record document
          </button>
        </div>
        {showForm && (
          <div className="grid grid-cols-1 gap-3 border-b border-border px-5 py-4 md:grid-cols-3">
            <label className="text-[12px] text-muted-foreground">
              Seller
              <select value={form.seller_id} onChange={(e) => setForm({ ...form, seller_id: e.target.value })} className="mt-1 block w-full rounded-md border px-2 py-1.5 text-[13px]">
                <option value="">Choose…</option>
                {sellers.map((s) => (
                  <option key={s.id} value={s.id}>{s.display_name}</option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-muted-foreground">
              Document
              <select value={form.doc_type} onChange={(e) => setForm({ ...form, doc_type: e.target.value })} className="mt-1 block w-full rounded-md border px-2 py-1.5 text-[13px]">
                <option value="W-9">W-9</option>
                <option value="1099-K">1099-K</option>
              </select>
            </label>
            <label className="text-[12px] text-muted-foreground">
              Tax year (required for 1099-K)
              <input value={form.tax_year} onChange={(e) => setForm({ ...form, tax_year: e.target.value })} type="number" className="mt-1 block w-full rounded-md border px-2 py-1.5 text-[13px]" placeholder="2026" />
            </label>
            <label className="text-[12px] text-muted-foreground md:col-span-2">
              Document URL
              <input value={form.document_url} onChange={(e) => setForm({ ...form, document_url: e.target.value })} className="mt-1 block w-full rounded-md border px-2 py-1.5 text-[13px]" placeholder="Where the document artifact lives" />
            </label>
            <label className="text-[12px] text-muted-foreground">
              Status
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="mt-1 block w-full rounded-md border px-2 py-1.5 text-[13px]">
                <option value="">Default (W-9: received · 1099-K: pending)</option>
                <option value="pending">Pending</option>
                <option value="received">Received</option>
                <option value="verified">Verified</option>
                <option value="issued">Issued (1099-K, needs URL)</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
            <div className="md:col-span-3">
              <button className="rounded-md bg-foreground px-4 py-2 text-[13px] font-medium text-background disabled:opacity-50" disabled={saving} onClick={submit}>
                {saving ? 'Recording…' : 'Record document'}
              </button>
            </div>
          </div>
        )}
        {loading ? (
          <div className="px-5 py-6 text-muted-foreground text-[13px]">Loading…</div>
        ) : documents.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground">No tax documents recorded yet.</p>
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th className="px-5 py-3 font-medium text-muted-foreground">Seller</th>
                <th className="px-5 py-3 font-medium text-muted-foreground">Document</th>
                <th className="px-5 py-3 font-medium text-muted-foreground">Year</th>
                <th className="px-5 py-3 font-medium text-muted-foreground">Status</th>
                <th className="px-5 py-3 font-medium text-muted-foreground">Recorded</th>
                <th className="px-5 py-3 font-medium text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {documents.map((d) => (
                <tr key={d.id}>
                  <td className="px-5 py-3 font-medium">{d.seller_name}</td>
                  <td className="px-5 py-3">{d.doc_type}</td>
                  <td className="px-5 py-3">{d.tax_year ?? '—'}</td>
                  <td className="px-5 py-3"><Badge status={d.status} /></td>
                  <td className="px-5 py-3">{fmtDate(d.created_at)}</td>
                  <td className="px-5 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {d.doc_type === 'W-9' && d.status === 'received' && (
                        <button className={btn} onClick={() => setStatus(d, 'verified')}>Mark verified</button>
                      )}
                      {d.doc_type === 'W-9' && (d.status === 'pending' || d.status === 'received') && (
                        <button className={btn} onClick={() => setStatus(d, 'rejected')}>Reject</button>
                      )}
                      {d.doc_type === '1099-K' && d.status === 'pending' && d.document_url && (
                        <button className={btn} onClick={() => setStatus(d, 'issued')}>Mark issued</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
