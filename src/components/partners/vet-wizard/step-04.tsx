'use client';
import { DocUpload, type UploadFn } from './doc-upload';
import { Field, inputCls, type SetFn, type VetWizardData } from './types';
export default function Step04({ d, set, onUpload }: { d: VetWizardData; set: SetFn; onUpload: UploadFn }) {
  const t = (k: keyof VetWizardData) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value as never);
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">Identity & tax packet</h2>
    <p className="text-sm text-muted-foreground">The core packet: the entity details from step 2, your tax ID, and two document uploads. Documents go to the credentialing desk with your application — nothing here is published.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Tax ID (EIN, or SSN for sole proprietors)" required><input className={inputCls} value={d.taxId} onChange={t('taxId')} autoComplete="off" /></Field>
      <Field label="Legal entity name"><input className={inputCls} value={d.entityLegalName} onChange={t('entityLegalName')} /></Field>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <DocUpload label="Tax ID document (W-9 or EIN letter)" documentType="tax_id_document" step={4} value={d.taxIdDoc} onUpload={async (dt, s, f) => { const r = await onUpload(dt, s, f); set('taxIdDoc', r); return r; }} />
      <DocUpload label="Government-issued ID" documentType="government_id" step={4} value={d.govIdDoc} onUpload={async (dt, s, f) => { const r = await onUpload(dt, s, f); set('govIdDoc', r); return r; }} />
    </div></div>);
}
