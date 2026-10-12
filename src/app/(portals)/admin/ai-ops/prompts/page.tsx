'use client';

import { useEffect, useState } from 'react';
import { Plus, FileText } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

type AiPrompt = {
  id: string;
  name: string;
  feature: string;
  version: number;
  updatedAt: string | null;
  status: 'draft' | 'active' | 'archived';
};

export default function AiPromptsPage() {
  const [prompts, setPrompts] = useState<AiPrompt[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // TODO(fetch): fetch from the `ai_prompts` table once it exists.
    // Table `ai_prompts` does not exist yet — render the empty state until then.
    setPrompts([]);
    setLoading(false);
  }, []);

  const statusVariant = (s: AiPrompt['status']) =>
    s === 'active' ? 'default' : s === 'archived' ? 'destructive' : 'secondary';

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <FileText className="size-6" /> Prompt Templates
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Versioned prompt templates per feature.
          </p>
        </div>
        <button className="px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold flex items-center gap-2 cursor-pointer">
          <Plus className="size-4" /> New Prompt
        </button>
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : prompts.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <FileText className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No prompt templates yet.</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Create a prompt template to start versioning AI instructions per feature.
          </p>
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Name</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Feature</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Version</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Updated</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
              </tr>
            </thead>
            <tbody>
              {prompts.map(p => (
                <tr key={p.id} className="border-t border-border hover:bg-muted/50">
                  <td className="p-3 font-medium">{p.name}</td>
                  <td className="p-3 text-muted-foreground">{p.feature}</td>
                  <td className="p-3 text-muted-foreground font-mono text-[12px]">v{p.version}</td>
                  <td className="p-3 text-muted-foreground">{p.updatedAt ?? '—'}</td>
                  <td className="p-3"><Badge variant={statusVariant(p.status)}>{p.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
