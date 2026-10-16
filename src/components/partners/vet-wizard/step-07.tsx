'use client';
import { Field, inputCls, type SetFn, type VetWizardData } from './types';
const SERVICES = ['Telemedicine consults', 'Pawzsly question answers', 'In-clinic referrals', 'Follow-up care', 'Nutrition counseling', 'Behavior counseling', 'Preventive care plans'];
export default function Step07({ d, set }: { d: VetWizardData; set: SetFn }) {
  const toggle = (s: string) => set('services', d.services.includes(s) ? d.services.filter((x) => x !== s) : [...d.services, s]);
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">Services & telemedicine readiness</h2>
    <div className="space-y-2">{SERVICES.map((s) => (
      <label key={s} className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={d.services.includes(s)} onChange={() => toggle(s)} /> {s}</label>))}</div>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Other services"><input className={inputCls} value={d.otherServices} onChange={(e) => set('otherServices', e.target.value)} /></Field>
      <Field label="Weekly availability"><input className={inputCls} value={d.weeklyAvailability} onChange={(e) => set('weeklyAvailability', e.target.value)} placeholder="e.g. Mon–Thu, ~10 hrs" /></Field>
    </div>
    {d.partnerType === 'telemedicine' && (<div className="space-y-3 rounded-md border p-3">
      <p className="text-sm font-medium text-foreground">Virtual-visit capability</p>
      <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={d.virtualReady} onChange={(e) => set('virtualReady', e.target.checked)} /> I can run video visits with a private space, camera, and reliable internet.</label>
      <Field label="Video platform you use today (if any)"><input className={inputCls} value={d.virtualPlatform} onChange={(e) => set('virtualPlatform', e.target.value)} placeholder="Platform visits run in the portal; outside tools are noted for the desk" /></Field>
    </div>)}</div>);
}
