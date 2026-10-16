'use client';
import { DocUpload, type UploadFn } from './doc-upload';
import { Field, inputCls, type SetFn, type VetWizardData } from './types';
export default function Step05({ d, set, onUpload }: { d: VetWizardData; set: SetFn; onUpload: UploadFn }) {
  const t = (k: keyof VetWizardData) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value as never);
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">License & credentials</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="License number" required><input className={inputCls} value={d.licenseNumber} onChange={t('licenseNumber')} /></Field>
      <Field label="State(s) of licensure" required><input className={inputCls} value={d.licenseStates} onChange={t('licenseStates')} placeholder="TN, MS" /></Field>
      <Field label="Primary license state"><input className={inputCls} value={d.licenseState} onChange={t('licenseState')} placeholder="TN" /></Field>
      <Field label="License expires"><input type="date" className={inputCls} value={d.licenseExpires} onChange={t('licenseExpires')} /></Field>
    </div>
    <DocUpload label="License document" documentType="license_document" step={5} value={d.licenseDoc} onUpload={async (dt, s, f) => { const r = await onUpload(dt, s, f); set('licenseDoc', r); return r; }} />
    <p className="text-xs text-muted-foreground">Step 10 (state placement) is built from these states of licensure — confirm them there before you submit.</p></div>);
}
