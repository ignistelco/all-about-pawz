'use client';
import { Field, inputCls, type SetFn, type VetWizardData } from './types';
export default function Step09({ d, set }: { d: VetWizardData; set: SetFn }) {
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">Policy acceptance</h2>
    <div className="space-y-3 rounded-md border p-3 text-sm text-muted-foreground">
      <p><span className="font-medium text-foreground">Telemedicine conduct.</span> I will practice within my licensure, document every consult, escalate emergencies to in-person care, and follow the platform&apos;s record-keeping and privacy rules for every virtual visit.</p>
      <p><span className="font-medium text-foreground">VCPR responsibility.</span> I am responsible for my own VCPR determinations. My step-10 attestation is given under my professional responsibility, and I will update it if my licensure or a state&apos;s rules change. The platform relies on that attestation to route consults — it does not make the determination for me.</p>
    </div>
    <label className="flex items-start gap-2 text-sm text-foreground"><input type="checkbox" className="mt-0.5" checked={d.conductAccepted} onChange={(e) => set('conductAccepted', e.target.checked)} /> I accept the telemedicine conduct policy.</label>
    <label className="flex items-start gap-2 text-sm text-foreground"><input type="checkbox" className="mt-0.5" checked={d.vcprResponsibilityAccepted} onChange={(e) => set('vcprResponsibilityAccepted', e.target.checked)} /> I accept VCPR responsibility as described above.</label>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Signing veterinarian (full name)" required><input className={inputCls} value={d.signatoryName} onChange={(e) => set('signatoryName', e.target.value)} placeholder={d.contactName || 'Dr. …'} /></Field></div></div>);
}
