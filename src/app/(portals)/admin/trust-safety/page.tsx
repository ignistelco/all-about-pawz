'use client';

import Link from 'next/link';
import {
  ShieldAlert,
  Flag,
  Scale,
  FileSearch,
  CheckCircle2,
  BookOpen,
  ArrowRight,
  Activity,
} from 'lucide-react';

const STATS = [
  {
    label: 'Open Violations',
    value: 0,
    href: '/admin/trust-safety/violations',
    icon: Flag,
    hint: 'Awaiting review',
  },
  {
    label: 'Pending Appeals',
    value: 0,
    href: '/admin/trust-safety/appeals',
    icon: Scale,
    hint: 'From sellers',
  },
  {
    label: 'Active Investigations',
    value: 0,
    href: '/admin/trust-safety/investigations',
    icon: FileSearch,
    hint: 'Open or in progress',
  },
  {
    label: 'Resolved (30d)',
    value: 0,
    href: '/admin/trust-safety/violations',
    icon: CheckCircle2,
    hint: 'Last 30 days',
  },
];

export default function TrustSafetyPage() {
  // TODO: wire to real data once the `violations`, `appeals`, and
  // `investigations` Supabase tables exist. Replace the hard-coded zeros
  // above with counts from e.g. `fetch('/api/admin/trust-safety/summary')`.

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <ShieldAlert className="size-6" /> Trust & Safety
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Marketplace policy enforcement — violations, appeals, and investigations.
          </p>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {STATS.map((s) => {
          const Icon = s.icon;
          return (
            <Link
              key={s.label}
              href={s.href}
              className="bg-card border border-border rounded-xl p-5 hover:border-foreground/30 transition-colors group"
            >
              <div className="flex items-center justify-between">
                <Icon className="size-5 text-muted-foreground" />
                <ArrowRight className="size-4 text-muted-foreground/40 group-hover:text-foreground group-hover:translate-x-0.5 transition-all" />
              </div>
              <p className="text-3xl font-semibold mt-3">{s.value}</p>
              <p className="text-[13px] font-medium text-foreground mt-1">{s.label}</p>
              <p className="text-[12px] text-muted-foreground">{s.hint}</p>
            </Link>
          );
        })}
      </div>

      {/* Recent activity */}
      <div className="bg-card border border-border rounded-xl">
        <div className="px-5 py-4 border-b border-border">
          <h2 className="text-[15px] font-semibold flex items-center gap-2">
            <Activity className="size-4 text-muted-foreground" /> Recent activity
          </h2>
        </div>
        <div className="p-12 text-center">
          <Activity className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No recent activity</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Violation reports, appeal decisions, and investigation updates will appear here.
          </p>
        </div>
      </div>

      {/* Quick links */}
      <div>
        <h2 className="text-[15px] font-semibold mb-3">Quick links</h2>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/admin/policies"
            className="inline-flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted transition-colors"
          >
            <BookOpen className="size-4" /> Marketplace Policies
          </Link>
          <Link
            href="/admin/trust-safety/violations"
            className="inline-flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted transition-colors"
          >
            <Flag className="size-4" /> Violations Queue
          </Link>
          <Link
            href="/admin/trust-safety/appeals"
            className="inline-flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted transition-colors"
          >
            <Scale className="size-4" /> Appeals Queue
          </Link>
          <Link
            href="/admin/trust-safety/investigations"
            className="inline-flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted transition-colors"
          >
            <FileSearch className="size-4" /> Investigations
          </Link>
        </div>
      </div>
    </div>
  );
}
