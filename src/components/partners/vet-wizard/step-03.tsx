'use client';
import { Field, inputCls, type SetFn, type VetWizardData } from './types';
export default function Step03({ d, set }: { d: VetWizardData; set: SetFn }) {
  const t = (k: keyof VetWizardData) => (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value as never);
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">Contact, address & service area</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Address"><input className={inputCls} value={d.address} onChange={t('address')} /></Field>
      <Field label="City"><input className={inputCls} value={d.city} onChange={t('city')} /></Field>
      <Field label="State"><input className={inputCls} value={d.state} onChange={t('state')} placeholder="TN" /></Field>
      <Field label="ZIP"><input className={inputCls} value={d.zip} onChange={t('zip')} /></Field>
      <Field label="Zip codes served" required><input className={inputCls} value={d.zipCodesServed} onChange={t('zipCodesServed')} placeholder="38103, 38104, 38111" /></Field>
    </div><p className="text-xs text-muted-foreground">Contact email and phone are on step 2. Leads are routed by the zip codes you serve.</p></div>);
}
