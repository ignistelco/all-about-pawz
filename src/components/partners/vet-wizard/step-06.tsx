'use client';
import { DocUpload, type UploadFn } from './doc-upload';
import { Field, inputCls, type SetFn, type VetWizardData } from './types';
export default function Step06({ d, set, onUpload }: { d: VetWizardData; set: SetFn; onUpload: UploadFn }) {
  const t = (k: keyof VetWizardData) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value as never);
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">Professional documents</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Malpractice / liability insurance provider" required><input className={inputCls} value={d.insuranceProvider} onChange={t('insuranceProvider')} /></Field>
      <Field label="Policy number" required><input className={inputCls} value={d.insurancePolicy} onChange={t('insurancePolicy')} /></Field>
      <Field label="Insurance expires"><input type="date" className={inputCls} value={d.insuranceExpires} onChange={t('insuranceExpires')} /></Field>
      <Field label="Certifications (one per line)"><textarea className={inputCls} rows={3} value={d.certifications} onChange={t('certifications')} placeholder="Fear Free Certified…" /></Field>
    </div>
    <DocUpload label="Insurance certificate" documentType="insurance_document" step={6} value={d.insuranceDoc} onUpload={async (dt, s, f) => { const r = await onUpload(dt, s, f); set('insuranceDoc', r); return r; }} />
    <DocUpload label="Certification document" documentType="certification_document" step={6} value={null} onUpload={onUpload} /></div>);
}
