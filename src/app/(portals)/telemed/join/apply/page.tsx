import VetWizard from '@/components/partners/vet-wizard';
// /telemed/join/apply — the 10-step veterinarian onboarding wizard.
// Final step is state placement; submit runs the existing VCPR
// attestation verdict (proceeds to credentialing, or converts to
// referral partner + telemedicine waitlist with the gate's notice).
export default function VetWizardPage() { return <VetWizard />; }
