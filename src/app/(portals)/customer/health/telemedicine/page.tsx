'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Stethoscope,
  CalendarPlus,
  ClipboardList,
  Building2,
  Pill,
  HeartPulse,
  Bell,
  FlaskConical,
  ShieldPlus,
  ChevronRight,
  Video,
  Lock,
  Wallet,
  ShoppingBag,
} from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// Telemedicine — Customer Portal §19 · PET OWNER EXPERIENCE home.
// Sunny's two doors: "Book a doctor. Or request a doc."
//   Book    → pick a vet from the telemedicine roster, pick a time
//   Request → no vet chosen; the request lands unassigned and the platform
//             matches a vet (the same consultation_sessions record — vet_id
//             NULL until matched; migration 20261051)
// Below the doors: the customer's own consults (real rows, honest empty
// state) and the doors into the vet directory (§19.1) and prescriptions
// (§19.2/§19.5). Order history for consults lives on Vet Appointments.
// ============================================================================

interface Consult {
  id: string;
  vetId: string | null;
  vetName: string | null;
  petName: string | null;
  patientState: string;
  scheduledAt: string | null;
  status: string;
  chiefComplaint: string | null;
  grossConsultFeeCents: number;
  currency: string;
  createdAt: string;
  video?: {
    state: 'recorded' | 'not_configured' | 'awaiting_start';
    provider: 'zoom' | 'google_meet' | null;
    joinUrl: string | null;
    meetingRecordedAt: string | null;
  };
}

const fmtDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const feeLabel = (cents: number, currency: string) =>
  `${currency === 'USD' ? '$' : ''}${(cents / 100).toFixed(2)}${currency === 'USD' ? '' : ` ${currency}`}`;

const statusTone = (s: string) =>
  s === 'completed'
    ? 'bg-success/10 text-success border-success/20'
    : s === 'cancelled' || s === 'failed' || s === 'no_show'
      ? 'bg-destructive/10 text-destructive border-destructive/20'
      : 'bg-muted text-muted-foreground border-border';

export default function TelemedicineHomePage() {
  const [consults, setConsults] = useState<Consult[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/customer/telemedicine/consults', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { consults: [] }))
      .then((d) => setConsults(Array.isArray(d.consults) ? d.consults : []))
      .catch(() => setConsults([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Stethoscope className="size-5" /> Telemedicine
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          A video visit with a licensed vet — for the pets on your account.
        </p>
      </div>

      {/* The two doors */}
      <div className="grid gap-4 md:grid-cols-2">
        <Link
          href="/customer/health/telemedicine/book?mode=book"
          className="bg-card border border-border rounded-xl shadow-card p-5 hover:border-primary/40 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="size-10 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center">
              <CalendarPlus className="size-5" />
            </div>
            <ChevronRight className="size-4 text-muted-foreground" />
          </div>
          <p className="font-bar text-[16px] font-semibold mt-3">Book a doctor</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Pick a vet from the telemedicine roster and choose a time that works for you.
          </p>
        </Link>
        <Link
          href="/customer/health/telemedicine/book?mode=request"
          className="bg-card border border-border rounded-xl shadow-card p-5 hover:border-primary/40 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="size-10 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center">
              <ClipboardList className="size-5" />
            </div>
            <ChevronRight className="size-4 text-muted-foreground" />
          </div>
          <p className="font-bar text-[16px] font-semibold mt-3">Request a doc</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            No vet in mind? Tell us what&apos;s going on with your pet — we&apos;ll match a vet
            and confirm your consult.
          </p>
        </Link>
      </div>

      {/* My consults */}
      <div className="bg-card border border-border rounded-xl shadow-card">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
          <h2 className="font-bar text-[15px] font-semibold">Your consults</h2>
          <Link
            href="/customer/appointments/vet"
            className="text-[12px] font-medium text-primary hover:underline"
          >
            Full history &amp; records
          </Link>
        </div>
        {loading ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground">Loading your consults…</p>
        ) : consults.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <Stethoscope className="size-8 mx-auto text-muted-foreground/50" />
            <p className="text-[14px] font-medium mt-3">No telemedicine consults yet</p>
            <p className="text-[13px] text-muted-foreground mt-1">
              Book a doctor above, or request a doc and we&apos;ll match one to your pet.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {consults.slice(0, 5).map((c) => (
              <div key={c.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium truncate">
                    {c.petName || 'Your pet'}
                    {' · '}
                    {c.vetName ? `Dr. ${c.vetName}` : 'Awaiting a vet match'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {c.scheduledAt ? `For ${fmtDate(c.scheduledAt)}` : `Filed ${fmtDate(c.createdAt)}`}
                    {' · '}
                    {c.patientState}
                    {c.chiefComplaint ? ` · ${c.chiefComplaint}` : ''}
                  </p>
                  {c.video?.state === 'recorded' && c.video.joinUrl ? (
                    <a
                      href={c.video.joinUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 mt-2 text-[12px] font-medium text-primary hover:underline"
                    >
                      <Video className="size-3.5" /> Join video visit
                    </a>
                  ) : c.video?.state === 'awaiting_start' ? (
                    <p className="text-[12px] text-muted-foreground mt-2">
                      Your video link will appear here when your vet starts the visit.
                    </p>
                  ) : c.video?.state === 'not_configured' ? (
                    <p className="text-[12px] text-muted-foreground mt-2">
                      Video calling isn&apos;t set up yet — the care team will contact you about this visit.
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[12px] tabular-nums text-muted-foreground">
                    {feeLabel(c.grossConsultFeeCents, c.currency)}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase',
                      statusTone(c.status),
                    )}
                  >
                    {c.status.replace('_', ' ')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* §19.1 + prescriptions doors */}
      <div className="grid gap-4 md:grid-cols-2">
        <Link
          href="/customer/health/telemedicine/directory"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <Building2 className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">Find a vet</p>
            <p className="text-[12px] text-muted-foreground">
              Telemedicine vets and local practices near you.
            </p>
          </div>
        </Link>
        <Link
          href="/customer/health/prescriptions"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <Pill className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">My Prescriptions</p>
            <p className="text-[12px] text-muted-foreground">
              Compare pharmacies, request a transfer or a refill.
            </p>
          </div>
        </Link>
        <Link
          href="/customer/health/telemedicine/reminders"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <Bell className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">Medication reminders</p>
            <p className="text-[12px] text-muted-foreground">
              Dose reminders for your pets, sent by email and text.
            </p>
          </div>
        </Link>
        <Link
          href="/customer/health/telemedicine/labs"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <FlaskConical className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">Lab results</p>
            <p className="text-[12px] text-muted-foreground">
              Tests your care team ordered and their results.
            </p>
          </div>
        </Link>
        <Link
          href="/customer/health/telemedicine/triage"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <HeartPulse className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">Tele-triage sessions</p>
            <p className="text-[12px] text-muted-foreground">
              Health check-ins Pawzsly collected for your pets, with their urgency scores.
            </p>
          </div>
        </Link>
        <Link
          href="/customer/health/telemedicine/health-record"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <ShieldPlus className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">Medications &amp; allergies</p>
            <p className="text-[12px] text-muted-foreground">
              What your pets are taking and what they&rsquo;re allergic to — shared with your care team.
            </p>
          </div>
        </Link>
        <Link
          href="/customer/health/telemedicine/recommended"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <ShoppingBag className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">Recommended by your vet</p>
            <p className="text-[12px] text-muted-foreground">
              Over-the-counter and diet products your veterinarian recommended for your pets.
            </p>
          </div>
        </Link>
        <Link
          href="/customer/health/telemedicine/cabinet"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <Lock className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">File Cabinet</p>
            <p className="text-[12px] text-muted-foreground">
              The documents of your visits, behind their own PIN.
            </p>
          </div>
        </Link>
        <Link
          href="/customer/health/telemedicine/billing"
          className="bg-card border border-border rounded-xl shadow-card p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <Wallet className="size-5 text-primary shrink-0" />
          <div>
            <p className="text-[13px] font-medium">Billing &amp; payments</p>
            <p className="text-[12px] text-muted-foreground">
              Pay for a consult and see its insurance claims.
            </p>
          </div>
        </Link>
      </div>
    </div>
  );
}
