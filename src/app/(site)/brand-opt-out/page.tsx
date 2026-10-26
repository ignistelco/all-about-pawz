'use client';

import { useState } from 'react';
import { ShieldOff, CheckCircle2, AlertTriangle } from 'lucide-react';

// ============================================================================
// /brand-opt-out — public brand opt-out claim page (Sunny's ruling,
// 2026-10-14). The DMCA-page pattern for brand rights holders: no account
// needed — file a claim, the platform team verifies it, and only then
// does a block apply. The brand chooses the strength:
//   · By approval — nothing of theirs sells without the brand's approval
//   · Ever — a hard opt-out: their products are never sold here
// A verified opt-out sits above any individual seller's brand
// authorization — a seller's approval to sell a brand cannot override
// the brand's own opt-out. The formal policy document lives in the
// platform's Document Center; this page is the operational filing path.
// ============================================================================

const inputCls = 'w-full rounded-md border border-stone-300 px-3 py-2 text-sm';
const labelCls = 'mb-1 block text-sm font-medium text-stone-700';

export default function BrandOptOutPage() {
  const [form, setForm] = useState({
    brandName: '', claimantName: '', claimantEmail: '', claimantPhone: '', company: '',
    isAgent: false, representedBrand: '',
    strength: '' as '' | 'by_approval' | 'ever',
    trademarkRegistration: '', productLines: '', details: '',
    authorityAttested: false, accuracyAttested: false, signature: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ticketRef: string; claimRecorded: boolean; brandResolved: boolean; elementsComplete: boolean; missingElements: string[]; emailed: boolean } | null>(null);

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/support/brand-opt-out', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Submission failed — please try again.');
      setResult(json);
    } catch (e: any) {
      setError(e.message);
    } finally { setBusy(false); }
  };

  if (result) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <div className="rounded-xl border border-stone-200 bg-white p-6">
          {result.elementsComplete ? (
            <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-600" />
          ) : (
            <AlertTriangle className="mb-2 h-8 w-8 text-amber-500" />
          )}
          <h1 className="text-xl font-semibold text-stone-900">Claim received — reference {result.ticketRef}</h1>
          {result.elementsComplete ? (
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Your claim is filed as case <strong>{result.ticketRef}</strong> and is with our platform team for
              verification.
              {result.claimRecorded
                ? ' It is recorded in the platform\'s brand registry against the brand you named, linked to this case.'
                : ' We could not match the brand name to a registry record, so the claim stands as this case and our team will complete the matching during verification.'}
              {result.emailed ? ' A confirmation with your reference is on its way to your email.' : ''}
              {' '}No block applies until the claim is verified and applied — once applied, the opt-out you chose
              takes effect for the whole brand and outranks any individual seller's authorization to sell it.
              Please quote <strong>{result.ticketRef}</strong> in any follow-up.
            </p>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Your claim is filed as case <strong>{result.ticketRef}</strong>, but it is missing pieces we need
              before we can verify it: <strong>{result.missingElements.join(', ').replace(/_/g, ' ')}</strong>.
              Reply to the confirmation email (or contact us quoting {result.ticketRef}) with the missing pieces —
              there's no need to file again. No block applies until the claim is complete and verified.
            </p>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <div className="mb-6 flex items-start gap-3">
        <ShieldOff className="mt-1 h-6 w-6 shrink-0 text-orange-600" />
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Brand Opt-Out — Stop Your Products Being Sold Here</h1>
          <p className="mt-1 text-sm leading-relaxed text-stone-600">
            If you own a brand — or are authorized to act for one — you can ask that your products not be sold on
            All About Pawz. You don't need an account. File the claim below: it opens a tracked case with our
            platform team, who verify that you hold the rights over the brand before any block applies. A verified
            opt-out covers the whole brand and outranks any individual seller's authorization to sell it. For
            copyright takedowns of specific content, use the{' '}
            <a className="text-orange-700 underline" href="/dmca">DMCA page</a> instead.
          </p>
        </div>
      </div>

      {error && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      <div className="space-y-5 rounded-xl border border-stone-200 bg-white p-6">
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-stone-800">1 · The brand</legend>
          <div><label className={labelCls}>Brand name (exactly as it appears on the products)</label><input className={inputCls} value={form.brandName} onChange={(e) => set('brandName', e.target.value)} /></div>
          <div>
            <label className={labelCls}>How strong should the block be?</label>
            <div className="space-y-2">
              <label className="flex items-start gap-2 rounded-md border border-stone-200 px-3 py-2 text-sm text-stone-700">
                <input type="radio" name="strength" className="mt-0.5" checked={form.strength === 'by_approval'} onChange={() => set('strength', 'by_approval')} />
                <span><strong>By approval only</strong> — nothing of this brand sells on the platform unless the brand approves it first.</span>
              </label>
              <label className="flex items-start gap-2 rounded-md border border-stone-200 px-3 py-2 text-sm text-stone-700">
                <input type="radio" name="strength" className="mt-0.5" checked={form.strength === 'ever'} onChange={() => set('strength', 'ever')} />
                <span><strong>Never sell</strong> — a hard opt-out. This brand's products are not sold on the platform at all.</span>
              </label>
            </div>
          </div>
          <div>
            <label className={labelCls}>Specific products or listing URLs (optional — leave blank to cover the whole brand)</label>
            <textarea rows={3} className={inputCls} value={form.productLines} onChange={(e) => set('productLines', e.target.value)} placeholder={'https://aapawz.com/products/…'} />
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-stone-800">2 · Who you are</legend>
          <div><label className={labelCls}>Full name</label><input className={inputCls} value={form.claimantName} onChange={(e) => set('claimantName', e.target.value)} /></div>
          <div><label className={labelCls}>Email</label><input type="email" className={inputCls} value={form.claimantEmail} onChange={(e) => set('claimantEmail', e.target.value)} /></div>
          <div><label className={labelCls}>Phone (optional)</label><input className={inputCls} value={form.claimantPhone} onChange={(e) => set('claimantPhone', e.target.value)} /></div>
          <div><label className={labelCls}>Company (optional)</label><input className={inputCls} value={form.company} onChange={(e) => set('company', e.target.value)} /></div>
          <label className="flex items-start gap-2 text-sm text-stone-600">
            <input type="checkbox" className="mt-0.5" checked={form.isAgent} onChange={(e) => set('isAgent', e.target.checked)} />
            I am filing as an authorized agent of the brand owner
          </label>
          {form.isAgent && (
            <div><label className={labelCls}>Brand owner you represent</label><input className={inputCls} value={form.representedBrand} onChange={(e) => set('representedBrand', e.target.value)} /></div>
          )}
          <div><label className={labelCls}>Trademark registration number (optional — helps us verify faster)</label><input className={inputCls} value={form.trademarkRegistration} onChange={(e) => set('trademarkRegistration', e.target.value)} /></div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-stone-800">3 · Anything else we should know</legend>
          <div><label className={labelCls}>Details (optional)</label><textarea rows={3} className={inputCls} value={form.details} onChange={(e) => set('details', e.target.value)} /></div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-stone-800">4 · Statements &amp; signature</legend>
          <label className="flex items-start gap-2 text-sm text-stone-600">
            <input type="checkbox" className="mt-0.5" checked={form.authorityAttested} onChange={(e) => set('authorityAttested', e.target.checked)} />
            I am the owner of this brand, or authorized to act on the brand owner's behalf, in marketplace and distribution matters.
          </label>
          <label className="flex items-start gap-2 text-sm text-stone-600">
            <input type="checkbox" className="mt-0.5" checked={form.accuracyAttested} onChange={(e) => set('accuracyAttested', e.target.checked)} />
            The information in this claim is accurate, and I understand the platform will verify it before any block applies.
          </label>
          <div>
            <label className={labelCls}>Signature — type your full legal name</label>
            <input className={inputCls} value={form.signature} onChange={(e) => set('signature', e.target.value)} />
          </div>
          <p className="text-xs text-stone-400">
            Incomplete claims are still filed — we'll tell you exactly what's missing — but we can't verify or act on
            them until they're complete.
          </p>
        </fieldset>

        <button onClick={submit} disabled={busy} className="w-full rounded-md border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
          {busy ? 'Filing…' : 'File brand opt-out claim'}
        </button>
      </div>
    </main>
  );
}
