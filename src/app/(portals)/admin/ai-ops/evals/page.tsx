'use client';

import { useEffect, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

type AiEval = {
  id: string;
  suite: string;
  model: string;
  score: number | null;
  passRate: number | null;
  runDate: string | null;
  status: 'passed' | 'failed' | 'running';
};

export default function AiEvalsPage() {
  const [evals, setEvals] = useState<AiEval[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // TODO(fetch): fetch from the `ai_evals` table once it exists.
    // Table `ai_evals` does not exist yet — render the empty state until then.
    setEvals([]);
    setLoading(false);
  }, []);

  const statusVariant = (s: AiEval['status']) =>
    s === 'passed' ? 'default' : s === 'failed' ? 'destructive' : 'secondary';

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <FlaskConical className="size-6" /> Evaluations
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Eval suite runs, scores, and pass rates per model.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : evals.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <FlaskConical className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No evaluations run yet.</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Run an eval suite against a registered model to see scores here.
          </p>
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Eval suite</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Model</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Score</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Pass rate</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Run date</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
              </tr>
            </thead>
            <tbody>
              {evals.map(e => (
                <tr key={e.id} className="border-t border-border hover:bg-muted/50">
                  <td className="p-3 font-medium">{e.suite}</td>
                  <td className="p-3 text-muted-foreground">{e.model}</td>
                  <td className="p-3 text-muted-foreground">{e.score != null ? e.score.toFixed(2) : '—'}</td>
                  <td className="p-3 text-muted-foreground">{e.passRate != null ? `${(e.passRate * 100).toFixed(1)}%` : '—'}</td>
                  <td className="p-3 text-muted-foreground">{e.runDate ?? '—'}</td>
                  <td className="p-3"><Badge variant={statusVariant(e.status)}>{e.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
