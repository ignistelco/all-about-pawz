'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

type AiIncident = {
  id: string;
  title: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  model: string | null;
  status: 'open' | 'investigating' | 'resolved';
  openedAt: string | null;
};

export default function AiIncidentsPage() {
  const [incidents, setIncidents] = useState<AiIncident[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // TODO(fetch): fetch from the `ai_incidents` table once it exists.
    // Table `ai_incidents` does not exist yet — render the empty state until then.
    setIncidents([]);
    setLoading(false);
  }, []);

  const severityVariant = (s: AiIncident['severity']) =>
    s === 'critical' ? 'destructive' : s === 'high' ? 'destructive' : s === 'medium' ? 'secondary' : 'outline';

  const statusVariant = (s: AiIncident['status']) =>
    s === 'resolved' ? 'default' : s === 'investigating' ? 'secondary' : 'destructive';

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <AlertTriangle className="size-6" /> AI Incidents
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">
            Track failures, degradations, and anomalous AI behavior.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : incidents.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <AlertTriangle className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No AI incidents.</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            Incidents will appear here as they are reported or detected.
          </p>
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Incident</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Severity</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Model</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Opened</th>
                <th className="p-3 text-right text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map(i => (
                <tr key={i.id} className="border-t border-border hover:bg-muted/50">
                  <td className="p-3 font-medium">{i.title}</td>
                  <td className="p-3"><Badge variant={severityVariant(i.severity)}>{i.severity}</Badge></td>
                  <td className="p-3 text-muted-foreground">{i.model ?? '—'}</td>
                  <td className="p-3"><Badge variant={statusVariant(i.status)}>{i.status}</Badge></td>
                  <td className="p-3 text-muted-foreground">{i.openedAt ?? '—'}</td>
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
