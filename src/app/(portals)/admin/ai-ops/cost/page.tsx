'use client';

import { useEffect, useState } from 'react';
import { Wallet, Cpu, Layers } from 'lucide-react';

type CostBreakdown = { label: string; amount: number };

export default function AiCostPage() {
  const [total, setTotal] = useState(0);
  const [byModel, setByModel] = useState<CostBreakdown[]>([]);
  const [byFeature, setByFeature] = useState<CostBreakdown[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // TODO(fetch): fetch from the `ai_invocations` table once it exists.
    // Table `ai_invocations` does not exist yet — cost stays at $0.00 and
    // breakdowns stay empty until invocation logging is enabled.
    setTotal(0);
    setByModel([]);
    setByFeature([]);
    setLoading(false);
  }, []);

  const fmt = (n: number) => `$${n.toFixed(2)}`;
  const max = Math.max(0, ...byModel.map(b => b.amount), ...byFeature.map(b => b.amount));

  const barRow = (b: CostBreakdown) => (
    <div key={b.label} className="flex items-center gap-3">
      <span className="text-[12px] text-muted-foreground w-32 truncate">{b.label}</span>
      <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: max > 0 ? `${(b.amount / max) * 100}%` : '0%' }}
        />
      </div>
      <span className="text-[12px] font-medium w-16 text-right">{fmt(b.amount)}</span>
    </div>
  );

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Wallet className="size-6" /> AI Cost
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Token spend over the last 30 days, broken down by model and feature.
        </p>
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : (
        <>
          <div className="bg-card border border-border rounded-xl p-6">
            <p className="text-[12px] font-medium uppercase tracking-wider text-muted-foreground">Total spend (30d)</p>
            <p className="text-3xl font-semibold tracking-tight text-foreground mt-2">{fmt(total)}</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-card border border-border rounded-xl p-6">
              <h2 className="text-[14px] font-semibold text-foreground flex items-center gap-2">
                <Cpu className="size-4" /> By model
              </h2>
              <div className="mt-4 space-y-3">
                {byModel.length === 0 ? (
                  <p className="text-[13px] text-muted-foreground">No model spend recorded.</p>
                ) : (
                  byModel.map(barRow)
                )}
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl p-6">
              <h2 className="text-[14px] font-semibold text-foreground flex items-center gap-2">
                <Layers className="size-4" /> By feature
              </h2>
              <div className="mt-4 space-y-3">
                {byFeature.length === 0 ? (
                  <p className="text-[13px] text-muted-foreground">No feature spend recorded.</p>
                ) : (
                  byFeature.map(barRow)
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="bg-muted/50 border border-border rounded-xl p-4">
        <p className="text-[13px] text-muted-foreground">
          Cost tracking activates when <span className="font-mono text-[12px]">ai_invocations</span> logging is enabled.
        </p>
      </div>
    </div>
  );
}
