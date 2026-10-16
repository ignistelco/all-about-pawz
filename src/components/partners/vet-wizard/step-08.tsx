'use client';
import { Field, inputCls, type SetFn, type VetWizardData } from './types';
export default function Step08({ d, set }: { d: VetWizardData; set: SetFn }) {
  return (<div className="space-y-4"><h2 className="text-lg font-semibold text-foreground">Payout setup</h2>
    <p className="text-sm text-muted-foreground">Payouts run on Stripe Connect Express — the platform money rail. This step records only the onboarding handoff: Stripe collects your banking and tax details directly on its hosted flow; we never see or store them here. Your consult pricing is set by the platform team after credentialing — no fee is collected or set in this wizard.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Payout contact email" required><input type="email" className={inputCls} value={d.payoutEmail} onChange={(e) => set('payoutEmail', e.target.value)} placeholder={d.email || 'you@clinic.com'} /></Field>
    </div>
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm text-foreground"><input type="radio" name="stripe-handoff" checked={d.stripeHandoff === 'now'} onChange={() => set('stripeHandoff', 'now')} /> Start Stripe Connect onboarding after my application is submitted.</label>
      <label className="flex items-center gap-2 text-sm text-foreground"><input type="radio" name="stripe-handoff" checked={d.stripeHandoff === 'later'} onChange={() => set('stripeHandoff', 'later')} /> Send me the Stripe Connect onboarding link after credentialing.</label>
    </div></div>);
}
