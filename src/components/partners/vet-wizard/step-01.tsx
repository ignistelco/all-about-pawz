'use client';
import type { SetFn, VetWizardData } from './types';
export default function Step01({ d, set }: { d: VetWizardData; set: SetFn }) {
  const opt = (v: 'lead_only' | 'telemedicine', t: string, body: string) => (
    <button type="button" onClick={() => set('partnerType', v)} className={`w-full rounded-lg border p-4 text-left cursor-pointer ${d.partnerType === v ? 'border-primary ring-2 ring-ring' : ''}`}>
      <span className="text-sm font-semibold text-foreground">{t}</span><span className="block mt-1 text-sm text-muted-foreground">{body}</span></button>);
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">Overview & partner type</h2>
    <p className="text-sm text-muted-foreground">Ten steps: practice, contact, identity & tax packet, license, professional documents, services, payout setup, policy acceptance, and — last — state placement, where you confirm your states of licensure and (for telemedicine) attest per state whether virtual care may establish a VCPR there. Your progress saves as a draft you can resume.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {opt('lead_only', 'Referral partner (lead only)', 'Receive vet leads for the zip codes you serve. No telemedicine, no VCPR attestation — step 10 records your state placement only.')}
      {opt('telemedicine', 'Telemedicine partner', 'Join the vet portal: review leads, write case notes, answer pet parents on Pawzsly, and run telemedicine sessions where your attestation permits virtual care.')}
    </div></div>);
}
