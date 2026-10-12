'use client';

import { useEffect, useState } from 'react';
import { Plus, Cpu } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

type AiModel = {
  id: string;
  name: string;
  provider: string;
  purpose: string | null;
  status: 'active' | 'deprecated' | 'experimental';
  avgLatencyMs: number | null;
  costPer1kTokens: number | null;
};

export default function AiModelsPage() {
  const [models, setModels] = useState<AiModel[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // TODO(fetch): fetch from the `ai_models` table once it exists.
    // Table `ai_models` does not exist yet — render the empty state until then.
    setModels([]);
    setLoading(false);
  }, []);

  const statusVariant = (s: AiModel['status']) =>
    s === 'active' ? 'default' : s === 'deprecated' ? 'destructive' : 'secondary';

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Cpu className="size-6" /> AI Models
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Registered models, providers, latency, and token costs.
          </p>
        </div>
        <button className="px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold flex items-center gap-2 cursor-pointer">
          <Plus className="size-4" /> Register Model
        </button>
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : models.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <Cpu className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No AI models registered.</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Register a model to track latency, cost, and incidents.
          </p>
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Model</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Provider</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Purpose</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Avg latency</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Cost/1k tokens</th>
                <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {models.map(m => (
                <tr key={m.id} className="border-t border-border hover:bg-muted/50">
                  <td className="p-3 font-medium">{m.name}</td>
                  <td className="p-3 text-muted-foreground">{m.provider}</td>
                  <td className="p-3 text-muted-foreground">{m.purpose ?? '—'}</td>
                  <td className="p-3"><Badge variant={statusVariant(m.status)}>{m.status}</Badge></td>
                  <td className="p-3 text-muted-foreground">{m.avgLatencyMs != null ? `${m.avgLatencyMs} ms` : '—'}</td>
                  <td className="p-3 text-muted-foreground">{m.costPer1kTokens != null ? `$${m.costPer1kTokens.toFixed(4)}` : '—'}</td>
                  <td className="p-3 text-right">
                    <button className="text-primary hover:underline text-[11px] cursor-pointer">View</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
