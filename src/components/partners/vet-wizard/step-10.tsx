'use client';
import { VCPR_ATTESTATION_TEXT } from '@/lib/telemed/shared';
import { Field, inputCls, stateCodes, type SetFn, type VetWizardData } from './types';
// STEP 10 — STATE PLACEMENT (final). The vet confirms their state(s) of
// licensure and, for telemedicine, completes the per-state VCPR
// attestation in parseVcprAttestations shape. Submit (orchestrator)
// runs the EXISTING verdict: >=1 state permits virtual care -> the
// application proceeds to credentialing review; NO state permits ->
// automatic conversion to referral partner + telemedicine waitlist and
// the completion screen shows the gate's conversionNotice. lead_only:
// placement is recorded with no attestation and no gate.
export default function Step10({ d, set }: { d: VetWizardData; set: SetFn }) {
  const states = stateCodes(d.placementStates || d.licenseStates || d.licenseState);
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">State placement</h2>
    <p className="text-sm text-muted-foreground">Confirm the state(s) where you are licensed. This placement is final: it is what your application is reviewed — and routed — against.</p>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="State(s) of licensure" required>
      <input className={inputCls} value={d.placementStates} onChange={(e) => set('placementStates', e.target.value)} placeholder={d.licenseStates || 'TN, MS'} /></Field></div>
    {d.partnerType === 'telemedicine' ? (<>
      <p className="text-sm text-muted-foreground">{VCPR_ATTESTATION_TEXT}</p>
      {states.length === 0 && <p className="text-sm text-muted-foreground">Enter at least one 2-letter state code above so the attestation can name it.</p>}
      {states.map((s) => (<fieldset key={s} className="rounded-md border p-3 space-y-2">
        <legend className="px-1 text-sm font-medium text-foreground">{s}</legend>
        <label className="flex items-start gap-2 text-sm text-foreground"><input type="radio" name={`attest-${s}`} className="mt-0.5" checked={d.attestations[s] === true} onChange={() => set('attestations', { ...d.attestations, [s]: true })} /> In {s}, a VCPR may be established through virtual care.</label>
        <label className="flex items-start gap-2 text-sm text-foreground"><input type="radio" name={`attest-${s}`} className="mt-0.5" checked={d.attestations[s] === false} onChange={() => set('attestations', { ...d.attestations, [s]: false })} /> In {s}, an in-person examination is required first.</label>
      </fieldset>))}
      <label className="flex items-start gap-2 text-sm text-foreground"><input type="checkbox" className="mt-0.5" checked={d.attestAgreed} onChange={(e) => set('attestAgreed', e.target.checked)} /> I attest to the answers above, given as the veterinarian named on this application.</label>
      <p className="text-xs text-muted-foreground">What happens on submit: if at least one state permits virtual care, your application proceeds to credentialing review. If none does, you are not rejected — your application converts automatically to a referral partnership (pet parents in your area can still be sent your way) and you join the telemedicine waitlist for your state(s).</p>
    </>) : (<p className="text-sm text-muted-foreground">Referral partners do not attest and are never gated on virtual care — this step records your placement states and submits your application to partner review.</p>)}
  </div>);
}
