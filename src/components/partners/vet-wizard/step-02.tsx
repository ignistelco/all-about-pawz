'use client';
import { Field, inputCls, type SetFn, type VetWizardData } from './types';
export default function Step02({ d, set }: { d: VetWizardData; set: SetFn }) {
  const t = (k: keyof VetWizardData) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value as never);
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">Practice & entity details</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Practice name" required><input className={inputCls} value={d.practiceName} onChange={t('practiceName')} /></Field>
      <Field label="Contact (veterinarian) name" required><input className={inputCls} value={d.contactName} onChange={t('contactName')} /></Field>
      <Field label="Email" required><input type="email" className={inputCls} value={d.email} onChange={t('email')} /></Field>
      <Field label="Phone"><input type="tel" className={inputCls} value={d.phone} onChange={t('phone')} /></Field>
      <Field label="Legal entity name"><input className={inputCls} value={d.entityLegalName} onChange={t('entityLegalName')} placeholder="If different from practice name" /></Field>
      <Field label="Entity type"><input className={inputCls} value={d.entityType} onChange={t('entityType')} placeholder="LLC, PLLC, corporation, sole proprietor…" /></Field>
      <Field label="Years in practice"><input className={inputCls} value={d.yearsInPractice} onChange={t('yearsInPractice')} /></Field>
      <Field label="Website"><input className={inputCls} value={d.website} onChange={t('website')} /></Field>
    </div><p className="text-xs text-muted-foreground">Saving this step creates your resumable draft.</p></div>);
}
