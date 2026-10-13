'use client';

import { useEffect, useState } from 'react';
import { Wallet, Cpu, Layers, Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

type CostBreakdown = { label: string; amount: number; invocations: number };
type CostData = {
  total30d: number; invocations30d: number; tokens30d: number;
  byModel: CostBreakdown[]; byFeature: CostBreakdown[];
  recentInvocations: Array<{
    id: string; feature: string; status: string; input_tokens: number; output_tokens: number;
    cost: number; latency_ms: number | null; created_at: string; model_name: string | null; prompt_name: string | null;
  }>;
};
type Opt = { id: string; name: string };

const inputCls = 'w-full border border-border rounded-lg px-3 py-2 text-[13px] bg-background';

export default function AiCostPage() {
  const [data, setData] = useState<CostData | null>(null);
  const [models, setModels] = useState<Opt[]>([]);
  const [prompts, setPrompts] = useState<Opt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ feature: '', model_id: '', prompt_id: '', input_tokens: '', output_tokens: '', cost: '', latency_ms: '', status: 'success' });

  const load = () =>
    Promise.all([
      fetch('/api/admin/ai-ops/cost').then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || `HTTP ${r.status}`); return r.json(); }),
      fetch('/api/admin/ai-ops/models').then(r => r.ok ? r.json() : { models: [] }),
      fetch('/api/admin/ai-ops/prompts').then(r => r.ok ? r.json() : { prompts: [] }),
    ])
      .then(([c, m, p]) => { setData(c); setModels(m.models || []); setPrompts(p.prompts || []); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  const logInvocation = async () => {
    if (!form.feature.trim()) { setError('Feature is required to log an invocation.'); return; }
    setSaving(true); setError(null);
    try {
      const res = await fetch('/api/admin/ai-ops/invocations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feature: form.feature,
          model_id: form.model_id || null,
          prompt_id: form.prompt_id || null,
          input_tokens: form.input_tokens === '' ? null : Number(form.input_tokens),
          output_tokens: form.output_tokens === '' ? null : Number(form.output_tokens),
          cost: form.cost === '' ? null : Number(form.cost),
          latency_ms: form.latency_ms === '' ? null : Number(form.latency_ms),
          status: form.status,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setForm({ feature: '', model_id: '', prompt_id: '', input_tokens: '', output_tokens: '', cost: '', latency_ms: '', status: 'success' });
      setShowForm(false);
      await load();
    } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  };

  const fmt = (n: number) => `$${n.toFixed(2)}`;
  const byModel = data?.byModel ?? [];
  const byFeature = data?.byFeature ?? [];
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
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Wallet className="size-6" /> AI Cost
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Token spend over the last 30 days, broken down by model and feature — computed from logged invocations.
          </p>
        </div>
        <button onClick={() => setShowForm(v => !v)} className="px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold flex items-center gap-2 cursor-pointer">
          {showForm ? <X className="size-4" /> : <Plus className="size-4" />} Log Invocation
        </button>
      </div>

      {error && <p className="text-[13px] text-destructive">{error}</p>}

      {showForm && (
        <div className="bg-card border border-border rounded-xl p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input className={inputCls} placeholder="Feature (e.g. pawzsly_chat)" value={form.feature} onChange={e => setForm({ ...form, feature: e.target.value })} />
            <select className={inputCls} value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
              <option value="success">success</option>
              <option value="error">error</option>
              <option value="timeout">timeout</option>
            </select>
            <select className={inputCls} value={form.model_id} onChange={e => setForm({ ...form, model_id: e.target.value })}>
              <option value="">No model</option>
              {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <select className={inputCls} value={form.prompt_id} onChange={e => setForm({ ...form, prompt_id: e.target.value })}>
              <option value="">No prompt</option>
              {prompts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input className={inputCls} type="number" placeholder="Input tokens" value={form.input_tokens} onChange={e => setForm({ ...form, input_tokens: e.target.value })} />
            <input className={inputCls} type="number" placeholder="Output tokens" value={form.output_tokens} onChange={e => setForm({ ...form, output_tokens: e.target.value })} />
            <input className={inputCls} type="number" step="0.0001" placeholder="Cost (USD)" value={form.cost} onChange={e => setForm({ ...form, cost: e.target.value })} />
            <input className={inputCls} type="number" placeholder="Latency (ms)" value={form.latency_ms} onChange={e => setForm({ ...form, latency_ms: e.target.value })} />
          </div>
          <button onClick={logInvocation} disabled={saving} className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-[13px] font-semibold cursor-pointer disabled:opacity-50">
            {saving ? 'Saving…' : 'Log invocation'}
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : data ? (
        <>
          <div className="bg-card border border-border rounded-xl p-6">
            <p className="text-[12px] font-medium uppercase tracking-wider text-muted-foreground">Total spend (30d)</p>
            <p className="text-3xl font-semibold tracking-tight text-foreground mt-2">{fmt(data.total30d)}</p>
            <p className="text-[12px] text-muted-foreground mt-1">
              {data.invocations30d} invocation{data.invocations30d === 1 ? '' : 's'} · {data.tokens30d.toLocaleString()} tokens in the last 30 days
            </p>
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

          {data.recentInvocations.length > 0 && (
            <div className="border border-border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted">
                  <tr>
                    <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Feature</th>
                    <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Model</th>
                    <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Tokens</th>
                    <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Cost</th>
                    <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                    <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">When</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentInvocations.map(i => (
                    <tr key={i.id} className="border-t border-border hover:bg-muted/50">
                      <td className="p-3 font-medium">{i.feature}</td>
                      <td className="p-3 text-muted-foreground">{i.model_name ?? '—'}</td>
                      <td className="p-3 text-muted-foreground">{(i.input_tokens + i.output_tokens).toLocaleString()}</td>
                      <td className="p-3 text-muted-foreground">${Number(i.cost).toFixed(4)}</td>
                      <td className="p-3"><Badge variant={i.status === 'success' ? 'default' : 'destructive'}>{i.status}</Badge></td>
                      <td className="p-3 text-muted-foreground">{new Date(i.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}

      <div className="bg-muted/50 border border-border rounded-xl p-4">
        <p className="text-[13px] text-muted-foreground">
          Cost is computed from rows in <span className="font-mono text-[12px]">ai_invocations</span>. Log a call
          with the button above or POST to <span className="font-mono text-[12px]">/api/admin/ai-ops/invocations</span> so
          every AI call is auditable and costed.
        </p>
      </div>
    </div>
  );
}
