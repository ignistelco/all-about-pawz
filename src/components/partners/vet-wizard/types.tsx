export interface DocRef { id: string; filename: string | null }
export interface VetWizardData {
  partnerType: 'lead_only' | 'telemedicine' | '';
  practiceName: string; contactName: string; email: string; phone: string;
  entityLegalName: string; entityType: string; yearsInPractice: string; website: string;
  address: string; city: string; state: string; zip: string; zipCodesServed: string;
  taxId: string; taxIdDoc: DocRef | null; govIdDoc: DocRef | null;
  licenseNumber: string; licenseState: string; licenseStates: string; licenseExpires: string; licenseDoc: DocRef | null;
  insuranceProvider: string; insurancePolicy: string; insuranceExpires: string; insuranceDoc: DocRef | null; certifications: string;
  services: string[]; otherServices: string; virtualPlatform: string; virtualReady: boolean; weeklyAvailability: string;
  payoutEmail: string; stripeHandoff: 'now' | 'later';
  conductAccepted: boolean; vcprResponsibilityAccepted: boolean; signatoryName: string;
  placementStates: string; attestations: Record<string, boolean>; attestAgreed: boolean;
}
export const emptyVetData: VetWizardData = {
  partnerType: '', practiceName: '', contactName: '', email: '', phone: '',
  entityLegalName: '', entityType: '', yearsInPractice: '', website: '',
  address: '', city: '', state: '', zip: '', zipCodesServed: '',
  taxId: '', taxIdDoc: null, govIdDoc: null,
  licenseNumber: '', licenseState: '', licenseStates: '', licenseExpires: '', licenseDoc: null,
  insuranceProvider: '', insurancePolicy: '', insuranceExpires: '', insuranceDoc: null, certifications: '',
  services: [], otherServices: '', virtualPlatform: '', virtualReady: false, weeklyAvailability: '',
  payoutEmail: '', stripeHandoff: 'later',
  conductAccepted: false, vcprResponsibilityAccepted: false, signatoryName: '',
  placementStates: '', attestations: {}, attestAgreed: false,
};
export type SetFn = <K extends keyof VetWizardData>(k: K, v: VetWizardData[K]) => void;
export const inputCls = 'w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';
export function Field({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (<label className="block"><span className="text-xs font-medium text-muted-foreground">{label}{required ? ' *' : ''}</span>{children}</label>);
}
export const stateCodes = (csv: string): string[] => {
  const out: string[] = [];
  for (const raw of csv.split(/[,\s]+/)) { const c = raw.trim().toUpperCase(); if (/^[A-Z]{2}$/.test(c) && !out.includes(c)) out.push(c); }
  return out;
};
export function stepPayload(step: number, d: VetWizardData): Record<string, unknown> {
  switch (step) {
    case 1: return { partnerType: d.partnerType };
    case 2: return { practiceName: d.practiceName, contactName: d.contactName, email: d.email, phone: d.phone, entityLegalName: d.entityLegalName, entityType: d.entityType, yearsInPractice: d.yearsInPractice, website: d.website };
    case 3: return { address: d.address, city: d.city, state: d.state, zip: d.zip, zipCodesServed: d.zipCodesServed };
    case 4: return { taxId: d.taxId, taxIdDoc: d.taxIdDoc, govIdDoc: d.govIdDoc, entityLegalName: d.entityLegalName, entityType: d.entityType };
    case 5: return { licenseNumber: d.licenseNumber, licenseState: d.licenseState, licenseStates: d.licenseStates, licenseExpires: d.licenseExpires, licenseDoc: d.licenseDoc };
    case 6: return { insuranceProvider: d.insuranceProvider, insurancePolicy: d.insurancePolicy, insuranceExpires: d.insuranceExpires, insuranceDoc: d.insuranceDoc, certifications: d.certifications };
    case 7: return { services: d.services, otherServices: d.otherServices, virtualPlatform: d.virtualPlatform, virtualReady: d.virtualReady, weeklyAvailability: d.weeklyAvailability };
    case 8: return { payoutEmail: d.payoutEmail, stripeHandoff: d.stripeHandoff, rail: 'stripe_connect_express' };
    case 9: return { conductAccepted: d.conductAccepted, vcprResponsibilityAccepted: d.vcprResponsibilityAccepted, signatoryName: d.signatoryName, acceptedAt: new Date().toISOString() };
    case 10: return { placementStates: d.placementStates, attestations: d.attestations, attestAgreed: d.attestAgreed };
    default: return {};
  }
}
export function hydrate(steps: Record<string, Record<string, unknown>>): Partial<VetWizardData> {
  const out: Record<string, unknown> = {};
  for (const n of Object.keys(steps).sort()) Object.assign(out, steps[n]);
  delete out.acceptedAt; delete out.rail;
  return out as Partial<VetWizardData>;
}
export function validateStep(step: number, d: VetWizardData): string | null {
  switch (step) {
    case 1: return d.partnerType ? null : 'Choose lead-only or telemedicine.';
    case 2: return d.practiceName && d.contactName && /.+@.+\..+/.test(d.email) ? null : 'Practice name, contact name and a valid email are required.';
    case 3: return d.zipCodesServed.trim() ? null : 'List the zip codes you serve.';
    case 4: return d.taxId.trim() ? null : 'Tax ID (EIN or SSN for sole proprietors) is required for the tax packet.';
    case 5: return d.licenseNumber.trim() && stateCodes(d.licenseStates || d.licenseState).length ? null : 'License number and at least one state of licensure are required.';
    case 6: return d.insuranceProvider.trim() && d.insurancePolicy.trim() ? null : 'Malpractice/liability insurance provider and policy number are required.';
    case 7: return d.services.length || d.otherServices.trim() ? null : 'Select at least one service you offer.';
    case 8: return /.+@.+\..+/.test(d.payoutEmail || d.email) ? null : 'A payout contact email is required for the Stripe Connect handoff.';
    case 9: return d.conductAccepted && d.vcprResponsibilityAccepted && d.signatoryName.trim() ? null : 'Both policy acceptances and the signing veterinarian name are required.';
    case 10: {
      const states = stateCodes(d.placementStates || d.licenseStates || d.licenseState);
      if (!states.length) return 'Confirm at least one state of licensure for placement.';
      if (d.partnerType === 'telemedicine') {
        if (states.some((s) => typeof d.attestations[s] !== 'boolean')) return 'Answer the virtual-care attestation for each placement state.';
        if (!d.attestAgreed) return 'Check the attestation box to submit.';
      }
      return null;
    }
    default: return null;
  }
}
