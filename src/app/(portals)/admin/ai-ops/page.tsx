'use client';

import Link from 'next/link';
import { Cpu, FileText, FlaskConical, AlertTriangle, Wallet, Activity, ArrowUpRight } from 'lucide-react';

const stats = [
  { label: 'Models', value: '0', icon: Cpu, href: '/admin/ai-ops/models', description: 'AI models registered' },
  { label: 'Prompts', value: '0', icon: FileText, href: '/admin/ai-ops/prompts', description: 'Prompt templates' },
  { label: 'Evals run', value: '0', icon: FlaskConical, href: '/admin/ai-ops/evals', description: 'Evaluation suites executed' },
  { label: 'Open incidents', value: '0', icon: AlertTriangle, href: '/admin/ai-ops/incidents', description: 'Unresolved incidents' },
  { label: 'Spend (30d)', value: '$0.00', icon: Wallet, href: '/admin/ai-ops/cost', description: 'Last 30 days' },
];

export default function AiOpsOverviewPage() {
  // TODO(fetch): replace empty arrays below once the observability tables exist.
  //   - ai_models      -> models count + recent invocations summary
  //   - ai_prompts     -> prompts count
  //   - ai_evals       -> evals run count
  //   - ai_incidents   -> open incidents count
  //   - ai_invocations -> spend (30d) + recent invocation rows
  // These tables do not exist yet — dashboards render empty states until then.
  const invocations: never[] = [];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Activity className="size-6" /> AI Ops
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Observability for AI models, prompts, evaluations, incidents, and spend.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {stats.map(s => (
          <Link
            key={s.label}
            href={s.href}
            className="bg-card border border-border rounded-xl p-5 hover:border-primary/40 transition-colors group"
          >
            <div className="flex items-center justify-between">
              <s.icon className="size-5 text-muted-foreground group-hover:text-primary transition-colors" />
              <ArrowUpRight className="size-4 text-muted-foreground/40 group-hover:text-primary transition-colors" />
            </div>
            <p className="text-2xl font-semibold tracking-tight text-foreground mt-3">{s.value}</p>
            <p className="text-[12px] font-medium text-foreground mt-0.5">{s.label}</p>
            <p className="text-[11px] text-muted-foreground">{s.description}</p>
          </Link>
        ))}
      </div>

      <div className="bg-card border border-border rounded-xl p-12 text-center">
        <Activity className="size-10 mx-auto text-muted-foreground/40" />
        <p className="text-[14px] font-medium text-foreground mt-3">No recent AI invocations</p>
        <p className="text-[13px] text-muted-foreground mt-1 max-w-md mx-auto">
          Invocation logging is not enabled yet. Recent model calls will appear here once
          the <span className="font-mono text-[12px]">ai_invocations</span> table exists and logging is turned on.
        </p>
      </div>
    </div>
  );
}
