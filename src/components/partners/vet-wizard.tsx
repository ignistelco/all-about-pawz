'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { WizardShell } from '@/components/partners/vet-wizard-shell';
import Step01 from './vet-wizard/step-01'; import Step02 from './vet-wizard/step-02';
import Step03 from './vet-wizard/step-03'; import Step04 from './vet-wizard/step-04';
import Step05 from './vet-wizard/step-05'; import Step06 from './vet-wizard/step-06';
import Step07 from './vet-wizard/step-07'; import Step08 from './vet-wizard/step-08';
import Step09 from './vet-wizard/step-09'; import Step10 from './vet-wizard/step-10';
import { emptyVetData, hydrate, stateCodes, stepPayload, validateStep, type DocRef, type VetWizardData } from './vet-wizard/types';

const STEPS = [
  { id: 'overview', label: 'Overview & partner type' }, { id: 'practice', label: 'Practice & entity' },
  { id: 'contact', label: 'Contact & service area' }, { id: 'tax', label: 'Identity & tax packet' },
  { id: 'license', label: 'License & credentials' }, { id: 'documents', label: 'Professional documents' },
  { id: 'services', label: 'Services & readiness' }, { id: 'payout', label: 'Payout setup' },
  { id: 'policies', label: 'Policy acceptance' }, { id: 'placement', label: 'State placement' },
];
const LS_KEY = 'vet-wizard-resume';
interface Done { outcome: string; title: string; body: string }

export default function VetWizard() {
  const [current, setCurrent] = useState(1);
  const [d, setD] = useState<VetWizardData>(emptyVetData);
  const [draft, setDraft] = useState<{ id: string; token: string } | null>(null);
  const [saving, setSaving] = useState(false); const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const set = useCallback(<K extends keyof VetWizardData>(k: K, v: VetWizardData[K]) => setD((p) => ({ ...p, [k]: v })), []);

  // Resume: a saved draft (id + token in localStorage) reloads its steps.
  useEffect(() => { try { const raw = localStorage.getItem(LS_KEY); if (!raw) return; const { id, token } = JSON.parse(raw);
    fetch(`/api/partner-applications/vet/draft?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!j) return;
        setDraft({ id: j.id, token }); setD((p) => ({ ...p, ...hydrate(j.steps), partnerType: (j.partnerType === 'telemedicine' ? 'telemedicine' : 'lead_only') as VetWizardData['partnerType'] }));
        setCurrent(Math.min(Math.max(Number(j.currentStep ?? 1), 1), 10)); }).catch(() => {}); } catch { /* fresh start */ } }, []);

  const persist = useCallback(async (step: number, data: VetWizardData): Promise<boolean> => {
    const payload = stepPayload(step, data);
    try {
      if (!draft) {
        if (step < 2) return true; // step 1 persists with the step-2 draft creation
        const steps: Record<string, unknown> = { '1': stepPayload(1, data), '2': stepPayload(2, data) };
        if (step > 2) steps[String(step)] = payload;
        const r = await fetch('/api/partner-applications/vet/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ partnerType: data.partnerType || 'lead_only', practiceName: data.practiceName, contactName: data.contactName, email: data.email, steps, currentStep: step + 1 }) });
        const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'Draft could not be started.');
        setDraft({ id: j.id, token: j.resumeToken }); try { localStorage.setItem(LS_KEY, JSON.stringify({ id: j.id, token: j.resumeToken })); } catch { /* private mode */ }
        return true;
      }
      const r = await fetch('/api/partner-applications/vet/draft', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: draft.id, resumeToken: draft.token, step, data: payload }) });
      const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'Draft could not be saved.');
      return true;
    } catch (e) { setError((e as Error).message); return false; }
  }, [draft]);

  const onUpload = useCallback(async (documentType: string, step: number, file: File): Promise<DocRef> => {
    if (!draft) { const ok = await persist(2, d); if (!ok) throw new Error('Save step 2 first — uploads attach to your draft.'); throw new Error('Draft started — please choose the file again.'); }
    const form = new FormData(); form.set('id', draft.id); form.set('resumeToken', draft.token); form.set('documentType', documentType); form.set('wizardStep', String(step)); form.set('file', file);
    const r = await fetch('/api/partner-applications/vet/draft/documents', { method: 'POST', body: form });
    const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'Upload failed.');
    return { id: j.document.id, filename: j.document.filename };
  }, [draft, d, persist]);

  const next = async () => {
    const err = validateStep(current, d); if (err) { setError(err); return; }
    setError(null); setSaving(true);
    if (current === 5 && !d.placementStates) set('placementStates', d.licenseStates || d.licenseState);
    const ok = await persist(current, d); setSaving(false); if (!ok) return;
    if (current < 10) setCurrent(current + 1);
  };
  const submit = async () => {
    const err = validateStep(10, d); if (err) { setError(err); return; }
    setError(null); setSaving(true);
    const okSave = await persist(10, d);
    if (!okSave || !draft) { setSaving(false); if (!draft) setError('Your draft could not be saved — submission needs the saved draft.'); return; }
    try {
      const r = await fetch('/api/partner-applications/vet/draft/finalize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: draft.id, resumeToken: draft.token }) });
      const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'Submission failed.');
      try { localStorage.removeItem(LS_KEY); } catch { /* noop */ }
      if (j.converted) setDone({ outcome: j.outcome, title: j.resultTitle, body: j.resultBody });
      else setDone({ outcome: j.outcome, title: 'Application submitted — credentialing review next',
        body: d.partnerType === 'telemedicine'
          ? 'Your attestation permits virtual care in at least one placement state, so your application proceeds to credentialing review. The desk verifies each license against the issuing state; your track appears on the Join the Network page.'
          : 'Your referral-partner application is in partner review. Leads are routed by the zip codes and placement states you recorded.' });
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };

  if (done) return (<div className="mx-auto w-full max-w-3xl p-6"><section className="rounded-lg border bg-card p-6 space-y-3">
    <h1 className="flex items-center gap-2 text-xl font-semibold text-foreground"><CheckCircle2 className="size-5 text-emerald-600" /> {done.title}</h1>
    <p className="text-sm leading-relaxed text-muted-foreground">{done.body}</p>
    <Link href="/telemed/join" className="inline-flex text-sm font-medium text-foreground underline underline-offset-4">Track your application</Link>
  </section></div>);

  const body = current === 1 ? <Step01 d={d} set={set} /> : current === 2 ? <Step02 d={d} set={set} />
    : current === 3 ? <Step03 d={d} set={set} /> : current === 4 ? <Step04 d={d} set={set} onUpload={onUpload} />
    : current === 5 ? <Step05 d={d} set={set} onUpload={onUpload} /> : current === 6 ? <Step06 d={d} set={set} onUpload={onUpload} />
    : current === 7 ? <Step07 d={d} set={set} /> : current === 8 ? <Step08 d={d} set={set} />
    : current === 9 ? <Step09 d={d} set={set} /> : <Step10 d={d} set={set} />;
  return (<div className="space-y-2"><div className="mx-auto w-full max-w-3xl px-6 pt-6">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Veterinarian onboarding</h1>
      <p className="text-sm text-muted-foreground mt-1">Ten steps, saved as you go. State placement is last — it decides how your application is routed.</p></div>
    <WizardShell steps={STEPS} current={current} onStep={(n) => { if (n < current) setCurrent(n); }} saving={saving} error={error}>
      {body}
      <div className="mt-6 flex items-center justify-between">
        <button type="button" disabled={current === 1 || saving} onClick={() => setCurrent(current - 1)} className="rounded-md border px-4 py-2 text-sm font-medium text-foreground disabled:opacity-50 cursor-pointer">Back</button>
        {current < 10
          ? <button type="button" disabled={saving} onClick={next} className="rounded-md border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-4 py-2 text-sm font-semibold disabled:opacity-50 cursor-pointer">Save & continue</button>
          : <button type="button" disabled={saving} onClick={submit} className="rounded-md border border-border bg-white text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 px-4 py-2 text-sm font-semibold disabled:opacity-50 cursor-pointer">{saving ? 'Submitting…' : 'Submit application'}</button>}
      </div>
      {current === 10 && <p className="mt-3 text-xs text-muted-foreground">Placement states: {stateCodes(d.placementStates || d.licenseStates || d.licenseState).join(', ') || '—'}</p>}
    </WizardShell></div>);
}
