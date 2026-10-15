'use client';

import { useEffect, useState } from 'react';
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
  Hourglass,
  MessageSquareWarning,
  Repeat,
} from 'lucide-react';

type Summary = {
  openViolations: number;
  resolved30d: number;
  pendingAppeals: number;
  activeInvestigations: number;
  recent: Array<{ id: string; kind: string; label: string | null; status: string; created_at: string }>;
};

export default function TrustSafetyPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/admin/trust-safety/summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && !j.error) setSummary(j);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const stats = [
    { label: 'Open Violations', value: summary?.openViolations ?? 0, href: '/admin/trust-safety/violations', icon: Flag, hint: 'Awaiting review' },
    { label: 'Pending Appeals', value: summary?.pendingAppeals ?? 0, href: '/admin/trust-safety/appeals', icon: Scale, hint: 'From sellers' },
    { label: 'Active Investigations', value: summary?.activeInvestigations ?? 0, href: '/admin/trust-safety/investigations', icon: FileSearch, hint: 'Open or in progress' },
    { label: 'Resolved (30d)', value: summary?.resolved30d ?? 0, href: '/admin/trust-safety/violations?status=resolved', icon: CheckCircle2, hint: 'Last 30 days' },
  ];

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

      {/* Stat cards — real counts from the API */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => {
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
              <p className="text-3xl font-semibold mt-3">{loading ? '—' : s.value}</p>
              <p className="text-[13px] font-medium text-foreground mt-1">{s.label}</p>
              <p className="text-[12px] text-muted-foreground">{s.hint}</p>
            </Link>
          );
        })}
      </div>

      {/* Payout control — the money-model pane seated in this Trust Center
          (Sunny's single-pane ruling): tier -> payout delay policy,
          per-seller tiers, and buyer-Case payout locks/interventions. */}
      <Link
        href="/admin/trust-safety/payouts"
        className="block bg-card border border-border rounded-xl p-5 hover:border-foreground/30 transition-colors group"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold flex items-center gap-2">
            <Hourglass className="size-4 text-muted-foreground" /> Payout Delay & Cases
          </h2>
          <ArrowRight className="size-4 text-muted-foreground/40 group-hover:text-foreground group-hover:translate-x-0.5 transition-all" />
        </div>
        <p className="text-[13px] text-muted-foreground mt-1">
          Tier → payout delay policy (3 / 5 / 7 days), per-seller tiers, and Scenario B case locks —
          freeze a disputed transaction&apos;s payout, then release, refund, or reverse.
        </p>
      </Link>

      {/* Recent activity — real data, honest empty state */}
      <div className="bg-card border border-border rounded-xl">
        <div className="px-5 py-4 border-b border-border">
          <h2 className="text-[15px] font-semibold flex items-center gap-2">
            <Activity className="size-4 text-muted-foreground" /> Recent activity
          </h2>
        </div>
        {loading ? (
          <div className="p-12 text-center text-[13px] text-muted-foreground">Loading…</div>
        ) : !summary?.recent?.length ? (
          <div className="p-12 text-center">
            <Activity className="size-10 mx-auto text-muted-foreground/40" />
            <p className="text-[14px] font-medium text-foreground mt-3">No recent activity</p>
            <p className="text-[13px] text-muted-foreground mt-1">
              Violation reports, appeal decisions, and investigation updates will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {summary.recent.map((r) => (
              <li key={`${r.kind}-${r.id}`} className="px-5 py-3 flex items-center justify-between text-[13px]">
                <div className="flex items-center gap-3">
                  <span className="px-2 py-0.5 rounded-full bg-muted text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {r.kind}
                  </span>
                  <span className="text-foreground truncate max-w-[420px]">{r.label || r.kind}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-muted-foreground">{r.status}</span>
                  <span className="text-muted-foreground/60 text-[12px]">
                    {new Date(r.created_at).toLocaleDateString()}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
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
          <Link
            href="/admin/trust-safety/payouts"
            className="inline-flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted transition-colors"
          >
            <Hourglass className="size-4" /> Payout Delay & Cases
          </Link>
          <Link
            href="/admin/trust-safety/moderation"
            className="inline-flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted transition-colors"
          >
            <MessageSquareWarning className="size-4" /> Content Moderation
          </Link>
          <Link
            href="/admin/trust-safety/repeat-offenders"
            className="inline-flex items-center gap-2 px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted transition-colors"
          >
            <Repeat className="size-4" /> Repeat Offenders
          </Link>
        </div>
      </div>
    </div>
  );
}
