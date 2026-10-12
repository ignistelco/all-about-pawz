'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { History } from 'lucide-react';

type Policy = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

export default function PolicyVersionsPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/policies')
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error || `Request failed (${r.status})`);
        }
        return r.json();
      })
      .then((j) => setPolicies(j.policies || []))
      .catch((e) => setError(e.message || 'Failed to load policies'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <History className="size-6" /> Policy Version History
          </h1>
          <p className="text-[13px] text-muted-foreground mt-1">Track changes to marketplace policies over time.</p>
        </div>
        <Link href="/admin/policies"
          className="px-4 py-2 border border-border rounded-lg text-[13px] font-semibold hover:bg-muted cursor-pointer">
          Back to Policies
        </Link>
      </div>

      <div className="bg-card border border-border rounded-xl p-4 text-[13px] text-muted-foreground">
        Full version history will appear here once the <code className="text-foreground font-mono text-[12px]">policy_versions</code> table
        exists. Until then, the current snapshot of each policy is shown below as <span className="font-semibold text-foreground">v1 (current)</span>.
      </div>

      {loading ? (
        <div className="text-muted-foreground text-[13px]">Loading…</div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl p-8 text-center">
          <p className="text-[14px] font-medium text-foreground">Couldn't load policies</p>
          <p className="text-[13px] text-muted-foreground mt-1">{error}</p>
        </div>
      ) : policies.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <History className="size-10 mx-auto text-muted-foreground/40" />
          <p className="text-[14px] font-medium text-foreground mt-3">No policy versions yet</p>
          <p className="text-[13px] text-muted-foreground mt-1">Create a policy first — it will show up here as v1 (current).</p>
          <Link href="/admin/policies/editor"
            className="mt-4 inline-block px-4 py-2 bg-ink text-white rounded-lg text-[13px] font-semibold cursor-pointer">
            Create Your First Policy
          </Link>
        </div>
      ) : (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted">
              <tr>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Policy</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Version</th>
                <th className="p-3 text-left text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Updated</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id} className="border-t border-border hover:bg-muted/50">
                  <td className="p-3 font-medium">{p.title}</td>
                  <td className="p-3">
                    <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-foreground">
                      v1 (current)
                    </span>
                  </td>
                  <td className="p-3 text-muted-foreground">{fmtDate(p.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
