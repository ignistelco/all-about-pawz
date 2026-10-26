'use client';

import { useState } from 'react';
import { Scale, CheckCircle2, AlertTriangle } from 'lucide-react';

// ============================================================================
// /dmca — public DMCA takedown intake. Submissions file into the SAME
// Support Desk queue as every other ticket (category 'dmca'), with the
// §512(c)(3)(A) notice elements recorded on the case file. A deficient
// notice is still filed — the confirmation names the missing elements
// and the workflow asks for them (per the statute, we don't act on an
// incomplete notice, and we don't silently drop it either).
// ============================================================================

const inputCls = 'w-full rounded-md border border-stone-300 px-3 py-2 text-sm';
const labelCls = 'mb-1 block text-sm font-medium text-stone-700';

export default function DmcaPage() {
  const [form, setForm] = useState({
    complainantName: '', complainantEmail: '', complainantAddress: '', complainantPhone: '',
    isAgent: false, representedOwner: '',
    workDescription: '', workUrl: '', infringingUrls: '',
    goodFaith: false, perjury: false, signature: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ticketRef: string; elementsComplete: boolean; missingElements: string[]; emailed: boolean } | null>(null);

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/support/dmca', {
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
          <h1 className="text-xl font-semibold text-stone-900">Notice received — ticket {result.ticketRef}</h1>
          {result.elementsComplete ? (
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Your notice includes all the elements the DMCA requires, and it is now in our support queue for review.
              {result.emailed ? ' A confirmation with your ticket reference is on its way to your email.' : ''}
              {' '}Please quote <strong>{result.ticketRef}</strong> in any follow-up. If the material is removed, the uploader is notified and may file a counter-notice; we'll keep you posted on this ticket.
            </p>
          ) : (
            <div className="mt-2 text-sm leading-relaxed text-stone-600">
              <p>
                Your notice is filed as ticket <strong>{result.ticketRef}</strong>, but it is missing elements the DMCA
                requires before we can act on it: <strong>{result.missingElements.join(', ').replace(/_/g, ' ')}</strong>.
                Reply to the confirmation email (or write to us quoting {result.ticketRef}) with the missing pieces and
                we'll move it into review — there's no need to file again.
              </p>
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <div className="mb-6 flex items-start gap-3">
        <Scale className="mt-1 h-6 w-6 shrink-0 text-orange-600" />
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Copyright / DMCA Takedown Notice</h1>
          <p className="mt-1 text-sm leading-relaxed text-stone-600">
            If you believe content on All About Pawz infringes your copyright, file a notice here. It goes straight into
            our support queue as a tracked ticket, and you'll receive a reference number and an email acknowledgment.
            A complete notice under 17 U.S.C. §512(c)(3)(A) needs all six elements below — the form collects each one.
          </p>
        </div>
      </div>

      {error && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      <div className="space-y-5 rounded-xl border border-stone-200 bg-white p-6">
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-stone-800">1 · Who you are</legend>
          <div><label className={labelCls}>Full name</label><input className={inputCls} value={form.complainantName} onChange={(e) => set('complainantName', e.target.value)} /></div>
          <div><label className={labelCls}>Email</label><input type="email" className={inputCls} value={form.complainantEmail} onChange={(e) => set('complainantEmail', e.target.value)} /></div>
          <div><label className={labelCls}>Mailing address</label><input className={inputCls} value={form.complainantAddress} onChange={(e) => set('complainantAddress', e.target.value)} /></div>
          <div><label className={labelCls}>Phone</label><input className={inputCls} value={form.complainantPhone} onChange={(e) => set('complainantPhone', e.target.value)} /></div>
          <label className="flex items-start gap-2 text-sm text-stone-600">
            <input type="checkbox" className="mt-0.5" checked={form.isAgent} onChange={(e) => set('isAgent', e.target.checked)} />
            I am filing as an authorized agent of the copyright owner
          </label>
          {form.isAgent && (
            <div><label className={labelCls}>Copyright owner you represent</label><input className={inputCls} value={form.representedOwner} onChange={(e) => set('representedOwner', e.target.value)} /></div>
          )}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-stone-800">2 · The copyrighted work</legend>
          <div><label className={labelCls}>Describe the work that was infringed</label><textarea rows={3} className={inputCls} value={form.workDescription} onChange={(e) => set('workDescription', e.target.value)} /></div>
          <div><label className={labelCls}>Where the original work lives (URL, optional)</label><input className={inputCls} value={form.workUrl} onChange={(e) => set('workUrl', e.target.value)} placeholder="https://…" /></div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-stone-800">3 · The infringing material on this platform</legend>
          <div>
            <label className={labelCls}>URL(s) or listing/photo identifiers — one per line</label>
            <textarea rows={3} className={inputCls} value={form.infringingUrls} onChange={(e) => set('infringingUrls', e.target.value)} placeholder={'https://aapawz.com/products/…'} />
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-stone-800">4 · Statements &amp; signature</legend>
          <label className="flex items-start gap-2 text-sm text-stone-600">
            <input type="checkbox" className="mt-0.5" checked={form.goodFaith} onChange={(e) => set('goodFaith', e.target.checked)} />
            I have a good faith belief that the use of the material in the manner complained of is not authorized by the copyright owner, its agent, or the law.
          </label>
          <label className="flex items-start gap-2 text-sm text-stone-600">
            <input type="checkbox" className="mt-0.5" checked={form.perjury} onChange={(e) => set('perjury', e.target.checked)} />
            I swear, under penalty of perjury, that the information in this notification is accurate and that I am the copyright owner, or authorized to act on behalf of the owner of an exclusive right that is allegedly infringed.
          </label>
          <div>
            <label className={labelCls}>Signature — type your full legal name</label>
            <input className={inputCls} value={form.signature} onChange={(e) => set('signature', e.target.value)} />
          </div>
          <p className="text-xs text-stone-400">
            Knowing misrepresentation of material facts in a notice carries liability under §512(f). Incomplete notices are
            still filed — we'll tell you exactly what's missing — but we can't act on them until they're complete.
          </p>
        </fieldset>

        <button onClick={submit} disabled={busy} className="w-full rounded-md border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
          {busy ? 'Filing…' : 'File DMCA notice'}
        </button>
      </div>
    </main>
  );
}
